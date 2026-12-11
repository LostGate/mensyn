// Ekip etkinliği (Ekip atölyesi animasyonu): her üyenin o an ne yaptığı ve ekip içi mesajlar.
// PTY terminalleri için kaynak, Claude Code'un oturum JSONL'i (yalnızca dosya sonu okunur, değişmediyse
// atlanır) ve başsız ekrandaki izin istemi. Koordinatör (SDK) kendi olaylarından aynı yapıyı üretir.
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type {
  TeamStep,
  TeamBackgroundCommand,
  TeamSurveyQuestion,
  TeamContextDump,
  TeamAction,
  TeamMessage,
  TeamTodo,
} from "@workspace/db";
import type { ChatTodo } from "@workspace/shared";
import { isAnswerWaiting } from "./awaiting-answer";
import { type ContextOutput, parseContextOutput, tokenCount } from "./context-output";
import { type ThrottleEntry, commandPlain, throttleEntries, processAlive } from "./throttle-queue";
import { TODO_TOOLS, applyTool } from "./todos";

/** Dosya sonundan okunan bayt (uzun araç sonuçları satırları şişirir). */
const TAIL_BYTES = 256 * 1024;
/** Mesaj penceresi ve üst sınır. */
export const MESSAGE_WINDOW_MS = 2 * 60_000;
export const MESSAGE_LIMIT = 20;
/** Bitmemiş ama bu kadar süredir kayıt düşmeyen tur bayat sayılır (ör. kesilmiş süreç). */
export const TURN_STALE_MS = 10 * 60_000;
/** Sonuçlanmamış araç çağrısı bu süreden sonra bayat sayılır (ör. kesilmiş oturum). */
export const TOOL_STALE_MS = 15 * 60_000;
/** Bitiş bildirimi gelmeyen arka plan işi bu süreden sonra bayat sayılır (kesilmiş oturum). */
export const BACKGROUND_STALE_MS = 3 * 60 * 60_000;
/** Arka plan komutunun çıktı dosyası bu süredir büyümediyse komut durgun (ölü/bırakılmış) sayılır. */
export const COMMAND_IDLE_MS = 5 * 60_000;
const DETAIL_MAX = 80;

function shorten(s: string, max = DETAIL_MAX): string {
  const single = s.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const firstLine = (s: string) => s.split(/\r?\n/)[0] ?? "";
/** "arge [72ce6b]" → "arge" */
export const sessionName = (to: string) => to.replace(/\s*\[[^\]]*\]\s*$/, "").trim();

/** İnternetten indiren/çeken komutlar (yerel adrese istek sayılmaz). */
const WEB_COMMAND =
  /(^|[\s;&|(])(yt-dlp|youtube-dl|gallery-dl|curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod|irm)(\.exe)?(?=\s|$)/i;
const LOCAL_ADDRESS = /\b(localhost|127\.0\.0\.1|0\.0\.0\.0)\b|\[::1\]/i;

/** Araç çağrısı internette araştırma mı: web araması/sayfa, tarayıcı MCP'si, indirme komutu. */
export function isWebTool(name: string, input: Record<string, unknown>): boolean {
  if (name === "WebSearch" || name === "WebFetch") return true;
  const mcp = /^mcp__(.+?)__/.exec(name);
  if (mcp) return /chrome|browser/i.test(mcp[1]!);
  if (name === "Bash" || name === "PowerShell") {
    const command = str(input.command);
    return WEB_COMMAND.test(command) && !LOCAL_ADDRESS.test(command);
  }
  return false;
}

/** Belge çıktısı: Skill (pdf/docx/pptx/xlsx) ya da bu uzantılara yazan araç/komut. */
const DOCUMENT_EXTENSION = /\.(pdf|docx|pptx|xlsx)\b/i;
const DOCUMENT_SKILL = /(^|:)(pdf|docx|pptx|xlsx)$/i;
const IMAGE_EXTENSION = /\.(png|svg|jpe?g|webp)$/i;
/** Test/derleme/denetim komutu (komutun ilk anlamlı parçasında; "test.txt" gibi adlar sayılmaz). */
const TEST_COMMAND =
  /(^|[\s:])(test|tests|vitest|jest|pytest|typecheck|tsc|lint|eslint|build|teslim)(?![.\w/\\-])/i;
const RENDER_COMMAND = /(^|[\s;&|("'/\\])(blender(\.exe)?|cad\s+(?:calistir|run))(?=\s|"|'|$)/i;
/** `nazik calistir [--]` (yeni adı `throttle run`) yalnız sıraya sokar; iş türünü içindeki komut belirler. */
const THROTTLE_PREFIX = /(^|[\s;&|("'])(?:nazik\s+calistir|throttle\s+run)(\s+--)?(?=\s|$)/gi;
/** Görsel üretim MCP'leri (Recraft vb.). */
const IMAGE_MCP = /recraft|image|imagen|gorsel|dall-?e|flux|midjourney|stable.?diffusion/i;

/**
 * Komut → iş türü (kart durumu): render (blender, cad calistir), test/derleme, belge çıktısı;
 * hiçbiri değilse düz komut. `nazik calistir` içindeki komuta göre sınıflanır (ör. test).
 */
export function commandTurn(rawCommand: string): "render" | "test" | "belge" | "komut" {
  const command = rawCommand.replace(THROTTLE_PREFIX, "$1").trim();
  const single = command.replace(/\s+/g, " ");
  if (RENDER_COMMAND.test(single)) return "render";
  if (TEST_COMMAND.test(commandSummary(command).replace(/…$/, ""))) return "test";
  if (DOCUMENT_EXTENSION.test(single)) return "belge";
  return "komut";
}

/** Araç adı + girdi → eylem (zaman verilir). */
export function toolAction(name: string, input: Record<string, unknown>, time: string): TeamAction {
  if (isWebTool(name, input)) {
    const mcp = /^mcp__.+?__(.+)$/.exec(name);
    const detail =
      name === "WebSearch"
        ? str(input.query)
        : name === "WebFetch"
          ? hostName(str(input.url))
          : mcp
            ? `Browser · ${mcp[1]}`
            : str(input.description) || commandSummary(str(input.command));
    return { kind: "arastiriyor", ...(detail ? { detail: shorten(detail) } : {}), time: time };
  }
  const file = () => basename(str(input.file_path) || str(input.notebook_path) || str(input.path));
  switch (name) {
    case "Read":
      return { kind: "okuyor", detail: shorten(file()), time: time };
    case "Edit":
    case "Write":
    case "NotebookEdit": {
      const d = file();
      const turn = DOCUMENT_EXTENSION.test(d)
        ? "belge"
        : IMAGE_EXTENSION.test(d)
          ? "gorsel"
          : "yaziyor";
      return { kind: turn, detail: shorten(d), time: time };
    }
    case "Bash":
    case "PowerShell":
    case "Monitor": {
      const command = str(input.command);
      return {
        kind: name === "Monitor" ? "komut" : commandTurn(command),
        detail: shorten(str(input.description) || firstLine(command)),
        time: time,
      };
    }
    case "Skill": {
      const skill = str(input.skill);
      if (DOCUMENT_SKILL.test(skill)) return { kind: "belge", detail: shorten(skill), time: time };
      return { kind: "dusunuyor", time: time };
    }
    case "Agent":
    case "Task":
      // Ön planda yardımcı ajan: ana oturum onu bekliyor (sayıyı kanca verir).
      return {
        kind: "bekliyor",
        detail: shorten(str(input.description) || "Subagent"),
        time: time,
      };
    case "Glob":
    case "Grep":
      return { kind: "arama", detail: shorten(str(input.pattern)), time: time };
    case "ListAgents":
    case "ToolSearch":
      return { kind: "arama", time: time };
    case "SendMessage": {
      const recipient = sessionName(str(input.to));
      return {
        kind: "mesaj",
        ...(recipient ? { recipient: recipient } : {}),
        detail: shorten(str(input.summary) || firstLine(str(input.message))),
        time: time,
      };
    }
    default: {
      // MCP araçları: Blender render'ı, görsel üretimi; diğerleri (Studio, KiCad…) komut gibi.
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
      if (!mcp) return { kind: "dusunuyor", time: time };
      const [, server, tool] = mcp as unknown as [string, string, string];
      const detail = shorten(`${mcpName(server)} · ${tool}`);
      if (/blender/i.test(server) && /render/i.test(tool))
        return { kind: "render", detail: detail, time: time };
      if (IMAGE_MCP.test(server) || /generate_image|image_gen|create_image/i.test(tool))
        return { kind: "gorsel", detail: detail, time: time };
      return { kind: "komut", detail: detail, time: time };
    }
  }
}

// JSONL satırlarından yalnızca gereken alanlar.
interface Input {
  type?: string;
  subtype?: string;
  /** system/local_command: /context çalışınca Claude Code'un yazdığı döküm (kendi hesabı). */
  contextUsage?: ContextUsageRaw;
  /** system/local_command: komutun metin çıktısı (`<local-command-stdout>…`). */
  content?: unknown;
  isSidechain?: boolean;
  isMeta?: boolean;
  /** Yalnızca kayda yazılan kuyruk girdisi (ör. sürdürmede eski görev bildirimi); model çalışmaz. */
  queueTranscriptOnly?: boolean;
  /** Özetleme (compact) sonrası yazılan özet mesajı; model çalışmaz. */
  isCompactSummary?: boolean;
  /** Yalnız kayıtta görünen kullanıcı kaydı (ör. compact özeti); model çalışmaz. */
  isVisibleInTranscriptOnly?: boolean;
  /** compact_boundary: tetikleyici ("manual" | "auto"). */
  compactMetadata?: { trigger?: string };
  /** Tur sonu (turn_duration) kaydında: arka planda süren yardımcı ajan sayısı. */
  pendingBackgroundAgentCount?: number;
  timestamp?: string;
  /** Kaydın kimliği (bir mesajın her bloğu ayrı kayıttır). */
  uuid?: string;
  /** API hatası Claude Code'un kendi yazdığı asistan kaydıdır; anlatım değildir. */
  isApiErrorMessage?: boolean;
  /** type "attachment": kuyruğa giren bildirim (ör. arka plan işi bitti). */
  attachment?: { type?: string; commandMode?: string; prompt?: unknown };
  message?: {
    /** API mesaj kimliği: Claude Code bir mesajın bloklarını ayrı kayıtlara yazar, kimlik ortaktır. */
    id?: string;
    /** "<synthetic>": Claude Code'un modelsiz yazdığı kayıt (ör. kesinti); anlatım değildir. */
    model?: string;
    content?: unknown;
    stop_reason?: string | null;
    usage?: {
      input_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
      output_tokens?: number;
    };
  };
}

/** Bir asistan kaydının bağlam boyutu (token): giriş + önbellekten okunan + önbelleğe yazılan. */
export function contextSize(usage: NonNullable<Input["message"]>["usage"]): number | null {
  if (!usage) return null;
  const n =
    (usage.input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0);
  return n > 0 ? n : null;
}

/** Claude Code'un /context kaydı (system/local_command `contextUsage`); yalnız kullanılan alanlar. */
interface ContextUsageRaw {
  total_tokens?: number;
  raw_max_tokens?: number;
  categories?: { name?: string; tokens?: number; kind?: string }[];
  memory_files?: { path?: string; name?: string; tokens?: number }[];
}

const number = (n: unknown): number =>
  typeof n === "number" && Number.isFinite(n) ? Math.max(0, n) : 0;

/** /context kaydını döküme çevirir; kategori yoksa null. Değerler Claude Code'un yazdığı gibidir. */
export function contextDump(
  cu: ContextUsageRaw | undefined,
  time: string,
): NonNullable<TeamContextDump["context"]> | null {
  const categories = (cu?.categories ?? [])
    .filter((k) => typeof k.name === "string" && k.name)
    .map((k) => ({ name: k.name!, token: number(k.tokens), kind: k.kind ?? "used" }));
  if (!categories.length) return null;
  return {
    time: time,
    total: number(cu?.total_tokens),
    window: number(cu?.raw_max_tokens),
    categories: categories,
    memory: (cu?.memory_files ?? []).map((m) => ({
      name: (m.path ?? m.name ?? "").split(/[\\/]/).slice(-2).join("/"),
      token: number(m.tokens),
    })),
  };
}

/** Glif → kategori türü (contextUsage `kind` ile aynı adlar). */
const GLYPH_TURN = { dolu: "used", kismi: "used", bos: "free", pay: "buffer" } as const;

/**
 * Ayrıştırılmış /context metninin ekip kaydına giden hafif özeti: toplam, pencere, model, kategoriler
 * (değer, yüzde, renk) ve hafıza dosyaları. Izgara ve uzun listeler ayrı dosyada (context-<rol>.json).
 */
export function contextSummary(
  c: ContextOutput,
  time: string,
): NonNullable<TeamContextDump["context"]> {
  const memory = c.bolumler.find((b) => /^memory files$/i.test(b.baslik));
  return {
    time: time,
    total: c.toplam,
    window: c.pencere,
    ...(c.model ? { model: c.model } : {}),
    ...(c.modelId ? { modelId: c.modelId } : {}),
    categories: c.kategoriler.map((k) => ({
      name: k.ad,
      token: k.token,
      kind: k.ertelenmis ? "deferred" : GLYPH_TURN[k.g],
      value: k.deger,
      ratio: k.oran,
      ...(k.renk ? { color: k.renk } : {}),
    })),
    memory: (memory?.gruplar ?? []).flatMap((g) =>
      g.ogeler.map((o) => ({ name: o.ad, token: o.deger ? tokenCount(o.deger) : 0 })),
    ),
  };
}

/** Son model isteğinin kullanımı (usage); hiç token yoksa null. */
export function lastUsage(
  usage: NonNullable<Input["message"]>["usage"],
  time: string,
): NonNullable<TeamContextDump["son"]> | null {
  if (!usage) return null;
  const last = {
    cacheRead: number(usage.cache_read_input_tokens),
    cacheWritten: number(usage.cache_creation_input_tokens),
    input: number(usage.input_tokens),
    output: number(usage.output_tokens),
    time: time,
  };
  return last.cacheRead + last.cacheWritten + last.input > 0 ? last : null;
}

/** Asistanın turu bitirdiğini gösteren durma nedenleri (tool_use ve boş: tur sürüyor). */
const TURN_DONE = new Set(["end_turn", "stop_sequence", "max_tokens", "refusal"]);

interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  time: string;
}

/** Turdan sonra da süren iş: yardımcı ajan (Agent arka planda) ya da arka plan komutu. */
export interface BackgroundTask {
  id: string;
  kind: "ajan" | "komut";
  time: string;
  /** Komutun çıktı dosyası (Claude Code yazar); canlılığı buradan anlaşılır. */
  output?: string;
  /** Komutun kısa adı (açıklaması ya da komutun kendisi); kartta gösterilir. */
  name?: string;
  /** Komutun kendisi (en çok KOMUT_MAX karakter): "Arkada ne var" penceresi gösterir. */
  command?: string;
  /** `nazik calistir` komutuysa düzleştirilmiş komut satırı: sıra girişiyle eşleşir (nazik-sira.ts). */
  nazik?: string;
  /**
   * Komutun çıktısını yönlendirdiği dosyalar (`> log 2>&1`, `| tee log`): çıktı oraya gidince
   * Claude Code'un çıktı dosyası boş kalır; canlılık bunların yazılmasından da anlaşılır.
   */
  targets?: string[];
}

/** Yönlendirme hedefi sayılmayan adlar (çöp ve akış birleştirme). */
const EMPTY_TARGET = /^(\/dev\/null|nul|\$null|&\d*|-)$/i;

/** Git Bash yolu → Windows yolu (/c/x → C:/x); diğerleri olduğu gibi. */
function localPath(p: string): string {
  const m = /^\/([a-zA-Z])\/(.*)$/.exec(p);
  return m ? `${m[1]!.toUpperCase()}:/${m[2]}` : p;
}

const isAbsolute = (p: string) => /^[a-zA-Z]:[\\/]/.test(p);

/**
 * Komut satırından çıktının yazıldığı dosyalar: `>`, `>>`, `2>`, `&>`, `*>`, `| tee [-a]`,
 * `Out-File`/`Tee-Object`. Basit değişkenler (`D=... && ... > $D/x.log`) açılır; göreli yol
 * önündeki son mutlak `cd` klasörüne göre çözülür, çözülemezse atlanır. Yalnız mutlak yollar döner.
 */
export function redirectTargets(command: string): string[] {
  const variable = new Map<string, string>();
  const open = (s: string) =>
    s.replace(/\$\{(\w+)\}|\$(\w+)/g, (h, a?: string, b?: string) => variable.get(a ?? b!) ?? h);
  const targets = new Set<string>();
  let folder: string | null = null;
  const add = (raw: string) => {
    const name = open(raw.replace(/^["']|["']$/g, ""));
    if (!name || EMPTY_TARGET.test(name) || /\$/.test(name)) return;
    const path = localPath(name);
    if (isAbsolute(path)) targets.add(path);
    else if (folder) targets.add(`${folder.replace(/[\\/]+$/, "")}/${path.replace(/^\.\//, "")}`);
  };
  // Sözcükler: tırnaklı parça tek sözcük; işleçler ayrı (`>log` → `>`, `log`).
  const words =
    command.match(/"[^"]*"|'[^']*'|(?:\d|&|\*)?>>?(?!&)|&>>?|\|\|?|&&|;|[^\s;|&<>()]+/g) ?? [];
  for (let i = 0; i < words.length; i++) {
    const s = words[i]!;
    const next = words[i + 1];
    const assignment = /^(\w+)=(.*)$/.exec(s);
    if (assignment) {
      variable.set(assignment[1]!, open(assignment[2]!.replace(/^["']|["']$/g, "")));
      continue;
    }
    if (s === "cd" && next) {
      const k = localPath(open(next.replace(/^["']|["']$/g, "")));
      folder = isAbsolute(k) ? k : null;
      continue;
    }
    if (/^(?:\d|&|\*)?>>?$|^&>>?$/.test(s) && next) {
      add(next);
      i++;
      continue;
    }
    if (/^(tee|tee-object|out-file)$/i.test(s)) {
      // İlk seçenek olmayan sözcük (ya da -FilePath'in değeri) hedeftir.
      for (let j = i + 1; j < words.length && !/^(\|\|?|&&|;)$/.test(words[j]!); j++) {
        const w = words[j]!;
        if (/^-(filepath|literalpath|path)$/i.test(w)) continue;
        if (w.startsWith("-")) continue;
        add(w);
        break;
      }
    }
  }
  return [...targets];
}

/** Kartta gösterilen son adım sayısı ve en eski adımın yaşı. */
export const STEP_LIMIT = 4;
export const STEP_WINDOW_MS = 20 * 60_000;

const lineCount = (s: string) => (s ? s.split(/\r?\n/).length : 0);

/** Kartın adım satırı: sürerken `metin`, bitince `bittiMetin`; ardışık aynı tür adımlar birleşir. */
type StepDraft = Omit<TeamStep, "id" | "done" | "time">;

/**
 * Komutun kısa hâli: ilk anlamlı parça (baştaki `cd …` atlanır), ilk birkaç kelime
 * ("calisma teslim", "npm test", "npx vitest run…").
 */
export function commandSummary(command: string): string {
  const parts = firstLine(command.trim())
    .split(/\s*(?:&&|\|\||;|\|)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  // Baştaki değişken atamaları (L=…), yönlendirmeler (2>&1, > dosya) ve heredoc (<<'EOF')
  // gösterilmez; yalnız atama ya da `cd` olan parçalar atlanır; program yolu kısalır; ilk üç kelime.
  const clean = (p: string) =>
    p
      .split(/\s+/)
      .filter((k) => !/^\d?>|^<</.test(k))
      .filter((k, i, t) => !t.slice(0, i + 1).every((x) => /^[A-Za-z_]\w*=/.test(x)));
  const main =
    parts.find((p) => !/^(cd|set-location|pushd)\b/i.test(p) && clean(p).length) ?? parts[0] ?? "";
  const words = clean(main).map((k, i) =>
    i === 0 && /[\\/]/.test(k) ? basename(k.replace(/^["']|["']$/g, "")) : k,
  );
  const short = words.slice(0, 3).join(" ");
  return shorten(words.length > 3 ? `${short}…` : short, 36);
}

interface NumberedGroup {
  grup: string;
  kind: NonNullable<TeamStep["kind"]>;
  suruyor: (n: number) => string;
  done: (n: number) => string;
}
const CODE_SEARCH: NumberedGroup = {
  grup: "arama",
  kind: "arama",
  suruyor: () => "Searching the code",
  done: (n) => (n > 1 ? `Searched the code ${n} times` : "Searched the code"),
};
/** Ardışık olanları sayıyla birleşen araçlar: "3 dosya okudu". */
const NUMBERED: Record<string, NumberedGroup> = {
  Read: {
    grup: "okuma",
    kind: "okuma",
    suruyor: (n) => (n > 1 ? `Reading ${n} files` : "Reading a file"),
    done: (n) => `Read ${n} ${n > 1 ? "files" : "file"}`,
  },
  Grep: CODE_SEARCH,
  Glob: CODE_SEARCH,
  WebSearch: {
    grup: "web",
    kind: "web",
    suruyor: () => "Searching the web",
    done: (n) => (n > 1 ? `Searched the web ${n} times` : "Searched the web"),
  },
  WebFetch: {
    grup: "sayfa",
    kind: "web",
    suruyor: () => "Reading a web page",
    done: (n) => `Read ${n} web ${n > 1 ? "pages" : "page"}`,
  },
};

/**
 * Araç çağrısı → kart satırı: kısa Türkçe, ham kod ya da komut yok ("Test çalıştırıyor",
 * "3 dosya okudu"); düzenlemede dosya adı ve eklenen/silinen satır sayısı. `sayi`: birleşen adım.
 */
export function stepText(name: string, input: Record<string, unknown>, number = 1): StepDraft {
  return {
    ...stepTextPlain(name, input, number),
    ...toolView(name, input),
    ...(number > 1 ? { count: number } : {}),
  };
}

/** MCP sunucusunun kısa adı: "claude-in-chrome" → "Chrome". */
function mcpName(server: string): string {
  const y = server.toLowerCase();
  if (y.includes("chrome") || y.includes("browser")) return "Chrome";
  if (y.includes("roblox") || y.includes("studio")) return "Studio";
  if (y.includes("blender")) return "Blender";
  if (y.includes("kicad")) return "KiCad";
  return server;
}

/** "https://docs.x.com/a" → "docs.x.com". */
function hostName(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/**
 * Claude Code görünümü: araç adı ve kısa argüman ("Bash" + "npm test", "Read" + "billing.ts",
 * "Grep" + `"adim"`). Kart bunu eşaralıklı `Arac(arguman)` olarak çizer.
 */
export function toolView(
  name: string,
  input: Record<string, unknown>,
): { tool: string; argument: string } {
  const file = basename(str(input.file_path) || str(input.notebook_path) || str(input.path));
  const quote = (s: string, max: number) => (s ? `"${shorten(s, max)}"` : "");
  switch (name) {
    case "Read":
    case "Edit":
    case "Write":
    case "NotebookEdit":
      return { tool: name, argument: shorten(file, 40) };
    case "Grep":
      return { tool: name, argument: quote(str(input.pattern), 30) };
    case "Glob":
      return { tool: name, argument: shorten(str(input.pattern), 32) };
    case "WebSearch":
      return { tool: name, argument: quote(str(input.query), 32) };
    case "WebFetch":
      return { tool: name, argument: shorten(hostName(str(input.url)), 32) };
    case "Bash":
    case "PowerShell":
      return { tool: name, argument: commandSummary(str(input.command)) };
    case "Agent":
    case "Task":
      return {
        tool: "Agent",
        argument: shorten(str(input.description) || str(input.subagent_type), 32),
      };
    case "SendMessage":
      return { tool: name, argument: shorten(sessionName(str(input.to)), 28) };
    case "Skill":
      return { tool: name, argument: shorten(str(input.skill), 32) };
    case "Artifact":
      return { tool: name, argument: str(input.action) || "publish" };
    default: {
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
      if (mcp) return { tool: mcpName(mcp[1]!), argument: shorten(mcp[2]!, 32) };
      return { tool: name, argument: "" };
    }
  }
}

function stepTextPlain(name: string, input: Record<string, unknown>, number: number): StepDraft {
  const file = basename(str(input.file_path) || str(input.notebook_path) || str(input.path));
  const numbered = NUMBERED[name];
  if (numbered)
    return { kind: numbered.kind, text: numbered.suruyor(number), doneText: numbered.done(number) };
  switch (name) {
    case "Edit":
      return {
        kind: "dosya",
        text: shorten(file, 48),
        added: lineCount(str(input.new_string)),
        removed: lineCount(str(input.old_string)),
      };
    case "Write":
      return {
        kind: "dosya",
        text: shorten(file, 48),
        added: lineCount(str(input.content)),
        removed: 0,
      };
    case "NotebookEdit":
      return {
        kind: "dosya",
        text: shorten(file, 48),
        added: lineCount(str(input.new_source)),
        removed: 0,
      };
    case "Bash":
    case "PowerShell":
      return { kind: "komut", text: `Command: ${commandSummary(str(input.command))}` };
    case "Agent":
    case "Task":
      return {
        kind: "ajan",
        text: "Running a subagent",
        doneText: input.run_in_background ? "Started a subagent" : "Subagent finished",
      };
    case "SendMessage": {
      const recipient = sessionName(str(input.to));
      // Proje etiketi ("[workspace] ") atlanır; ilk satırın kısa hâli.
      const summary = shorten(firstLine(str(input.message)).replace(/^\s*\[[^\]]*\]\s*/, ""), 44);
      return {
        kind: "mesaj",
        text: `Message → ${shorten(recipient || "?", 24)}${summary ? `: ${summary}` : ""}`,
      };
    }
    case "Skill":
      return { kind: "skill", text: `Skill: ${shorten(str(input.skill), 36)}` };
    case "TaskStop":
      return { kind: "arac", text: "Stopping the job", doneText: "Stopped the job" };
    case "Artifact":
      return { kind: "arac", text: "Publishing a page", doneText: "Published a page" };
    default: {
      const y = name.toLowerCase();
      if (y.includes("chrome") || y.includes("browser"))
        return {
          kind: "arac",
          text: "Working in the browser",
          doneText: "Worked in the browser",
        };
      if (y.includes("roblox") || y.includes("studio"))
        return { kind: "arac", text: "Working in Studio", doneText: "Worked in Studio" };
      if (y.includes("blender"))
        return { kind: "arac", text: "Working in Blender", doneText: "Worked in Blender" };
      if (y.includes("kicad"))
        return { kind: "arac", text: "Working in KiCad", doneText: "Worked in KiCad" };
      return { kind: "arac", text: "Using a tool", doneText: "Used a tool" };
    }
  }
}

/** İş başlangıcı satırı (yeni istem geldiğinde). */
export const START_TEXT = "Started working";

/** Kart akışına girmeyen iç araçlar. */
const INNER_TOOLS = new Set([
  "ToolSearch",
  "ListAgents",
  "TodoWrite",
  "TaskCreate",
  "TaskUpdate",
  "TaskList",
  "TaskGet",
  "ScheduleWakeup",
]);

export interface SessionSummary {
  /** Sonuçlanmamış son araç çağrısı. */
  pendingTool: ToolCall | null;
  /** Süren tur (transcript'e göre): başlangıcı ve son kaydı; bittiyse null. */
  kind: { head: string; son: string } | null;
  messages: { id: string; recipient: string; time: string; summary?: string }[];
  /** Gelen mesajlardan öğrenilen oturum adresi → ad (cevaplar adrese gider). */
  adresler: Map<string, string>;
  /** Son ana zincir asistan kaydının bağlam boyutu (token); bilinmiyorsa null. */
  context: number | null;
  /** Bağlamın kesin dökümü: son isteğin kullanımı ve son /context kaydı (varsa). */
  contextDump?: TeamContextDump;
  /** Son /context çıktısının tamamı (ızgara, bölüm listeleri); kart katmanı ayrı dosyadan okur. */
  contextTam?: ContextOutput & { time: string };
  /** Son özetleme sınırının anı (okunan kuyrukta varsa); kaydedilen dökümün geçerliliği için. */
  compactAt?: string;
  /** Son ana zincir asistan kaydını yazan gerçek model (ör. "claude-fable-5-2"); yoksa null. */
  model: string | null;
  /** Son kullanıcı/asistan kaydının zamanı (boşta süresi için). */
  lastRecord: string | null;
  /** Son tur bittiğinde arka planda süren yardımcı ajan sayısı (bilinmiyorsa 0). */
  pendingHelper: number;
  /** Son `calisma teslim` komutunun zamanı (iş bitti sayılır; iş değişimi kancası). */
  lastWorkSubmit?: string;
  /** Başlatılmış, bitiş bildirimi henüz gelmemiş arka plan işleri. */
  arkaPlan: BackgroundTask[];
  /** Bitiş bildirimi gelmiş arka plan işi kimlikleri (yardımcı sayısı, olay kancasıyla birleşir). */
  finishedTasks: string[];
  /** Son araç çağrıları (en eski önce, en fazla ADIM_LIMIT * 2): kartın canlı adım akışı. */
  steps: TeamStep[];
  /**
   * Çalışanın kendi anlatımı (terminaldeki "●" metin blokları; en eski önce, en fazla ADIM_LIMIT):
   * varsa kart araç adımları yerine bunları gösterir.
   */
  narrations: Narration[];
  /** Son istem (araç sonucu değil): terminale yazılan ya da başka oturumdan gelen mesaj. */
  sonIstem?: { text: string; time: string };
  /**
   * Tur kullanıcıya düz metinle soru/onay isteğiyle bitti (cevap-bekliyor.ts): turun bittiği an.
   * Yeni istem (kullanıcının yazdığı ya da ekip mesajı), kesinti ya da yeni araç çağrısı siler.
   */
  sonSoru?: { time: string; text?: string };
  /**
   * Son istemi kim verdi (2026-12-07): koordinatör oturumunun adı ("koordinator", "koordinator-<proje>")
   * ya da "user" (terminale yazılan). Koordinatörün verdiği işte çalışanın sorusu kullanıcıya kart
   * açmaz, koordinatöre gider (questionRoute). Başka üyenin mesajı ve sistem bildirimi değiştirmez.
   */
  promptFrom?: string;
  /**
   * Çalışanın kendi yapılacaklar listesi (TodoWrite / TaskCreate / TaskUpdate) ve son değiştiği an;
   * hiç liste yoksa yok. İş gidişatının adım x/y dayanağı.
   */
  yapilacaklar?: { list: ChatTodo[]; time: string };
}

/** Kart özetine giren en çok madde (yük sınırı). */
export const TODO_ENTRY_MAX = 20;

/** Yapılacaklar listesinin kart özeti (tamamlanan/toplam, süren madde); liste boşsa undefined. */
export function todoSummary(summary: SessionSummary | null): TeamTodo | undefined {
  const y = summary?.yapilacaklar;
  if (!y?.list.length) return undefined;
  const ongoing = y.list.find((m) => m.status === "suruyor");
  const text = ongoing ? ongoing.activeText || ongoing.text : "";
  return {
    complete: y.list.filter((m) => m.status === "bitti").length,
    total: y.list.length,
    ...(text ? { ongoing: text } : {}),
    time: y.time,
    items: y.list.slice(0, TODO_ENTRY_MAX).map((m) => ({
      text: (m.status === "suruyor" && m.activeText ? m.activeText : m.text).slice(0, 120),
      status: m.status,
    })),
  };
}

/** Bir anlatım bloğu: tek satıra indirilmiş metin. */
export interface Narration {
  id: string;
  text: string;
  time: string;
}

/** Kartta tutulan anlatım metninin üst sınırı (satırı CSS kırpar; bu yalnız yükü sınırlar). */
const NARRATION_MAX = 240;

/**
 * Asistan metin bloğu → kart satırı: markdown işaretleri ve satır sonları atılır, tek satır kalır.
 * Boş kalırsa ya da Claude Code'un hazır cevabıysa ("No response requested.") boş döner.
 */
export function narrationText(text: string): string {
  const single = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+|●\s*)/, "")
        .replace(/\*\*|__|`/g, "")
        .trim(),
    )
    .filter(Boolean)
    .join(" ");
  if (!single || /^no response requested\.?$/i.test(single)) return "";
  return shorten(single, NARRATION_MAX);
}

/** Arka plan komutunun kayda geçen en uzun hâli (karakter). */
export const COMMAND_MAX = 4000;

/**
 * Pencerede gösterilecek süren arka plan komutları: bitmemiş (bildirimi gelmemiş) ve ARKA_BAYAT_MS'den
 * genç komutlar, en eski önce. Çıktısı durgun olan da listelenir (deneme sunucusu susar ama sürer).
 */
export function backgroundCommands(
  summary: Pick<SessionSummary, "arkaPlan"> | null,
  now: number,
): TeamBackgroundCommand[] {
  return (summary?.arkaPlan ?? [])
    .filter((i) => i.kind === "komut" && now - Date.parse(i.time) < BACKGROUND_STALE_MS)
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((i) => ({
      id: i.id,
      ...(i.name ? { name: i.name } : {}),
      command: i.command ?? i.name ?? "",
      ...(i.output ? { output: i.output } : {}),
      ...(i.targets?.length ? { targets: i.targets } : {}),
      time: i.time,
    }));
}

/** Arka plan işini başlatabilen araçlar (iş türüne göre). */
const STARTER_TOOL: Record<BackgroundTask["kind"], ReadonlySet<string>> = {
  ajan: new Set(["Agent", "Task"]),
  komut: new Set(["Bash", "PowerShell"]),
};

/** Araç sonucu metninden başlatılan arka plan işi (Agent arka planda ya da run_in_background komutu). */
export function backgroundStart(text: string, time: string): BackgroundTask | null {
  const agent = /Async agent launched successfully[\s\S]*?agentId:\s*([\w-]+)/.exec(text);
  if (agent?.[1]) return { id: agent[1], kind: "ajan", time: time };
  const command = /Command running in background with ID:\s*([\w-]+)/.exec(text);
  if (command?.[1]) {
    const output = /Output is being written to:\s*(.+?)\.?(?=\s+You will|\r?\n|$)/
      .exec(text)?.[1]
      ?.trim();
    return { id: command[1], kind: "komut", time: time, ...(output ? { output: output } : {}) };
  }
  return null;
}

/** `<task-notification>` metinlerinden bitmiş (tamamlanan, düşen, durdurulan) iş kimlikleri. */
export function finishedTasks(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
    const body = m[1] ?? "";
    const id = /<task-id>([^<]+)<\/task-id>/.exec(body)?.[1]?.trim();
    const status = /<status>([^<]+)<\/status>/.exec(body)?.[1]?.trim() ?? "";
    if (id && /^(completed|failed|killed|stopped|cancelled|canceled|error)$/i.test(status))
      out.push(id);
  }
  return out;
}

/** Araç sonucu içeriğinin düz metni (dize ya da metin blokları). */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) =>
      (b as { type?: string }).type === "text" ? str((b as { text?: unknown }).text) : "",
    )
    .join("\n");
}

/** `<cross-session-message from="uds:…" from-name="arge">` → [adres, ad] çiftleri. */
export function collectAddresses(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const m of text.matchAll(/<cross-session-message\b([^>]*)>/g)) {
    const attrs = m[1] ?? "";
    const from = /\bfrom="([^"]+)"/.exec(attrs)?.[1];
    const name = /\bfrom-name="([^"]+)"/.exec(attrs)?.[1];
    if (from && name) out.push([from, name]);
  }
  return out;
}

/** Başka bir Claude Code oturumundan gelen mesaj (SendMessage). */
function teamMessage(text: string): boolean {
  return /<cross-session-message\b/.test(text);
}

/** Koordinatör oturumu adı mı ("koordinator", "koordinator-<proje>"). */
export function isCoordinatorName(name: string): boolean {
  return /^koordinator(-|$)/i.test(name.trim());
}

/** Gelen ekip mesajının gönderen adı (from-name; yoksa from adresi). */
function messageSender(text: string): string {
  const attrs = /<cross-session-message\b([^>]*)>/.exec(text)?.[1] ?? "";
  return /\bfrom-name="([^"]*)"/.exec(attrs)?.[1] ?? /\bfrom="([^"]*)"/.exec(attrs)?.[1] ?? "";
}

/** Kullanıcının yazmadığı, sistemin/aracın modele eklediği istem (bildirim, hatırlatma). */
function systemPrompt(text: string): boolean {
  return /^\s*(<task-notification>|<system-reminder>|\[SYSTEM NOTIFICATION|\[System notice|\[Sistem bildirimi)/i.test(
    text,
  );
}

/** Koordinatöre teslim ya da soru komutu (`task submit`, `task ask`; eski adlar `is teslim/soru`). */
const REPORT_COMMAND = /\b(?:task|is)\s+(?:submit|teslim|ask|soru)\b/;

/** Modeli çalıştırmayan kullanıcı kaydı: compact özeti ya da yerel komut (/compact) ve çıktısı. */
function localRecord(g: Input, text: string): boolean {
  if (g.isCompactSummary || g.isVisibleInTranscriptOnly) return true;
  return /^\s*<(command-name|local-command-stdout|local-command-stderr|local-command-caveat)>/.test(
    text,
  );
}

/** JSONL satırlarını (sondan okunmuş parça) özetler. İlk satır yarım olabilir; atlanır. */
export function sessionSummary(
  lines: string[],
  previous?: SessionSummary["yapilacaklar"],
): SessionSummary {
  // Kuyruk penceresi listenin kurulduğu çağrıları kaçırabilir: önceki okumanın listesiyle başlanır
  // (TodoWrite baştan yazar, TaskCreate aynı kimliği tekrar eklemez, TaskUpdate tekrarlanabilir).
  let todos = previous;
  const tools = new Map<string, ToolCall>();
  const messages: SessionSummary["messages"] = [];
  const addresses = new Map<string, string>();
  let turn: SessionSummary["kind"] = null;
  let context: number | null = null;
  let usage: TeamContextDump["son"] | null = null;
  let ctx: TeamContextDump["context"] | null = null;
  let ctxFull: (ContextOutput & { time: string }) | null = null;
  let compactAt: string | null = null;
  let model: string | null = null;
  let lastRecord: string | null = null;
  let pendingHelper = 0;
  let lastWorkSubmit: string | undefined;
  let lastPrompt: SessionSummary["sonIstem"];
  let lastQuestion: SessionSummary["sonSoru"];
  let promptFrom: string | undefined;
  // Bu turda koordinatöre teslim/soru gitti mi: gittiyse tur sonu metni soru sayılmaz (Bolt #210).
  let turnReported = false;
  // Süren asistan mesajının metni (bloklar ayrı kayıtlarda gelir; aynı mesaj kimliğinde birleşir).
  let assistantText = { id: "", text: "" };
  const arka = new Map<string, BackgroundTask>();
  const finished = new Set<string>();
  const finish = (id: string) => {
    arka.delete(id);
    finished.add(id);
  };
  const steps = new Map<string, TeamStep>();
  const narrations: Narration[] = [];
  // Araç kimliği → (birleşmiş olabilen) adım kimliği; adımdaki sonuçlanmamış araç sayısı.
  const stepIdentity = new Map<string, string>();
  const openTools = new Map<string, number>();
  let lastGroup: {
    anahtar: string;
    id: string;
    count: number;
    added: number;
    removed: number;
  } | null = null;
  const lastStep = () => [...steps.values()].at(-1);
  const putStep = (id: string, a: Omit<TeamStep, "id">) => {
    steps.set(id, { id, ...a });
    if (steps.size > STEP_LIMIT * 2) steps.delete(steps.keys().next().value!);
  };
  const addStep = (toolId: string, name: string, input: Record<string, unknown>, time: string) => {
    const edit = name === "Edit" || name === "Write" || name === "NotebookEdit";
    const path = str(input.file_path) || str(input.notebook_path);
    const key = NUMBERED[name]?.grup ?? (edit ? `dosya:${path}` : "");
    const draft = stepText(name, input);
    // Ardışık aynı grup (okuma, arama, aynı dosyada düzenleme) tek satırda birleşir.
    if (key && lastGroup?.anahtar === key && lastStep()?.id === lastGroup.id) {
      lastGroup.count += 1;
      lastGroup.added += draft.added ?? 0;
      lastGroup.removed += draft.removed ?? 0;
      const combined = edit
        ? { ...draft, added: lastGroup.added, removed: lastGroup.removed }
        : stepText(name, input, lastGroup.count);
      steps.set(lastGroup.id, { id: lastGroup.id, ...combined, done: false, time: time });
      stepIdentity.set(toolId, lastGroup.id);
      openTools.set(lastGroup.id, (openTools.get(lastGroup.id) ?? 0) + 1);
      return;
    }
    lastGroup = key
      ? { anahtar: key, id: toolId, count: 1, added: draft.added ?? 0, removed: draft.removed ?? 0 }
      : null;
    putStep(toolId, { ...draft, done: false, time: time });
    stepIdentity.set(toolId, toolId);
    openTools.set(toolId, 1);
  };
  const resume = (time: string) => (turn = { head: turn?.head ?? time, son: time });
  for (const line of lines) {
    if (!line.startsWith("{")) continue;
    let g: Input;
    try {
      g = JSON.parse(line) as Input;
    } catch {
      continue;
    }
    if (g.isSidechain) continue;
    // Özetleme sınırı: önceki asistan kaydının bağlamı artık geçersiz; yeni kayda dek bilinmiyor.
    // Elle /compact tur değildir: süren turu kapatır. Otomatik compact tur içinde olur; tur sürer.
    if (g.type === "system" && g.subtype === "compact_boundary") {
      compactAt = g.timestamp ?? compactAt;
      context = null;
      usage = null;
      ctx = null;
      ctxFull = null;
      if (g.compactMetadata?.trigger !== "auto") turn = null;
      continue;
    }
    if (g.type === "system" && g.subtype === "local_command" && g.contextUsage) {
      ctx = contextDump(g.contextUsage, g.timestamp ?? "") ?? ctx;
      continue;
    }
    // Etkileşimli Claude Code /context'i yalnız renkli metin olarak yazar (contextUsage yok). Başlık
    // sürüme göre "Context usage" ya da "Context Usage" (2.1.334).
    if (
      g.type === "system" &&
      g.subtype === "local_command" &&
      typeof g.content === "string" &&
      /Context usage/i.test(g.content)
    ) {
      const c = parseContextOutput(g.content);
      if (c) {
        const time = g.timestamp ?? "";
        ctxFull = { ...c, time: time };
        ctx = contextSummary(c, time);
        continue;
      }
    }
    // Tur sonu işareti; boştayken yazılan özet (away_summary) turu etkilemez.
    if (g.type === "system" && g.subtype === "turn_duration") {
      turn = null;
      pendingHelper = g.pendingBackgroundAgentCount ?? 0;
      continue;
    }
    // Arka plan işi bitti bildirimi (boştayken kuyruğa düşer, kayda attachment olarak yazılır).
    if (g.type === "attachment") {
      const a = g.attachment;
      if (a?.commandMode === "task-notification" && typeof a.prompt === "string") {
        for (const id of finishedTasks(a.prompt)) finish(id);
      }
      // Tur sürerken gelen ekip mesajı kayda kuyruk eki olarak yazılır; o da yeni istemdir.
      if (a?.type === "queued_command" && typeof a.prompt === "string" && g.timestamp)
        if (teamMessage(a.prompt)) {
          lastPrompt = { text: a.prompt, time: g.timestamp };
          const sender = messageSender(a.prompt);
          if (isCoordinatorName(sender)) promptFrom = sender;
        }
      continue;
    }
    if ((g.type !== "assistant" && g.type !== "user") || !g.timestamp) continue;
    // /context'in modele giden özeti (isMeta, "## Context Usage") etkinlik değildir: kart halkası
    // ölçtürünce boşta süresi (oturum temizliği) sıfırlanmasın.
    if (!(g.isMeta && /^## Context Usage\b/.test(str(g.message?.content))))
      lastRecord = g.timestamp;
    if (g.type === "assistant") {
      context = contextSize(g.message?.usage) ?? context;
      usage = lastUsage(g.message?.usage, g.timestamp) ?? usage;
    }
    // API hatası ve yerel sentetik kayıt model taşımaz: son gerçek model kalır.
    if (
      g.type === "assistant" &&
      !g.isApiErrorMessage &&
      g.message?.model &&
      g.message.model !== "<synthetic>"
    )
      model = g.message.model;
    const raw = g.message?.content;
    const content = Array.isArray(raw) ? (raw as unknown[]) : [];
    if (g.type === "assistant") {
      const text = content
        .map((b) =>
          (b as { type?: string }).type === "text" ? str((b as { text?: unknown }).text) : "",
        )
        .filter(Boolean)
        .join("\n");
      const mid = g.message?.id ?? g.timestamp;
      // Terminalde "●" ile görünen metin: yazı bloğu ya da boş olmayan (özet) düşünce bloğu.
      const visible = content
        .map((b) => {
          const block = b as { type?: string; text?: unknown; thinking?: unknown };
          return block.type === "text"
            ? str(block.text)
            : block.type === "thinking"
              ? str(block.thinking)
              : "";
        })
        .filter((t) => t.trim())
        .join("\n");
      const narration =
        g.isApiErrorMessage || g.message?.model === "<synthetic>" ? "" : narrationText(visible);
      if (narration) {
        narrations.push({
          id: g.uuid ?? `${mid}:${narration}`,
          text: narration,
          time: g.timestamp,
        });
        if (narrations.length > STEP_LIMIT) narrations.shift();
      }
      assistantText =
        mid === assistantText.id
          ? { id: mid, text: [assistantText.text, text].filter(Boolean).join("\n") }
          : { id: mid, text: text };
      // Aynı mesajda araç çağrısı da olabilir: koordinatöre teslim/soru tur sonundan önce sayılır.
      for (const raw of content) {
        const b = raw as { type?: string; name?: string; input?: unknown };
        if (b.type !== "tool_use") continue;
        const input = (b.input ?? {}) as Record<string, unknown>;
        if (
          (b.name === "SendMessage" &&
            typeof input.to === "string" &&
            isCoordinatorName(addresses.get(input.to) ?? sessionName(input.to))) ||
          ((b.name === "Bash" || b.name === "PowerShell") &&
            REPORT_COMMAND.test(str(input.command)))
        )
          turnReported = true;
      }
      if (TURN_DONE.has(g.message?.stop_reason ?? "")) {
        turn = null;
        lastQuestion =
          !turnReported && isAnswerWaiting(assistantText.text)
            ? { time: g.timestamp, text: questionText(assistantText.text) }
            : undefined;
      } else {
        resume(g.timestamp);
        lastQuestion = undefined;
      }
      for (const raw of content) {
        const b = raw as { type?: string; id?: string; name?: string; input?: unknown };
        if (b.type !== "tool_use" || !b.id || !b.name) continue;
        const input = (b.input ?? {}) as Record<string, unknown>;
        tools.set(b.id, { id: b.id, name: b.name, input: input, time: g.timestamp });
        // ToolSearch/ListAgents gibi iç araçlar akışı doldurmasın.
        if (!INNER_TOOLS.has(b.name)) addStep(b.id, b.name, input, g.timestamp);
        if (
          (b.name === "Bash" || b.name === "PowerShell") &&
          /\b(?:calisma\s+teslim|work\s+land)\b/.test(str(input.command))
        )
          lastWorkSubmit = g.timestamp;
        if (b.name === "SendMessage" && typeof input.to === "string") {
          const summary = shorten(str(input.summary) || firstLine(str(input.message)));
          messages.push({
            id: b.id,
            recipient: sessionName(input.to),
            time: g.timestamp,
            ...(summary ? { summary: summary } : {}),
          });
        }
      }
    } else {
      const text =
        typeof raw === "string"
          ? raw
          : content
              .map((b) =>
                (b as { type?: string }).type === "text" ? str((b as { text?: unknown }).text) : "",
              )
              .join("\n");
      for (const [address, name] of collectAddresses(text)) addresses.set(address, name);
      for (const id of finishedTasks(text)) finish(id);
      // Kullanıcı mesajı ya da araç sonucu: model çalışıyor. Kesinti turu bitirir.
      if (text.includes("[Request interrupted by user")) {
        turn = null;
        lastQuestion = undefined;
      }
      // Başka oturumdan gelen mesaj kayda isMeta ile yazılır ama modeli çalıştıran gerçek bir istemdir.
      else if (
        (!g.isMeta || teamMessage(text)) &&
        !g.queueTranscriptOnly &&
        !localRecord(g, text)
      ) {
        resume(g.timestamp);
        // Yeni istem (araç sonucu değil): "Started working" satırı; art arda gelenler tek satır.
        const result = content.some((b) => (b as { type?: string }).type === "tool_result");
        if (!result && text.trim()) {
          lastPrompt = { text: text, time: g.timestamp };
          lastQuestion = undefined;
          turnReported = false;
          if (teamMessage(text)) {
            const sender = messageSender(text);
            if (isCoordinatorName(sender)) promptFrom = sender;
          } else if (!g.isMeta && !systemPrompt(text)) promptFrom = "user";
        }
        if (!result && text.trim() && lastStep()?.text !== START_TEXT) {
          lastGroup = null;
          putStep(`bas-${g.timestamp}`, {
            kind: "baslangic",
            text: START_TEXT,
            done: true,
            time: g.timestamp,
          });
        }
      }
      for (const raw of content) {
        const b = raw as { type?: string; tool_use_id?: string; content?: unknown };
        if (b.type !== "tool_result" || !b.tool_use_id) continue;
        const call = tools.get(b.tool_use_id);
        const source = call?.name;
        tools.delete(b.tool_use_id);
        if (call && TODO_TOOLS.has(call.name)) {
          const error = (b as { is_error?: boolean }).is_error === true;
          const fresh = applyTool(
            todos?.list ?? [],
            call.name,
            call.input,
            resultText(b.content),
            error,
          );
          if (fresh) todos = { list: fresh, time: g.timestamp };
        }
        const stepId = stepIdentity.get(b.tool_use_id);
        const step = stepId ? steps.get(stepId) : undefined;
        if (step && stepId) {
          const open = (openTools.get(stepId) ?? 1) - 1;
          openTools.set(stepId, open);
          if (open <= 0) steps.set(stepId, { ...step, done: true });
        }
        // TaskStop ile durdurulan arka plan işi biter (bitiş bildirimi gelmez).
        const stopped =
          source === "TaskStop" ? /stopped task:?\s+([\w-]+)/i.exec(resultText(b.content)) : null;
        if (stopped) finish(stopped[1]!);
        // Yalnız başlatan aracın sonucu: dosya/komut çıktısındaki örnek metin (ör. test verisi) iş sayılmaz.
        const task = backgroundStart(resultText(b.content), g.timestamp);
        if (task && source && STARTER_TOOL[task.kind].has(source)) {
          const name =
            task.kind === "komut" && call
              ? shorten(str(call.input.description)) || commandSummary(str(call.input.command))
              : "";
          const command = task.kind === "komut" && call ? str(call.input.command) : "";
          const throttle = /\b(?:nazik\s+calistir|throttle\s+run)\b/i.test(command)
            ? commandPlain(command)
            : "";
          const targets = command ? redirectTargets(command) : [];
          arka.set(task.id, {
            ...task,
            ...(name ? { name: name } : {}),
            ...(command ? { command: command.slice(0, COMMAND_MAX) } : {}),
            ...(throttle ? { nazik: throttle } : {}),
            ...(targets.length ? { targets: targets } : {}),
          });
        }
      }
    }
  }
  const pending = [...tools.values()].at(-1) ?? null;
  return {
    pendingTool: pending,
    kind: turn,
    messages: messages.map((m) => ({ ...m, recipient: addresses.get(m.recipient) ?? m.recipient })),
    adresler: addresses,
    context: context,
    ...(usage || ctx
      ? {
          contextDump: {
            ...(usage ? { son: usage } : {}),
            ...(ctx ? { context: ctx } : {}),
          },
        }
      : {}),
    ...(ctxFull ? { contextTam: ctxFull } : {}),
    ...(compactAt ? { compactAt } : {}),
    model,
    lastRecord: lastRecord,
    pendingHelper: pendingHelper,
    ...(lastWorkSubmit ? { lastWorkSubmit: lastWorkSubmit } : {}),
    arkaPlan: [...arka.values()],
    finishedTasks: [...finished],
    steps: [...steps.values()],
    narrations: narrations,
    ...(lastPrompt ? { sonIstem: lastPrompt } : {}),
    ...(lastQuestion ? { sonSoru: lastQuestion } : {}),
    ...(promptFrom ? { promptFrom } : {}),
    ...(todos ? { yapilacaklar: todos } : {}),
  };
}

/**
 * Kartta gösterilecek son satırlar. Pencere içinde anlatım varsa çalışanın son anlatım cümleleri
 * (en yenisi altta; tur sürerken en yenisi "sürüyor"): araç satırı ve arayüz parçası yok. Yoksa
 * pencere içindeki son ADIM_LIMIT araç adımı; bitmemiş ama artık beklenmeyen (bayat) adım bitmiş
 * sayılır. Terminal kapalıysa boş.
 */
export function memberSteps(
  summary: SessionSummary | null,
  open: boolean,
  now: number,
): TeamStep[] {
  if (!open || !summary) return [];
  const narrations = (summary.narrations ?? []).filter(
    (a) => now - Date.parse(a.time) < STEP_WINDOW_MS,
  );
  if (narrations.length) {
    const ongoing = summary.kind != null && now - Date.parse(summary.kind.son) < TOOL_STALE_MS;
    return narrations.map((a, i) => ({
      id: `anlatim-${a.id}`,
      text: a.text,
      done: !(ongoing && i === narrations.length - 1),
      time: a.time,
    }));
  }
  return summary.steps
    .filter((a) => now - Date.parse(a.time) < STEP_WINDOW_MS)
    .slice(-STEP_LIMIT)
    .map((a) => (a.done || now - Date.parse(a.time) < TOOL_STALE_MS ? a : { ...a, done: true }));
}

/**
 * Süren turun başladığı an (ISO): Claude Code'un tur sayacıyla aynı başlangıç. Üye boştaysa ya da
 * tur bitip yalnız arka plan işi bekleniyorsa yok (kartta sayaç gizlenir).
 */
export function turnStart(
  summary: SessionSummary | null,
  action: TeamAction | undefined,
): string | undefined {
  if (!action || action.kind === "yenileniyor") return undefined;
  // Tur bitip yalnız arka plan bekleniyorsa tur yok; ön plandaki yardımcıda tur sürer.
  return summary?.kind?.head;
}

/** "3 yardımcı ajan", "1 arka plan işi", "2 yardımcı ajan, 1 arka plan işi". */
export function backgroundSummary(tasks: BackgroundTask[]): string {
  const agent = tasks.filter((i) => i.kind === "ajan").length;
  const command = tasks.length - agent;
  return [
    agent ? `${agent} ${agent > 1 ? "subagents" : "subagent"}` : "",
    command ? `${command} background ${command > 1 ? "jobs" : "job"}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** nazik sıra girişi bu komuta ait sayılır: aynı komut ve başlangıçtan bu kadar yakın sıraya girmiş. */
export const THROTTLE_MATCH_MS = 60_000;

/**
 * Arka plan komutu hâlâ iş yapıyor mu: çıktı dosyası son KOMUT_DURGUN_MS içinde yazılmış. Süreç
 * kimliği kayda düşmez; `nazik calistir` (render) ise çıktı yazmadan uzun sürer: onun yerine
 * nazik sıra girişi (aynı komut, başlangıca yakın) ve sürecinin yaşaması bakılır. Ölmüş ya da
 * susmuş komut boşta sayılır.
 */
export function isCommandLive(
  task: BackgroundTask,
  now: number,
  order: () => ThrottleEntry[] = throttleEntries,
  alive: (pid: number) => boolean = processAlive,
): boolean {
  const head = Date.parse(task.time);
  // Çıktı dosyası ya da komutun yönlendirdiği log (`> log 2>&1`): yakın zamanda yazıldıysa canlı.
  // Bu işten önce yazılmış hedef (eski log) sayılmaz.
  for (const path of [task.output, ...(task.targets ?? [])]) {
    if (!path) continue;
    try {
      const m = statSync(path).mtimeMs;
      if (now - m < COMMAND_IDLE_MS && (path === task.output || m >= head - THROTTLE_MATCH_MS))
        return true;
    } catch {
      // dosya yok: sıradakine bak
    }
  }
  if (!task.nazik) return false;
  // Zincirde birden çok nazik komutu (`nazik calistir -- a; nazik calistir -- b`): sonrakiler
  // sıraya başlangıçtan çok sonra girer; iş sürdükçe başlangıçtan sonraki girişler de bu işindir.
  const chain = (task.nazik.match(/\b(?:nazik\s+calistir|throttle\s+run)\b/gi) ?? []).length > 1;
  return order().some((g) => {
    const difference = Date.parse(g.sirayaGiris) - head;
    return (
      (Math.abs(difference) < THROTTLE_MATCH_MS || (chain && difference >= 0)) &&
      task.nazik!.includes(commandPlain(g.cmd)) &&
      alive(g.pid)
    );
  });
}

/** Toplantı sayfasında gösterilen düz metin sorunun üst sınırı (karakter; sonu kalır, soru oradadır). */
export const QUESTION_TEXT_MAX = 2400;

/** Düz metin soru: turun son asistan metni; uzunsa sondan kırpılır (soru genelde sonda). */
export function questionText(text: string): string {
  const t = text.trim();
  return t.length > QUESTION_TEXT_MAX ? `…${t.slice(-(QUESTION_TEXT_MAX - 1))}` : t;
}

/** AskUserQuestion girdisi → anket soruları (bozuk girdide boş liste; shared sorulariAyikla ile aynı). */
export function surveyQuestions(input: Record<string, unknown>): TeamSurveyQuestion[] {
  const qs = input.questions;
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q: Record<string, unknown>) => {
    if (typeof q?.question !== "string" || !Array.isArray(q.options)) return [];
    return [
      {
        question: q.question,
        title: typeof q.header === "string" ? q.header : "",
        options: q.options.flatMap((o: Record<string, unknown>) =>
          typeof o?.label === "string"
            ? [
                {
                  label: o.label,
                  description: typeof o.description === "string" ? o.description : "",
                },
              ]
            : [],
        ),
        multi: q.multiSelect === true,
      },
    ];
  });
}

/**
 * Çalışanın sorusu kime gider (2026-12-07): son istem koordinatörden geldiyse o koordinatör oturumu,
 * kullanıcı terminale kendisi yazdıysa ya da bilinmiyorsa undefined (kullanıcıya kart).
 */
export function questionRoute(summary: SessionSummary | null): string | undefined {
  const from = summary?.promptFrom;
  return from && isCoordinatorName(from) ? from : undefined;
}

/** Kullanıcıyı bekleyen ya da açılan terminalin eylemi: çalışıyor (meşgul) sayılmaz. */
export const PENDING: ReadonlySet<TeamAction["kind"]> = new Set(["onay", "cevap", "yenileniyor"]);

/**
 * Özet + terminal durumu → eylem (boştaysa undefined). Ham terminal çıktısına bakılmaz: boştaki
 * Claude Code da ekranı yeniden çizer, durum satırını ve özet yazar; bunlar iş sayılmaz.
 */
export function memberAction(
  summary: SessionSummary | null,
  status: {
    open: boolean;
    approvalTime: string | null;
    /** Terminal yeni oturumla açılıyor (olay-kancasi.ts yenileniyorMu). */
    yenileniyor?: boolean;
    /** Çalışan yardımcı ajan sayısı (olay kancası + kayıt); yoksa kayıttaki arka plan ajanları. */
    helpers?: number;
    /** Ayrıca sayılan Fable yardımcıları (yardimci'ye dahil değil). */
    fableHelpers?: number;
  },
  now: number,
  isLive: (task: BackgroundTask, now: number) => boolean = isCommandLive,
): TeamAction | undefined {
  if (!status.open) return undefined;
  // Yeni oturumda tur başladıysa (ilk iş mesajı geldi) yenileme bitmiştir: gerçek iş görünür.
  if (status.yenileniyor && !summary?.kind)
    return { kind: "yenileniyor", time: new Date(now).toISOString() };
  if (status.approvalTime) return { kind: "onay", time: status.approvalTime };
  const tool = summary?.pendingTool;
  // Soru kartı (AskUserQuestion) terminalde "1. Yes" istemi göstermez ve cevap gelene dek bekler:
  // bayatlamaz, kart "Cevabınızı bekliyor" kalır.
  const route = questionRoute(summary);
  if (tool?.name === "AskUserQuestion") {
    const questions = surveyQuestions(tool.input);
    return {
      kind: "cevap",
      time: tool.time,
      ...(questions.length ? { pending: { kind: "anket", questions: questions } } : {}),
      ...(route ? { routedTo: route } : {}),
    };
  }
  const fableHelpers = status.fableHelpers ?? 0;
  // Fable yardımcısı normal sayıya girmez, adıyla ayrı yazılır: "2 yardımcı ajan, Fable".
  const helperText = (n: number) =>
    [
      n ? `${n} ${n > 1 ? "subagents" : "subagent"}` : "",
      fableHelpers ? (fableHelpers > 1 ? `${fableHelpers} Fable` : "Fable") : "",
    ]
      .filter(Boolean)
      .join(", ");
  if (tool && now - Date.parse(tool.time) < TOOL_STALE_MS) {
    const e = toolAction(tool.name, tool.input, tool.time);
    // Ön plandaki yardımcı: kaç tane çalıştığı kancadan bilinir.
    if (e.kind === "bekliyor" && ((status.helpers ?? 0) > 1 || fableHelpers))
      return { ...e, detail: helperText(status.helpers ?? 0) };
    return e;
  }
  const turn = summary?.kind;
  if (turn && now - Date.parse(turn.son) < TURN_STALE_MS)
    return { kind: "dusunuyor", time: turn.son };
  // Tur kullanıcıya düz metinle soruyla bitti: boşta değil, cevabını bekliyor (arka plan işinden önce).
  if (summary?.sonSoru && !turn)
    return {
      kind: "cevap",
      time: summary.sonSoru.time,
      ...(summary.sonSoru.text ? { pending: { kind: "soru", text: summary.sonSoru.text } } : {}),
      ...(route ? { routedTo: route } : {}),
    };
  // Tur bitti ama yardımcı ajan ya da çıktısı hâlâ akan arka plan komutu (ör. test koşusu) sürüyor:
  // boşta değil, bekliyor. Çıktısı durgun komut (ör. kapanmış deneme sunucusu) boştadır: bildirimi gelmez.
  const arka = (summary?.arkaPlan ?? []).filter(
    (i) => now - Date.parse(i.time) < BACKGROUND_STALE_MS && (i.kind === "ajan" || isLive(i, now)),
  );
  const commands = arka.filter((i) => i.kind === "komut");
  const normal = status.helpers ?? arka.length - commands.length - fableHelpers;
  const agent = normal + fableHelpers;
  if (agent > 0 || commands.length) {
    const first = arka.length ? arka.reduce((a, b) => (a.time < b.time ? a : b)).time : turn?.son;
    // Yalnız arka plan komutu (ör. render, test koşusu): yardımcı ajan yok, ayrı etiket.
    if (!agent) {
      const detail = commands.length > 1 ? `${commands.length} commands` : commands[0]!.name;
      return {
        kind: "arkaplan",
        ...(detail ? { detail: detail } : {}),
        time: first ?? new Date(now).toISOString(),
      };
    }
    const detail = [
      agent ? helperText(normal) : "",
      commands.length
        ? `${commands.length} background ${commands.length > 1 ? "jobs" : "job"}`
        : "",
    ]
      .filter(Boolean)
      .join(", ");
    return { kind: "bekliyor", detail: detail, time: first ?? new Date(now).toISOString() };
  }
  return undefined;
}

/** Mesaj listesi: pencere içindekiler, en yeni son, en fazla MESSAGE_LIMIT. */
export function lastMessages(messages: TeamMessage[], now: number): TeamMessage[] {
  return messages
    .filter((m) => now - Date.parse(m.time) < MESSAGE_WINDOW_MS)
    .sort((a, b) => a.time.localeCompare(b.time))
    .slice(-MESSAGE_LIMIT);
}

/**
 * Oturum JSONL yolu: ~/.claude/projects/<cwd'nin güvenli adı>/<id>.jsonl; bulunamazsa (`tara`)
 * tüm proje klasörleri taranır.
 */
export function sessionFile(
  cwd: string,
  sessionId: string,
  projectsDir = join(homedir(), ".claude", "projects"),
  scan = true,
): string | null {
  const direct = join(projectsDir, cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`);
  if (existsSync(direct)) return direct;
  if (!scan) return null;
  try {
    for (const d of readdirSync(projectsDir)) {
      const p = join(projectsDir, d, `${sessionId}.jsonl`);
      if (existsSync(p)) return p;
    }
  } catch {
    // klasör yoksa oturum henüz yazılmadı
  }
  return null;
}

/** Bulunamayan oturum dosyası için tüm klasör taramasının aralığı. */
export const SESSION_SCAN_MS = 60_000;

/**
 * Oturum kimliği → JSONL yolu. Yeni oturumun dosyası ilk mesaj teslim edilince yazılır; o ana dek
 * bulunamaz. Doğrudan yol her yoklamada denenir (tek existsSync), tam tarama dakikada bir: dosya
 * çıktığı an görülür, sıfırlanan üye ilk dakika boşta görünmez.
 */
export class SessionFileFinder {
  private son: { sid: string; yol: string | null; scan: number } | null = null;

  constructor(
    private readonly cwd: string,
    private readonly projectsDir?: string,
  ) {}

  yol(sid: string, now: number): string | null {
    const s = this.son;
    if (s?.sid === sid && s.yol) return s.yol;
    const scan = s?.sid !== sid || now - s.scan >= SESSION_SCAN_MS;
    const path = sessionFile(this.cwd, sid, this.projectsDir, scan);
    this.son = { sid, yol: path, scan: scan ? now : s!.scan };
    return path;
  }
}

/** Geri tarama parçası (satır başı arama). */
const BACK_PART = 64 * 1024;

/** `konum`u içeren satırın başı (konumdan önceki son "\n"in bir sonrası; yoksa 0). */
export function lineStart(fd: number, location: number): number {
  const part = Buffer.alloc(BACK_PART);
  let last = location;
  while (last > 0) {
    const head = Math.max(0, last - BACK_PART);
    const n = readSync(fd, part, 0, last - head, head);
    const i = part.subarray(0, n).lastIndexOf(0x0a);
    if (i >= 0) return head + i + 1;
    last = head;
  }
  return 0;
}

/** Bir dosyanın sonunu okur; boyut ve zaman değişmediyse önceki sonucu verir. */
export class JsonlQueue {
  private anahtar = "";
  private summary: SessionSummary | null = null;
  /** Kuyruk penceresinin dışında kalan son istem (uzun turda görev mesajı baştadır); dosya başına bir kez okunur. */
  private oldPrompt: { path: string; prompt: SessionSummary["sonIstem"] } | null = null;
  private todo: { path: string; list: SessionSummary["yapilacaklar"] } | null = null;

  constructor(private readonly tailBytes = TAIL_BYTES) {}

  oku(path: string | null): SessionSummary | null {
    if (!path) return null;
    let st;
    try {
      st = statSync(path);
    } catch {
      return this.summary;
    }
    const key = `${path}|${st.size}|${st.mtimeMs}`;
    if (key === this.anahtar) return this.summary;
    let start = Math.max(0, st.size - this.tailBytes);
    const fd = openSync(path, "r");
    let buf: Buffer;
    try {
      // Pencere bir satırın ortasında başlıyorsa satırın başına dek geri gidilir: tek kayıt
      // pencereden büyük olabilir (ör. görsel okuyan aracın sonucu); atılırsa süren tur
      // görünmez, uzun düşünen üye boşta sanılır (2026-10-22).
      start = lineStart(fd, start);
      buf = Buffer.alloc(st.size - start);
      readSync(fd, buf, 0, buf.length, start);
    } finally {
      closeSync(fd);
    }
    const lines = buf.toString("utf8").split("\n");
    // Yapılacaklar: aynı dosyada önceki liste taban olur; pencere dosya başını kaçırıyorsa ve önceki
    // liste yoksa dosya bir kez baştan okunur.
    let base = this.todo?.path === path ? this.todo.list : undefined;
    if (!base && start > 0 && this.todo?.path !== path)
      base = sessionSummary(readFileSync(path, "utf8").split("\n")).yapilacaklar;
    const summary = sessionSummary(lines, base);
    this.todo = { path, list: summary.yapilacaklar };
    // Pencerede görülen istem hatırlanır: pencere ondan ileri kayınca dosya başındaki eski istem
    // (önceki iş) geri gelmesin.
    if (summary.sonIstem) this.oldPrompt = { path, prompt: summary.sonIstem };
    else if (start > 0) {
      if (this.oldPrompt?.path !== path) {
        const all = readFileSync(path, "utf8").split("\n");
        this.oldPrompt = { path, prompt: sessionSummary(all).sonIstem };
      }
      if (this.oldPrompt.prompt) summary.sonIstem = this.oldPrompt.prompt;
    }
    this.summary = summary;
    this.anahtar = key;
    return this.summary;
  }
}
