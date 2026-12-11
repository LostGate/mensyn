// Rol terminalleri: her rol için bir etkileşimli `claude` süreci (node-pty). Ekran sunucuda başsız bir
// xterm ile izlenir; arayüz bağlandığında ekranın temiz görüntüsü gönderilir, sonra canlı akar. Oturum kimliği saklanır, koordinatör
// yeniden başlasa da konuşma `--resume` ile sürer.
import {
  keyedResolve,
  dataPlaceResolve,
  layeredRuleFile,
  logicalSystemDir,
  stateFile,
} from "@workspace/shared/yerlesim";
import { isCoreLayout } from "@workspace/shared/core-version";
import { lockDenyRules } from "@workspace/shared/core-lock";
import { teamPermissionMode } from "@workspace/shared/safe-defaults";
import { claudeConfigFile, grantTrust, trustConsent } from "@workspace/shared/claude-trust";
import { teamAllowRules } from "@workspace/shared/team-permissions";
import { writeHookFile } from "./hook-files";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import pty from "node-pty";
import { hideWindows } from "../hide-windows";
import { installedClaude, resetInstalledClaude } from "../claude/exe";
import {
  TRIGGER_INTERVAL_MS,
  cliEstimated,
  activeVersion,
  markBad,
  paketExe,
  extractVersionError,
  versionFolder,
  writeTerminalVersion,
  writeTrigger,
  type VersionRecord,
} from "./claude-version";
import {
  SHUTDOWN_WAITING_MS,
  ShutdownWatcher,
  ENV_INTERVAL_MS,
  QUICK_EXIT_MS,
  openingDecision,
} from "./startup-decision";
import {
  QuestionCardWatcher,
  extractPermissionPrompt,
  extractQuestionCard,
  screenRunning,
} from "./permission-screen";
import { inputDraft } from "./input-draft";
import { keyedMemo, memoFor, readJsonCached } from "./file-cache";
import { HelperModelFinder } from "./helper-model";
import {
  TASK_OWNER_HOOK,
  TASK_OWNER_HOOK_FILE,
  OLD_TASK_OWNER_HOOK_FILE,
  taskOwnerHookCommand,
} from "./task-owner";
// Paketler CommonJS: ESM (tsx) altında adlı içe aktarma yok, varsayılan dışa aktarımdan alınır.
import serializePkg from "@xterm/addon-serialize";
import headlessPkg from "@xterm/headless";
import { repoRoot } from "../env";
import type { Logger } from "../logger";
import { documentToolEnv } from "../outputs";
import type {
  TeamStep,
  TeamContextDump,
  TeamAction,
  TeamMessage,
  TeamBackgroundCommand,
  TeamTodo,
} from "@workspace/db";
import {
  activeSetup,
  teamRoleList,
  terminalRoleList,
  workerRole,
  roleIdentity,
  teamPaths,
  teamPromptValues,
  type TeamRole,
  envBoth,
  envValue,
} from "@workspace/shared";
import { renderPrompt } from "@workspace/prompts";
import type { TeamRefresh, RefreshSource } from "./awareness";
import type { TeamStartError } from "./terminal-server";
import {
  EVENT_HOOK,
  EVENT_HOOK_FILE,
  OLD_EVENT_HOOK_FILE,
  EventRecord,
  hookStatus,
  eventFile,
  eventHooks,
} from "./event-hook";
import {
  PENDING,
  JsonlQueue,
  type SessionSummary,
  backgroundCommands,
  SessionFileFinder,
  turnStart,
  memberSteps,
  memberAction,
  questionRoute,
  todoSummary,
  contextSummary,
} from "./activity";
import type { ContextOutput } from "./context-output";
import {
  STATUSLINE_HOOK,
  STATUSLINE_HOOK_FILE,
  liveContext,
  readStatusline,
  statuslineCommand,
  statuslineFile,
} from "./statusline";

// node-pty terminal kapatırken windowsHide'sız fork ediyor (pencere-gizle.ts).
hideWindows();

/** Üyelerin "iş bitti" bildirimini gönderdiği oturum. */
const COORDINATOR_ROLE = "koordinator";

/** Mesajın alıcısı genel ya da proje koordinatörü mü (`koordinator`, `koordinator-<proje>`). */
export function isCoordinator(recipient: string): boolean {
  const name = recipient.toLowerCase();
  return name === COORDINATOR_ROLE || name.startsWith(`${COORDINATOR_ROLE}-`);
}

const { SerializeAddon } = serializePkg;
const HeadlessTerminal = headlessPkg.Terminal;
type HeadlessTerminal = InstanceType<typeof HeadlessTerminal>;

const SCROLLBACK_LINES = 5000;
// Hızlı çıkış eşiği (QUICK_EXIT_MS, acilis-karari.ts): açıldıktan hemen sonra kapanan `--resume`
// (bozuk/eksik oturum) yeni oturumla tekrarlanır. Altı terminal birden açılırken "No conversation
// found" 9 sn sürebiliyor (2026-10-19, çalışan adları kapalı kaldı); eşik bu yüzden geniş.
/**
 * Beklenmedik kapanmada (sıfır olmayan ya da hiç çıkış kodu: çökme, konsolun ölmesi) kendiliğinden
 * yeniden açma: kısa bekleme, rol başına pencere içinde en fazla birkaç deneme.
 */
const DISCONNECT_AGAIN_MS = 3_000;
const DISCONNECT_WINDOW_MS = 10 * 60_000;
const DISCONNECT_MAX = 3;
/** Süreç açılmadan gelen açılış hatasında yeniden deneme aralığı. */
export const START_RETRY_MS = 60_000;
const ACTIVE_WINDOW_MS = 120_000;
/** Sürdürülemeyen oturum bu kadar kez (pencere içinde) üst üste açılırsa otomatik açma durur. */
const RESUME_GIVE_UP = 3;
const RESUME_GIVE_UP_WINDOW_MS = 5 * 60_000;
/** Ekip değişikliği (kapatma, model değişimi) için terminalin sessiz kalması gereken süre. */
export const TEAM_CHANGE_QUIET_MS = 15_000;
const SUBMIT_DELAY_MS = 600;
/** Kart halkasının /context isteği: gönderildikten sonra bu süre tekrar gönderilmez. */
export const CONTEXT_COOLDOWN_MS = 30_000;
/** Meşgul çalışan için bekleyen istek bu süre içinde boşalmazsa düşer. */
export const CONTEXT_PENDING_MAX_MS = 15 * 60_000;
/** Kullanıcı terminale bu süre içinde yazdıysa gönderilmez (yazmayı bölmesin). */
const CONTEXT_INPUT_QUIET_MS = 10_000;
/** Sessiz düzeltme: ekranda bu süre yeni çıktı yoksa gönderilir (tur yeni bitmiş olabilir). */
export const CONTEXT_AUTO_QUIET_MS = 15_000;

/** Halkanın /context isteğinin sonucu. */
export type ContextRequestResult = "olculuyor" | "bekliyor" | "kapali";

export type TerminalEvent =
  | { t: "o"; d: string }
  | { t: "durum"; open: boolean; acik: boolean }
  /** Terminalin gerçek boyutu: pencereler bununla çizer (satır sonları sürecin genişliğine göre gelir). */
  | { t: "boyut"; c: number; r: number };

/**
 * Terminal durum çerçevesi. Kablo uyumu (alan 12): `acik` eski ad, eski web ve ekip kontrolü onu okur;
 * terminal sunucusu canlı güncellemede ve geri almada koordinatörden farklı sürümde kalabilir.
 */
export const statusFrame = (open: boolean): TerminalEvent => ({ t: "durum", open, acik: open });

type Listener = (event: TerminalEvent) => void;

/**
 * Ekip terminallerinin Claude Code'u (2026-12-07, sahip kararı #208): kullanıcının kurduğu, değiştirilmemiş
 * `claude` (installedClaude). Bulunamazsa ya da çok eskiyse anlaşılır hata fırlatır; terminalin start()'ı
 * bunu yakalar, terminalde gösterir ve aralıkla yeniden dener.
 */
export function claudeExecutable(): string {
  if (process.env.WORKSPACE_CLAUDE_EXE) return process.env.WORKSPACE_CLAUDE_EXE;
  return installedClaude().path;
}

/**
 * SDK'nın JS API'siyle (query) çalışan koordinatör kodu için: yalnız package-lock'taki JS SDK ile
 * aynı ana.küçük sürümdeki (0.3.x) exe. Yama sürümleri birlikte yayımlanıp geriye uyumlu; 0.4 gibi
 * bir atlamada JS tarafı elle yükseltilene dek package-lock exe'si kullanılır.
 */
export function sdkClaudeExecutable(): string {
  if (process.env.WORKSPACE_CLAUDE_EXE) return process.env.WORKSPACE_CLAUDE_EXE;
  return safeVersion(true).yol;
}

/** Dosyanın değişme zamanı; okunamazsa 0. */
function fileMtime(path: string): number {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

function safeVersion(compatible: boolean): VersionRecord {
  try {
    return activeVersion({ compatible: compatible });
  } catch {
    // durum dosyası okunamazsa package-lock exe'si
    const p = paketExe();
    return { ...p, cli: cliEstimated(p.sdk) };
  }
}

/** Çalıştırılabilirden önce verilen argümanlar (uçtan uca testte sahte claude betiği: node <betik>). */
export function claudeOnArguments(): string[] {
  const raw = envValue("WORKSPACE_CLAUDE_PRE_ARGS", "WORKSPACE_CLAUDE_ON_ARGS");
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Ajan ortamı: iç içe Claude Code işaretleri ve API anahtarı temizlenir; cad/eda/belge PATH'e eklenir. */
export function terminalEnv(base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_") || k === "ANTHROPIC_API_KEY") continue;
    // Ses servisi anahtarı yalnızca koordinatör sürecinde kalır.
    if (k === "ELEVENLABS_API_KEY") continue;
    if (k === "ANTHROPIC_BASE_URL") continue;
    // Servisi başlatan süreçten (ör. başka bir Claude Code oturumu) gelen renk kapatma işaretleri:
    // terminaller her zaman renkli.
    if (["NO_COLOR", "COLOR", "FORCE_COLOR", "npm_config_color"].includes(k)) continue;
    env[k] = v;
  }
  Object.assign(env, documentToolEnv(base));
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  // Paylaşılan node_modules\claude.exe kendini güncellemesin: Windows'ta çalışan exe'yi
  // claude.exe.old.<zaman> diye kenara alıyor, yenisini koyamayınca sonraki her süreç
  // "native binary not found" alıyordu (2026-10-07). Sürüm package-lock'tan gelir.
  env.DISABLE_AUTOUPDATER = "1";
  return env;
}

/** Rol sürecinin ortamı: terminal ortamı + rol kimliği (`calisma` worktree'yi buna göre açar). */
export function agentEnv(
  roleId: string,
  base: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return { ...terminalEnv(base), ...envBoth("WORKSPACE_ROLE", "WORKSPACE_ROL", roleId) };
}

/**
 * Çalışan terminalinin ortamı. Çalışanlar Workspace kökünde (`WORKSPACE_ROOT`) açıldığı için Claude Code'un otomatik
 * hafızası koordinatörün hafıza klasörünü yüklüyor ve yazabiliyordu (2026-12-02 ölçümü: her turda
 * +5.271 token). Koordinatörün hafızası yalnız koordinatörde kalır.
 */
export function workerEnv(
  roleId: string,
  base: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const env = agentEnv(roleId, base);
  if (roleId.toLowerCase() !== "koordinator") env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  return env;
}

/**
 * Claude Code klasör güvenini yolun yazımına göre tutar (`<kök>` ≠ `<kök>`).
 * Aynı klasörün daha önce güvenilen yazımı varsa onu kullan; yoksa ilk açılışta terminal sorar.
 */
export function trustedSpelling(dir: string, configPath = claudeConfigFile()): string {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  try {
    const config = JSON.parse(readFileSync(configPath, "utf8")) as {
      projects?: Record<string, { hasTrustDialogAccepted?: boolean }>;
    };
    for (const [key, value] of Object.entries(config.projects ?? {})) {
      if (value.hasTrustDialogAccepted && norm(key) === norm(dir)) return key;
    }
  } catch {
    // yapılandırma okunamazsa olduğu gibi
  }
  return dir;
}

/** Rolün son /context dökümü: `<ekip>\context-<rol>.json` (web de aynı adı kullanır). */
export const contextFile = (stateDir: string, role: string) =>
  join(stateDir, `context-${role}.json`);

/** Ekip durum klasörü (oturum kayıtları, rol dosyaları, terminal sunucusu bilgisi). */
export function teamFolder(dataDir: string): string {
  const dir = dataPlaceResolve(dataDir, "ekip");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Rol → model eşlemesi (2026-11-11): terminal sunucusu canlı güncellemede yeniden başlamaz, rolleri
 * açılıştaki paketten bellekte tutar; zor iş çalışanının Fable 5.2'ye geçişi bu yüzden oturum yenilemelerinde
 * uygulanmadı. Koordinatör her açılışta (canlı güncellemede yeniden başlar) güncel modelleri bu
 * dosyaya yazar; terminal sunucusu her oturum açılışında modeli buradan okur.
 */
export const ROLE_MODELS_FILE = "roller.json";

export function writeRoleModels(
  stateDir: string,
  roles: readonly TeamRole[] = teamRoleList(),
): void {
  const models = Object.fromEntries(roles.map((r) => [r.id, r.model]));
  const file = stateFile(stateDir, ROLE_MODELS_FILE);
  writeFileSync(`${file}.tmp`, JSON.stringify(models, null, 2));
  renameSync(`${file}.tmp`, file);
}

const roleModelsPath = keyedMemo((stateDir) => stateFile(stateDir, ROLE_MODELS_FILE));

/**
 * Rolün güncel modeli. Ayarlar'da açıkça seçilmiş model (kurulum `ekip.modeller`) her zaman geçerli;
 * seçim yoksa dosyadan (koordinatörün yazdığı varsayılan), o da yoksa bellekteki rol olduğu gibi.
 */
export function currentRole(stateDir: string, role: TeamRole): TeamRole {
  if (activeSetup().ekip.modeller[role.id]) return role;
  try {
    // Koordinatör her durum turunda üye başına sorar: yol ve içerik önbellekten (dosya değişince taze).
    const models = readJsonCached<Record<string, unknown>>(roleModelsPath(stateDir));
    const model = models[role.id];
    return typeof model === "string" && model && model !== role.model ? { ...role, model } : role;
  } catch {
    return role;
  }
}

/** Oturum kaydı dosyası (eski ad; çözümleyici diskteki adı seçer). */
export const SESSIONS_FILE = "oturumlar.json";
/** Kanca dosyaları: yeni ad asıl dosya, eski ad yönlendirme (hook-files.ts). */
export const SESSION_HOOK_FILE = "session-hook.mjs";
export const OLD_SESSION_HOOK_FILE = "oturum-kancasi.mjs";

export function readSessions(stateDir: string): Record<string, string> {
  const file = stateFile(stateDir, SESSIONS_FILE);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * Tek rolün oturum kimliğini kaydeder. Dosyayı iki süreç (terminal sunucusu ve koordinatör) yazar:
 * her yazımda dosya yeniden okunur, yalnızca bu rolün satırı değişir.
 */
export function saveSession(stateDir: string, id: string, sessionId: string): void {
  const sessions = { ...readSessions(stateDir), [id]: sessionId };
  writeFileSync(stateFile(stateDir, SESSIONS_FILE), JSON.stringify(sessions, null, 2));
}

/**
 * SessionStart kancası (2026-10-09): terminalde `/clear` (ya da yeni açılış) yeni oturum kimliği
 * verir; kanca bunu oturumlar.json'a yazar. Yoksa bağlam etiketi eski dosyayı ölçer ve yeniden
 * başlatmada `--resume` eski şişkin geçmişi geri getirir. Girdi stdin'den JSON; çıktı yazılmaz
 * (SessionStart çıktısı bağlama eklenir), hata sessizce yutulur.
 */
export const SESSION_HOOK = `import { readFileSync, writeFileSync } from "node:fs";
const [dosya, rol] = process.argv.slice(2);
try {
  let girdi = "";
  for await (const parca of process.stdin) girdi += parca;
  const { session_id: sid, source } = JSON.parse(girdi);
  if (rol && sid && (source === "clear" || source === "startup" || source === "compact")) {
    let oturumlar = {};
    try {
      oturumlar = JSON.parse(readFileSync(dosya, "utf8"));
    } catch {}
    if (oturumlar[rol] !== sid) {
      oturumlar[rol] = sid;
      writeFileSync(dosya, JSON.stringify(oturumlar, null, 2));
    }
  }
} catch {}
`;

/** Kanca komutu; yollar `/` ile (kanca kabuğu ters bölüyü kaçış sayabilir). */
export function sessionHookCommand(stateDir: string, roleId: string): string {
  const path = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  return [
    path(process.execPath),
    path(join(stateDir, SESSION_HOOK_FILE)),
    path(stateFile(stateDir, SESSIONS_FILE)),
    roleId,
  ].join(" ");
}

/**
 * Ağır iş kancası (2026-10-29): Bash/PowerShell komutu nazik sırasından geçmeden tam test, derleme,
 * yük testi, Blender/Remotion gibi ağır iş başlatıyorsa reddedilir ve `nazik calistir -- …` biçimi
 * söylenir (packages/nazik/heavy.mjs). Makine %94 CPU'ya çıkmıştı: birkaç çalışan aynı anda ağır iş.
 */
export function heavyTaskHookCommand(root: string = repoRoot): string {
  const path = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  return [path(process.execPath), path(join(root, "packages", "nazik", "hook.mjs"))].join(" ");
}

/**
 * Çekirdek kilidi (Mensyn kullanıcı kurulumu, 2026-12-06): `system` → `core\vX` düzenindeyse ekip
 * terminallerine kanca (kabuk + dosya araçları) ve izin listesi (dosya araçları) eklenir; kullanıcı istese
 * de çekirdeğe yazılmaz. Kanca yolu mantıksal `<kök>\system` üzerinden: güncellemede bağlantı çevrilse
 * de açık terminallerin kancası çalışır. Geliştirici kurulumunda boş.
 */
export function coreLockSettings(
  root: string = process.env.WORKSPACE_ROOT || dirname(logicalSystemDir(repoRoot)),
): {
  hook: { matcher: string; hooks: { type: "command"; command: string }[] } | null;
  deny: string[];
} {
  if (!isCoreLayout(root)) return { hook: null, deny: [] };
  const path = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  const script = join(root, "system", "packages", "shared", "src", "core-lock-hook.mjs");
  return {
    hook: {
      matcher: "Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell",
      hooks: [
        { type: "command", command: [path(process.execPath), path(script), path(root)].join(" ") },
      ],
    },
    deny: lockDenyRules(root),
  };
}

/** Ekipte açılacak kullanıcı MCP sunucularının izin listesi: `<veri>/config/team-mcp.json` (depo dışı). */
export const TEAM_MCP_FILE = "team-mcp.json";
/** İzin listesindeki sunucuların yapılandırması, terminallere `--mcp-config` ile verilir. */
export const TEAM_MCP_CONFIG_FILE = "team-mcp-servers.json";

/**
 * Ekip terminallerinin MCP sunucuları: izin listesindeki adlar (`{"servers":["higgsfield"]}`)
 * kullanıcı ayarından (`~/.claude.json` mcpServers) aynen alınır. Ad ve yapılandırma aynı kaldığı için
 * Claude Code'un sakladığı OAuth jetonu da eşleşir. Liste yoksa ya da bozuksa hiç sunucu yok;
 * claude.ai bağlayıcıları --strict-mcp-config ile yine yüklenmez.
 */
export function teamMcpServers(
  dataDir: string,
  userConfigPath = join(homedir(), ".claude.json"),
): Record<string, unknown> {
  const readJson = (p: string): unknown => {
    try {
      return JSON.parse(readFileSync(p, "utf8").trimStart());
    } catch {
      return null;
    }
  };
  const list = readJson(join(dataDir, "config", TEAM_MCP_FILE)) as
    { servers?: unknown } | unknown[] | null;
  const raw = Array.isArray(list) ? list : list?.servers;
  const names = Array.isArray(raw) ? raw.filter((n): n is string => typeof n === "string") : [];
  if (!names.length) return {};
  const user =
    (readJson(userConfigPath) as { mcpServers?: Record<string, unknown> } | null)?.mcpServers ?? {};
  const out: Record<string, unknown> = {};
  for (const name of names)
    if (user[name] && typeof user[name] === "object") out[name] = user[name];
  return out;
}

/** `oturumKancasi`: terminal rolleri; ayar dosyası role özel olur (kanca rolü argümanla alır). */
export function writeRoleFiles(
  stateDir: string,
  role: TeamRole,
  opts: { sessionHook?: boolean; mcpServers?: Record<string, unknown> } = {},
): { prompt: string; settings: string; mcp?: string } {
  const prompt = join(stateDir, `${role.id}.md`);
  writeFileSync(prompt, rolePrompt(role));
  // Diğer terminallerden gelen mesajlar onay beklemeden teslim edilir.
  // `language` yok (dil geçişi #142, 2026-12-03): cevap dili sabit değil, sahip hangi dilde yazarsa o;
  // kural ortak istemde ("Language and tone"). Sabit `language: "turkish"` bu kuralı ezerdi.
  const setting: Record<string, unknown> = { crossSessionInbound: "accept" };
  let settings = stateFile(stateDir, "ayarlar.json");
  const lock = coreLockSettings();
  // Hazır izinler (team-permissions.mjs): güvenli işler sorulmaz; kilidin deny kuralları her zaman önce gelir.
  setting.permissions = {
    allow: teamAllowRules(workspaceRoot()),
    ...(lock.deny.length ? { deny: lock.deny } : {}),
  };
  if (lock.hook) setting.hooks = { PreToolUse: [lock.hook] };
  if (opts.sessionHook) {
    writeHookFile(stateDir, SESSION_HOOK_FILE, OLD_SESSION_HOOK_FILE, SESSION_HOOK);
    writeHookFile(stateDir, EVENT_HOOK_FILE, OLD_EVENT_HOOK_FILE, EVENT_HOOK);
    writeHookFile(stateDir, TASK_OWNER_HOOK_FILE, OLD_TASK_OWNER_HOOK_FILE, TASK_OWNER_HOOK);
    // Olay kancası: yardımcı ajan başlangıç/bitişi ve yeni oturum anı (kart durumu, olay-kancasi.ts).
    const event = eventHooks(stateDir, role.id);
    setting.hooks = {
      ...event,
      PreToolUse: [
        ...(lock.hook ? [lock.hook] : []),
        {
          matcher: "Bash|PowerShell",
          hooks: [{ type: "command", command: heavyTaskHookCommand() }],
        },
        // Yazışma yönlendirmesi: koordinatöre giden mesaj işi veren koordinatöre (is-sahibi.ts).
        {
          matcher: "SendMessage",
          hooks: [{ type: "command", command: taskOwnerHookCommand(stateDir, role.id) }],
        },
      ],
      SessionStart: [
        {
          matcher: "startup|clear|compact",
          hooks: [{ type: "command", command: sessionHookCommand(stateDir, role.id) }],
        },
        ...event.SessionStart!,
      ],
    };
    // Canlı bağlam: statusline girdisi rol dosyasına (statusline.ts); ekrana bir şey yazmaz.
    writeFileSync(join(stateDir, STATUSLINE_HOOK_FILE), STATUSLINE_HOOK);
    setting.statusLine = {
      type: "command",
      command: statuslineCommand(stateDir, role.id),
      padding: 0,
    };
    settings = stateFile(stateDir, `${role.id}.ayarlar.json`);
  }
  writeFileSync(settings, JSON.stringify(setting, null, 2));
  if (!opts.mcpServers || !Object.keys(opts.mcpServers).length) return { prompt, settings };
  const mcp = join(stateDir, TEAM_MCP_CONFIG_FILE);
  writeFileSync(mcp, JSON.stringify({ mcpServers: opts.mcpServers }, null, 2));
  return { prompt, settings, mcp };
}

/** Workspace kökü: `.env` WORKSPACE_ROOT; yoksa sistem deposunun üstü (<kök>\sistem → <kök>). */
export function workspaceRoot(): string {
  return process.env.WORKSPACE_ROOT || resolve(repoRoot, "..");
}

/**
 * Kural klasörü (ekip, is-turleri): beyin varsa `<kök>\veri\beyin\kurallar` (tek kaynak,
 * başka makineye taşınır); yoksa depodaki `packages\prompts` (ilk kurulum tohumu).
 */
export function ruleFolder(root: string = workspaceRoot()): string {
  const brain = keyedResolve(teamPaths(root).brain, "veri/beyin", "kurallar");
  return existsSync(teamRuleFile(brain, "ortak.md"))
    ? brain
    : resolve(repoRoot, "packages", "prompts");
}

/** Ekip kural dosyası (eski adlarla: `ekip`, `ortak.md`, `calisan.md`, `koordinator.md`); bilgi deposu ve tohum iki adla da okunur. */
export const teamRuleFile = (rules: string, file: string): string =>
  keyedResolve(rules, "veri/beyin/kurallar", "ekip", file);

/**
 * Ekip kural dosyasının geçerli kopyası, dosya başına katmanlı (yerlesim.mjs ruleLayers): kullanıcı
 * (`<veri>/knowledge/rules`) > `extensions/overrides` > açık eklentiler > çekirdek (`packages/prompts`).
 * Kullanıcıda olmayan dosya çekirdek varsayılanından gelir; hiçbir katmanda yoksa eski yol (hata verir).
 */
export function layeredTeamRuleFile(root: string, file: string): string {
  return (
    layeredRuleFile(root, "ekip", file, { systemDir: repoRoot })?.path ??
    teamRuleFile(ruleFolder(root), file)
  );
}

/** İş türü dosyaları (kod, tasarım, elektronik, araştırma, belge): çalışan işe göre okur. */
export const taskTypesFolder = (root: string = workspaceRoot()): string =>
  // is-turleri → playbooks: bilgi deposu ve tohum iki adla da okunur
  keyedResolve(ruleFolder(root), "veri/beyin/kurallar", "is-turleri");

/**
 * Rolün sistem istemi: ortak ekip kuralları + rol dosyası (kural klasöründen). `{{profil}}` /
 * `{{gecici}}` / `{{isTurleri}}` yer tutucuları tek kaynaktan (`teamPaths`, @workspace/shared) doldurulur.
 */
export function rolePrompt(role: TeamRole, root: string = workspaceRoot()): string {
  const common = readFileSync(layeredTeamRuleFile(root, "ortak.md"), "utf8");
  const own = readFileSync(layeredTeamRuleFile(root, `${role.prompt}.md`), "utf8");
  return renderPrompt(`${common.trim()}\n\n${own.trim()}\n`, {
    ...teamPromptValues(root),
    isTurleri: taskTypesFolder(root),
  });
}

/**
 * Ekip oturumunun izin kipi: .env WORKSPACE_PERMISSION_MODE (varsayılan "default": her araç izin sorar).
 * auto yalnızca açıkça seçilince; auto'suz rol (noAutoMode) en fazla acceptEdits alır.
 */
export function permissionModeFor(
  role: TeamRole,
  env: Record<string, string | undefined> = process.env,
): "default" | "acceptEdits" | "auto" {
  const mode = teamPermissionMode(env);
  return role.noAutoMode && mode === "auto" ? "acceptEdits" : mode;
}

export function claudeArgs(
  role: TeamRole,
  files: { prompt: string; settings: string; mcp?: string },
  session: { id: string; resume: boolean },
): string[] {
  return [
    "--name",
    // Ayrı deneme yığını (worktree) canlı ekiple aynı oturum adını almasın: mesajlar karışır.
    `${envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? ""}${role.id}`,
    "--model",
    role.model,
    "--permission-mode",
    permissionModeFor(role),
    ...(role.noAutoMode ? ["--allowedTools", role.noAutoMode.allowedTools.join(",")] : []),
    "--append-system-prompt-file",
    files.prompt,
    "--settings",
    files.settings,
    // claude.ai bağlayıcıları her çağrıya ~50–70k token ekliyor (docs/decisions.md, 2026-09-26).
    "--strict-mcp-config",
    // Sahibin izin verdiği kullanıcı MCP sunucuları (teamMcpServers); --strict-mcp-config ile yalnız bunlar.
    ...(files.mcp ? ["--mcp-config", files.mcp] : []),
    // Claude in Chrome: kullanıcının tarayıcısında işlem (ör. sepete ekleme). --strict-mcp-config
    // ile birlikte çalışır; araçlar ertelenmiş yüklenir (~1,7k token, 2026-10-17 ölçümü).
    "--chrome",
    ...(session.resume ? ["--resume", session.id] : ["--session-id", session.id]),
  ];
}

/**
 * Terminal boyutu. `latest` (en son boyut bildiren pencere, ör. tam boy açılan ya da odaklanan)
 * varsa o kullanılır; diğer pencerelerde taşan kısım kırpılır. Yoksa bağlı pencerelerin en küçüğü.
 */
export function effectiveSize(
  sizes: Iterable<{ cols: number; rows: number }>,
  fallback: { cols: number; rows: number },
  latest?: { cols: number; rows: number } | null,
): { cols: number; rows: number } {
  let cols = Infinity;
  let rows = Infinity;
  if (latest) ({ cols, rows } = latest);
  else
    for (const s of sizes) {
      cols = Math.min(cols, s.cols);
      rows = Math.min(rows, s.rows);
    }
  if (cols === Infinity) return fallback;
  return { cols: Math.min(Math.max(cols, 20), 400), rows: Math.min(Math.max(rows, 5), 200) };
}

/**
 * Tarayıcıdaki xterm'in terminal sorgularına verdiği otomatik cevaplar (her pencere ayrı cevaplar;
 * süreç bunları yazılmış metin sanabilir). Tuş ve odak dizileri (ESC[I / ESC[O) korunur.
 */
export function stripTerminalReplies(data: string): string {
  /* eslint-disable no-control-regex -- terminal dizileri ESC/BEL içerir */
  return data
    .replace(/\x1b\[[?>=][\d;]*c/g, "") // cihaz özellikleri (DA1/DA2/DA3)
    .replace(/\x1b\[\??\d+;\d+R/g, "") // imleç konumu (CPR)
    .replace(/\x1b\[\??[\d;]+\$y/g, "") // mod durumu (DECRPM)
    .replace(/\x1b\[\d+;\d+;\d+t/g, "") // pencere boyutu
    .replace(/\x1bP[\s\S]*?\x1b\\/g, "") // DCS cevapları (XTVERSION, DECRQSS)
    .replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, ""); // OSC cevapları (renk sorguları)
  /* eslint-enable no-control-regex */
}

interface Client {
  send: Listener;
  size: { cols: number; rows: number } | null;
  /** Anlık görüntü gönderilene kadar gelen çıktı burada bekler (kayıp/çift olmasın). */
  pending: TerminalEvent[] | null;
}

class RoleTerminal {
  private proc: pty.IPty | null = null;
  private readonly screen: HeadlessTerminal;
  private readonly serializer = new SerializeAddon();
  private readonly clients = new Set<Client>();
  /** En son boyut bildiren pencere; terminal onun boyutunu alır. */
  private latest: Client | null = null;
  private size = { cols: 120, rows: 32 };
  lastOutputAt = 0;
  /** Son klavye girdisi (kullanıcı terminale yazıyorsa boşta sayılmaz). */
  lastInputAt = 0;
  /** Son gerçek tuş (odak dizileri hariç); kart halkasının /context'i yazmayı bölmesin. */
  lastKeyAt = 0;
  /** Son yeni oturum açılışı (konuşma sıfırlandı) ve kimin istediği. */
  lastRefresh: TeamRefresh | null = null;
  /** Süreç her açılıp kapandığında artar (etkinlik önbelleğinin anahtarı). */
  private procSeq = 0;
  private readonly jsonl = new JsonlQueue();
  /** Olay kancasının kaydı (yardımcı ajanlar, yeni oturum anı). */
  private readonly events: EventRecord;
  private finder: SessionFileFinder | null = null;
  private modeller = new HelperModelFinder();
  private approvalTime: string | null = null;
  /** Ekranda açık soru kartı (kayda cevaplanınca düşer; kart ve Toplantı sayfası). */
  private readonly questionCard = new QuestionCardWatcher();
  /** Son yazılan /context dökümünün anı (context-<rol>.json yalnız değişince yazılır). */
  private contextWritten = "";
  /** Koordinatöre son mesaj (iş bitti bildirimi); dosya sonu kaysa da korunur. */
  private lastDelivery: string | undefined;
  /** Konsol kopmasından sonra kendiliğinden yeniden açılışların zamanları. */
  private disconnects: number[] = [];
  /** Bu sürümde ardışık hızlı çıkışlar (sağlam açılışta sıfırlanır; acilis-karari.ts). */
  private openingError: { sdk: string; ortam: number; diger: number } | null = null;
  /** Az önce işaretleyip ondan döndüğümüz sürüm; sağlam açılışa dek zincir denetiminde. */
  private backReturned: string | null = null;
  /** Ertelenmiş yeniden açma (kapanış / ortam kodu); durdurulunca iptal. */
  private postponement: NodeJS.Timeout | null = null;
  /** Son açılışta kullanılan Claude Code (WORKSPACE_CLAUDE_EXE verildiyse null). */
  surum: VersionRecord | null = null;
  /** Son açılış denemesi süreç açılmadan hata verdi (sağlam açılışta silinir). */
  acilisHatasi: TeamStartError | null = null;
  /** Çıktıda "bu sürüm modeli desteklemiyor" görüldü; yeni sürüm gelince yeniden açılır. */
  versionError: { time: number; gereken: string } | null = null;
  /** Sürüm hatası araması için son çıktı (parçalara bölünen satırlar). */
  private exitQueue = "";
  /** Son açılıştan beri çıktının sonu (sürdürülen oturumun "No conversation found" hatası için). */
  private startTail = "";
  /** Sürdürülemeyen oturum kapanma zamanları (art arda döngüyü kesmek için). */
  private resumeFailures: number[] = [];
  /** Sonraki açılış kayıtlı oturumu sürdürmez (sürdürülemeyen oturuma bir daha dönülmez). */
  private forceFresh = false;
  /** Kurulu claude'un açılıştaki değişme zamanı: `claude update` sonrası boştayken yeniden açmak için. */
  private exeMtime = 0;
  /** Sürecin açıldığı model (Ayarlar'da model değişince boştayken aynı oturumla yeniden açılır). */
  launchModel: string | null = null;

  constructor(
    readonly role: TeamRole,
    private readonly team: TeamTerminals,
  ) {
    this.screen = new HeadlessTerminal({
      ...this.size,
      scrollback: SCROLLBACK_LINES,
      allowProposedApi: true,
    });
    this.screen.loadAddon(this.serializer);
    this.events = new EventRecord(team.eventPath(role.id));
    // Terminal sorgularını (DA, imleç konumu, sürüm) sunucudaki ekran cevaplar; pencereler cevaplamaz.
    this.screen.onData((d) => this.proc?.write(d));
  }

  get open(): boolean {
    return this.proc !== null;
  }

  /** Başsız ekranın görünen satırları (izin istemi tespiti için). */
  private visibleScreen(): string {
    const buf = this.screen.buffer.active;
    const lines: string[] = [];
    for (let i = buf.baseY; i < buf.baseY + this.size.rows; i++) {
      lines.push(buf.getLine(i)?.translateToString(true) ?? "");
    }
    return lines.join("\n");
  }

  private sessionPath(now: number): string | null {
    const sid = this.team.sessionOf(this.role.id);
    if (!sid) return null;
    this.finder ??= new SessionFileFinder(this.team.workspaceRoot, this.team.projectsFolder);
    return this.finder.yol(sid, now);
  }

  /** Bağlam boyutu (son asistan kaydı, token) ve son transcript kaydının zamanı. */
  /**
   * Aynı tikteki tekrar çağrılar (durum yayınında snapshot + measurements + messages) için son
   * sonuç: anahtar `now` ile ekranı ve kaydı değiştiren durum. Yeni çıktı, girdi, süreç ya da
   * yenileme gelince yeniden hesaplanır (2026-12-06).
   */
  private tickKey(now: number): string {
    return `${now}|${this.lastOutputAt}|${this.lastInputAt}|${this.procSeq}|${this.lastRefresh?.time ?? 0}`;
  }
  private activityMemo: { key: string; value: ReturnType<RoleTerminal["computeActivity"]> } | null =
    null;
  private contextMemo: { key: string; value: ReturnType<RoleTerminal["computeContext"]> } | null =
    null;

  contextMeasurement(now: number): ReturnType<RoleTerminal["computeContext"]> {
    const key = this.tickKey(now);
    if (this.contextMemo?.key !== key) this.contextMemo = { key, value: this.computeContext(now) };
    return this.contextMemo.value;
  }

  /** Anlık iş (eylem), son teslim ve bu üyenin gönderdiği mesajlar. */
  etkinlik(now: number): ReturnType<RoleTerminal["computeActivity"]> {
    const key = this.tickKey(now);
    if (this.activityMemo?.key !== key)
      this.activityMemo = { key, value: this.computeActivity(now) };
    return this.activityMemo.value;
  }

  private computeContext(now: number): {
    context: number | null;
    lastRecord: number;
    pendingHelper: number;
    dump?: TeamContextDump;
  } {
    const summary = this.jsonl.oku(this.sessionPath(now));
    const own = summary?.contextDump?.context;
    // Bu oturumda /context yoksa sabit kısım rolün son kaydedilen dökümünden (tahmin tabanı).
    const base = own ?? this.carriedContext(summary?.compactAt);
    const live = liveContext(
      {
        context: summary?.context ?? null,
        usageTime: summary?.contextDump?.son?.time,
        window: base?.window,
      },
      readStatusline(this.team.statuslinePath(this.role.id)),
      this.team.sessionOf(this.role.id),
    );
    const dump: TeamContextDump | undefined =
      summary?.contextDump || base || live
        ? {
            ...summary?.contextDump,
            ...(base ? { context: base } : {}),
            ...(live ? { live } : {}),
          }
        : undefined;
    return {
      context: live?.total ?? summary?.context ?? null,
      ...(dump ? { dump } : {}),
      lastRecord: summary?.lastRecord ? Date.parse(summary.lastRecord) : 0,
      pendingHelper: summary?.pendingHelper ?? 0,
    };
  }

  /**
   * Rolün son kaydedilen /context dökümü; yoksa undefined. Kayıt dosyanın yalnız sonu okunur: ölçüm
   * kaydı okunan kuyruktan düşünce bu oturumun dökümü buradan gelir. Başka oturumdansa ya da
   * sonrasında özetleme olduysa `carried` işaretli (yalnız sabit kısım için, düzeltme ister).
   */
  private carriedContext(compactAt?: string): NonNullable<TeamContextDump["context"]> | undefined {
    try {
      const c = readJsonCached<ContextOutput & { time?: string; sessionId?: string }>(
        this.team.contextPath(this.role.id),
      );
      if (!c.time || !Array.isArray(c.kategoriler) || !c.kategoriler.length) return undefined;
      const own =
        !!c.sessionId &&
        c.sessionId === this.team.sessionOf(this.role.id) &&
        !(compactAt && Date.parse(compactAt) > Date.parse(c.time));
      return { ...contextSummary(c, c.time), ...(own ? {} : { carried: true as const }) };
    } catch {
      return undefined;
    }
  }

  private computeActivity(now: number): {
    action?: TeamAction;
    lastDelivery?: string;
    messages: TeamMessage[];
    steps: TeamStep[];
    turnStartedAt?: string;
    helpers: number;
    fableHelpers: number;
    todo?: TeamTodo;
    backgroundCommands: TeamBackgroundCommand[];
  } {
    // Onay yalnız ekranın dibinde ayrıştırılabilen gerçek istem çerçevesiyle (izin-ekrani.ts).
    const prompt = this.open ? extractPermissionPrompt(this.visibleScreen()) : null;
    if (!prompt) this.approvalTime = null;
    else this.approvalTime ??= new Date(now).toISOString();
    const path = this.sessionPath(now);
    const summary = this.jsonl.oku(path);
    for (const [address, name] of summary?.adresler ?? []) this.team.learnAddress(address, name);
    this.writeContext(summary?.contextTam);
    // Teslim: genel ya da proje koordinatörüne (koordinator-<proje>) mesaj, ya da `calisma teslim`.
    const submissions = (summary?.messages ?? [])
      .filter((m) => isCoordinator(this.team.getName(m.recipient)))
      .map((m) => m.time);
    if (summary?.lastWorkSubmit) submissions.push(summary.lastWorkSubmit);
    for (const z of submissions)
      if (!this.lastDelivery || z > this.lastDelivery) this.lastDelivery = z;
    const hook = hookStatus(
      this.events.oku(),
      this.team.sessionOf(this.role.id),
      summary,
      this.lastRefresh ?? undefined,
      now,
      (id) => this.modeller.isFable(path, id),
    );
    const rawAction = memberAction(
      summary,
      { open: this.open, approvalTime: this.approvalTime, ...hook },
      now,
    );
    let action = rawAction?.recipient
      ? { ...rawAction, recipient: this.team.getName(rawAction.recipient) }
      : rawAction;
    // Takılı izin istemi: ne istendiği ekrandan (Toplantı sayfası terminale girmeden gösterir).
    if (action?.kind === "onay" && prompt) {
      action = { ...action, pending: prompt };
    } else if (this.open) {
      // Soru kartı: cevaplanana dek konuşma kaydında yok; ekrandan, yeni çıktı gelir gelmez.
      const sk = this.questionCard.oku(this.lastOutputAt, () => this.visibleScreen(), now);
      if (sk) {
        const route = questionRoute(summary);
        action = {
          kind: "cevap",
          time: sk.time,
          pending: sk.kart,
          ...(route ? { routedTo: route } : {}),
        };
      }
    } else this.questionCard.sifirla();
    const headTurn = turnStart(summary, rawAction);
    const todo = todoSummary(summary);
    return {
      ...(todo ? { todo: todo } : {}),
      backgroundCommands: this.open ? backgroundCommands(summary, now) : [],
      helpers: this.open ? hook.helpers : 0,
      fableHelpers: this.open ? hook.fableHelpers : 0,
      ...(headTurn ? { turnStartedAt: headTurn } : {}),
      ...(action ? { action: action } : {}),
      ...(this.lastDelivery ? { lastDelivery: this.lastDelivery } : {}),
      steps: memberSteps(summary, this.open, now),
      messages: (summary?.messages ?? []).map((m) => ({
        ...m,
        recipient: this.team.getName(m.recipient),
        sender: this.role.id,
      })),
    };
  }

  /** /context dökümünün tamamını kart katmanı için yazar (yalnız yeni /context gelince). */
  private writeContext(c: SessionSummary["contextTam"]): void {
    const key = c?.time ?? "";
    if (!c || key === this.contextWritten) return;
    this.contextWritten = key;
    try {
      const path = this.team.contextPath(this.role.id);
      // Oturum kimliğiyle: kayıt kuyruğundan düşünce de bu oturumun ölçümü olduğu bilinsin.
      const sessionId = this.team.sessionOf(this.role.id);
      writeFileSync(`${path}.tmp`, JSON.stringify({ ...c, sessionId }));
      renameSync(`${path}.tmp`, path);
    } catch {
      // döküm yazılamazsa katman hafif özetle açılır
    }
  }

  /**
   * Açılış hatası (2026-12-04: eski kodlu sunucu yeniden adlandırılmış istem dosyasını okuyamadı,
   * ENOENT yakalanmadı ve dört terminal sessizce kapalı kaldı): hata kaydedilir, durumda
   * `acilisHatasi` olarak koordinatöre gider (sağlık uyarısı) ve aralıkla yeniden denenir.
   */
  start(fresh = false): void {
    if (this.proc) return;
    try {
      this.startPty(fresh);
      this.acilisHatasi = null;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      this.team.log.error({ role: this.role.id, err }, "terminal could not start");
      if (this.proc) return; // süreç açıldı; sonraki adımdaki hata açılışı bozmaz
      // Hata sürdükçe ilk an korunur: koordinatör aynı arızayı her denemede yeniden bildirmesin.
      this.acilisHatasi = {
        zaman: this.acilisHatasi?.zaman ?? new Date().toISOString(),
        mesaj: message,
      };
      const retry = this.team.startRetryMs;
      this.output(
        `\r\n\x1b[2m[Terminal could not start: ${message}; retrying in ${Math.round(retry / 1000)} s…]\x1b[0m\r\n`,
      );
      this.emit(statusFrame(false));
      this.ertele(retry, fresh);
    }
  }

  private startPty(fresh: boolean): void {
    const saved = this.team.sessionOf(this.role.id);
    const session =
      saved && !fresh && !this.forceFresh
        ? { id: saved, resume: true }
        : { id: randomUUID(), resume: false };
    this.forceFresh = false;
    this.startTail = "";
    this.team.saveSession(this.role.id, session.id);
    const files = this.team.writeRoleFiles(this.role);
    const startedAt = Date.now();
    const version = process.env.WORKSPACE_CLAUDE_EXE ? null : this.team.terminalClaude();
    this.surum = version;
    this.exitQueue = "";
    this.exeMtime = version ? fileMtime(version.yol) : 0;
    const managed = this.team.claudeSource === "managed";
    const root = versionFolder();
    if (version && root && managed) {
      try {
        writeTerminalVersion(root, this.role.id, version);
      } catch {
        // durum bilgisi; açılışı engellemez
      }
    }
    const current = this.team.currentRole(this.role);
    this.launchModel = current.model;
    const proc = pty.spawn(
      version?.yol ?? claudeExecutable(),
      [...claudeOnArguments(), ...claudeArgs(current, files, session)],
      {
        name: "xterm-256color",
        ...this.size,
        cwd: this.team.workspaceRoot,
        env: workerEnv(this.role.id),
        useConpty: true,
      },
    );
    this.proc = proc;
    this.procSeq++;
    this.team.log.info({ role: this.role.id, resume: session.resume }, "terminal opened");
    this.emit(statusFrame(true));
    proc.onData((d) => {
      this.lastOutputAt = Date.now();
      this.output(d);
    });
    // Süreç hızlı çıkış eşiğini geçtiyse açılış sağlamdır: ardışık hata sayacı sıfırlanır.
    setTimeout(() => {
      if (this.proc !== proc) return;
      this.openingError = null;
      this.backReturned = null;
    }, QUICK_EXIT_MS).unref();
    proc.onExit(({ exitCode }) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.procSeq++;
      this.team.log.info({ role: this.role.id, exitCode }, "terminal closed");
      if (this.team.kapanis.kaydet(this.role.id, exitCode))
        this.team.log.warn(
          { role: this.role.id, waitingMs: this.team.kapanis.kalanMs() },
          "mass console close: Windows session may be shutting down; reopen postponed",
        );
      const sdk = version?.sdk ?? "";
      const previous =
        this.openingError?.sdk === sdk ? this.openingError : { sdk, ortam: 0, diger: 0 };
      // Sürüm işaretleme ve geri dönüş yalnız otomatik yükseltilen exe'de; kurulu claude'u kullanıcı günceller.
      const auto = !!(version && root && managed && version.yol !== paketExe().yol);
      const k = openingDecision({
        exitCode,
        sureMs: Date.now() - startedAt,
        resume: session.resume,
        oturumKayip: /No conversation found/i.test(this.startTail),
        otomatik: auto,
        kapanis: this.team.kapanis.kalanMs() > 0,
        onceki: previous,
        intervalMs: this.team.envIntervalMs,
      });
      if (k.tur === "olagan") this.openingError = null;
      switch (k.tur) {
        case "kapanis":
          // Kapanan oturumda açılan süreç 0xC0000142 verir; sürüm kanıtı değil, sayılmaz.
          this.team.log.warn(
            { role: this.role.id, exitCode, sdk: version?.sdk },
            "did not start during shutdown; version not counted, will reopen after shutdown",
          );
          this.ertele(0, false);
          return;
        case "ortam":
          this.openingError = { ...previous, ortam: k.deneme };
          this.team.log.warn(
            { role: this.role.id, exitCode, sdk: version?.sdk, deneme: k.deneme },
            "startup environment error; will retry at intervals",
          );
          this.output(
            `\r\n\x1b[2m[Claude Code failed to start (code ${exitCode}); retrying in ${Math.round(k.delayMs / 1000)} s…]\x1b[0m\r\n`,
          );
          this.emit(statusFrame(false));
          this.ertele(k.delayMs, false);
          return;
        case "oturumsuz":
          // Sürdürülecek oturum yok/bozuk: yeni oturumla aç. Bağlam gider: yenileme olarak yayınlanır,
          // açık görevi varsa farkındalık Genel koordinatöre hemen bildirir (2026-12-11 Luna/Bolt).
          this.lastRefresh = { time: Date.now(), kaynak: "acilis" };
          this.team.log.warn(
            {
              role: this.role.id,
              sureMs: Date.now() - startedAt,
              cikti: this.startTail.trim().slice(-300),
            },
            "saved session could not be resumed; new session",
          );
          if (this.giveUpResume()) return;
          this.start(true);
          return;
        case "yinele":
          this.openingError = { ...previous, diger: k.deneme };
          this.start(true);
          return;
        case "isaretle":
          this.openingError = null;
          if (this.markVersion(version!, root!, exitCode, k.ortam)) return;
          break;
      }
      if (exitCode !== 0 && this.openDisconnectAfter(proc.pid, exitCode)) return;
      this.output("\r\n\x1b[2m[Session closed. Press Enter to reopen.]\x1b[0m\r\n");
      this.emit(statusFrame(false));
    });
  }

  /**
   * Sürdürülemeyen oturum art arda ${RESUME_GIVE_UP} kez (pencere içinde) yeniden açıldıysa döngü kesilir:
   * otomatik açma durur, sağlık uyarısı Genel koordinatöre haber verir, Enter yeni oturumla açar.
   */
  private giveUpResume(): boolean {
    const now = Date.now();
    this.resumeFailures = [...this.resumeFailures, now].filter(
      (z) => now - z < RESUME_GIVE_UP_WINDOW_MS,
    );
    if (this.resumeFailures.length < RESUME_GIVE_UP) return false;
    this.resumeFailures = [];
    this.forceFresh = true;
    this.acilisHatasi = {
      zaman: new Date(now).toISOString(),
      mesaj: "the saved session could not be resumed several times in a row",
      durdu: true,
    };
    this.team.log.error(
      { role: this.role.id },
      "session keeps dying on resume; automatic reopening stopped",
    );
    this.output(
      "\r\n\x1b[2m[The session keeps closing on startup. Press Enter to open a new one.]\x1b[0m\r\n",
    );
    this.emit(statusFrame(false));
    return true;
  }

  /**
   * Tekrarlı ve kapanış dışı açılış hatası: sürüm süreli işaretlenir, öncekiyle yeniden açılır.
   * Az önce başka bir sürüm de açılmadıysa ortak neden: işaret yok, kendiliğinden açma yok, Enter
   * beklenir. İkisinde de true; işaret yazılamaz ya da dönülecek sürüm yoksa false (olağan akış).
   */
  private markVersion(
    version: VersionRecord,
    root: string,
    exitCode: number | undefined,
    env: boolean,
  ): boolean {
    let result: ReturnType<typeof markBad> | null = null;
    try {
      result = markBad(root, version.sdk, `${this.role.id} exit code ${exitCode} at startup`, {
        ...(exitCode !== undefined ? { kod: exitCode } : {}),
        ...(this.backReturned ? { backReturned: this.backReturned } : {}),
      });
    } catch {
      // yazılamazsa normal kapanma yoluna
    }
    if (!result) return false;
    if (result.durum === "zincir") {
      this.backReturned = null;
      this.team.log.warn(
        { role: this.role.id, sdk: version.sdk, diger: result.diger, exitCode },
        "two versions failed to start in a row; assumed a common cause, not marked",
      );
      this.output(
        `\r\n\x1b[2m[Claude Code ${version.cli} did not start either (${cliEstimated(result.diger)} just failed too); the problem is not the version. Press Enter to reopen.]\x1b[0m\r\n`,
      );
      this.emit(statusFrame(false));
      return true;
    }
    this.team.log.warn(
      {
        role: this.role.id,
        sdk: version.sdk,
        exitCode,
        bitis: new Date(result.bitis).toISOString(),
      },
      "claude version failed at startup; rolling back to the previous version",
    );
    if (safeVersion(false).yol === version.yol) return false;
    this.output(
      `\r\n\x1b[2m[Claude Code ${version.cli} did not start; reopening with the previous version…]\x1b[0m\r\n`,
    );
    // Ortam kodunda oturumun suçu yok: sürdürülerek açılır.
    this.backReturned = version.sdk;
    this.start(!env);
    return true;
  }

  /** `ms` sonra (ve toplu kapanış penceresi geçince) yeniden açar; `fresh`: yeni oturum. */
  private ertele(ms: number, fresh: boolean): void {
    if (this.postponement) clearTimeout(this.postponement);
    const open = () => {
      this.postponement = null;
      if (this.proc) return;
      const remaining = this.team.kapanis.kalanMs();
      if (remaining > 0) {
        this.postponement = setTimeout(open, remaining);
        return;
      }
      this.start(fresh);
    };
    this.postponement = setTimeout(open, Math.max(ms, this.team.kapanis.kalanMs()));
  }

  /**
   * Beklenmedik kapanma (2026-10-20: konsollar ölünce altı terminal aynı anda; çıkış kodu yoktu). Claude
   * Code süreci konsolsuz yaşamaya devam edebilir; aynı oturum iki kez açılmasın diye önce kapatılır,
   * sonra oturum sürdürülerek yeniden açılır. Sınır aşılırsa false (Enter ile elle açılır). Elle
   * çıkış (/exit, kod 0) buraya gelmez; durdurma ve yenileme onExit'e hiç uğramaz.
   */
  private openDisconnectAfter(pid: number, exitCode: number | undefined): boolean {
    const now = Date.now();
    this.disconnects = this.disconnects.filter((z) => now - z < DISCONNECT_WINDOW_MS);
    if (this.disconnects.length >= DISCONNECT_MAX) return false;
    this.disconnects.push(now);
    // Çıkış kodu varsa süreç kendisi bitmiştir; eski PID başka bir sürece verilmiş olabilir
    // (2026-10-20: teslim testinde ilgisiz bir vitest işçisi öldü). Yalnız konsolu ölüp kodu
    // gelmeyen (hâlâ yaşıyor olabilecek) süreç kapatılır.
    if (exitCode === undefined) {
      try {
        process.kill(pid);
      } catch {
        // zaten kapalı
      }
    }
    this.team.log.warn({ role: this.role.id, pid }, "unexpected exit; reopening terminal");
    this.output("\r\n\x1b[2m[Session closed unexpectedly; reopening…]\x1b[0m\r\n");
    this.emit(statusFrame(false));
    this.ertele(this.team.disconnectAgainMs, false);
    return true;
  }

  private output(d: string): void {
    this.startTail = (this.startTail + d).slice(-2000);
    this.screen.write(d);
    this.emit({ t: "o", d });
    this.versionErrorSearch(d);
  }

  /** Erken uyarı: "Claude Code X does not support this model; version Y or newer is required". */
  private versionErrorSearch(d: string): void {
    if (!this.surum) return;
    this.exitQueue = (this.exitQueue + d).slice(-4000);
    if (!/or newer is required/i.test(this.exitQueue)) return;
    const h = extractVersionError(this.exitQueue, this.surum.cli);
    this.exitQueue = "";
    if (!h) return;
    const now = Date.now();
    if (this.versionError && now - this.versionError.time < TRIGGER_INTERVAL_MS) return;
    this.versionError = { time: now, gereken: h.gereken };
    if (this.team.claudeSource === "installed") {
      // Kurulu claude'u Workspace güncellemez: kullanıcıya ne yapacağı söylenir; güncellenince
      // terminal boştayken aynı oturumla yeniden açılır (refreshVersion).
      this.team.log.warn({ role: this.role.id, ...h }, "installed claude is too old for the model");
      this.output(
        `\r\n\x1b[2m[Claude Code ${h.mevcut} is too old for this model (${h.gereken} or newer is required). Run \`claude update\`; the terminal reopens by itself when idle.]\x1b[0m\r\n`,
      );
      return;
    }
    this.team.log.warn(
      { role: this.role.id, ...h },
      "claude version error seen; upgrade triggered",
    );
    const root = versionFolder();
    if (!root) return;
    try {
      writeTrigger(root, {
        zaman: new Date(now).toISOString(),
        rol: this.role.id,
        mevcut: h.mevcut,
        gereken: h.gereken,
      });
    } catch (err) {
      this.team.log.error({ err }, "could not write version trigger");
    }
  }

  /**
   * Sürüm hatası veren terminal: etkin sürüm değiştiyse ve terminal boştaysa aynı oturumla yeniden
   * açılır (konuşma sürer). Açıldıysa true.
   */
  refreshVersion(now = Date.now()): boolean {
    if (!this.versionError || !this.proc || !this.surum) return false;
    if (this.team.claudeSource === "installed") {
      // Kurulu exe değişmediyse (claude update yapılmadı) bekle; değiştiyse sürüm yeniden okunur.
      if (fileMtime(this.surum.yol) === this.exeMtime) return false;
    } else if (safeVersion(false).yol === this.surum.yol) return false;
    const { action: action } = this.etkinlik(now);
    if (action !== undefined || now - this.lastInputAt < ACTIVE_WINDOW_MS) return false;
    this.versionError = null;
    if (this.team.claudeSource === "installed") resetInstalledClaude();
    this.team.log.info({ role: this.role.id }, "terminal reopening with the new Claude version");
    this.output("\r\n\x1b[2m[Reopening with the new Claude Code version…]\x1b[0m\r\n");
    this.stop();
    this.start();
    return true;
  }

  /** Boşta mı: süren tur, bekleyen onay/soru yok; son çıktı ve tuş `quietMs` kadar eski. */
  idle(now = Date.now(), quietMs = this.team.changeQuietMs): boolean {
    if (!this.proc) return true;
    if (this.etkinlik(now).action !== undefined) return false;
    return now - this.lastOutputAt >= quietMs && now - this.lastInputAt >= quietMs;
  }

  /**
   * Ayarlar'da modeli değişen terminal: boştaysa aynı oturumla yeni modelde yeniden açılır (konuşma
   * sürer, iş yarıda kesilmez). Açıldıysa true.
   */
  refreshModel(now = Date.now()): boolean {
    if (!this.proc || !this.launchModel) return false;
    const wanted = this.team.currentRole(this.role).model;
    if (wanted === this.launchModel || !this.idle(now)) return false;
    this.team.log.info(
      { role: this.role.id, from: this.launchModel, to: wanted },
      "terminal reopening with the new model",
    );
    this.output(
      "\r\n\x1b[2m[Model changed in Settings; reopening with the same session…]\x1b[0m\r\n",
    );
    this.stop();
    this.start();
    return true;
  }

  /** Kullanıcı yazmış gibi mesaj gönderir (kuyruk). Enter, metin işlendikten sonra ayrı basılır. */
  submit(text: string): boolean {
    const proc = this.proc;
    if (!proc) return false;
    proc.write(text.replace(/[\r\n]+/g, " "));
    setTimeout(() => {
      if (this.proc === proc) proc.write("\r");
    }, SUBMIT_DELAY_MS);
    return true;
  }

  /**
   * İstenen /context: bekliyor (gönderilmedi) ya da gönderildi (döküm bekleniyor). `auto`: tahmin
   * tabanını düzelten sessiz ölçüm (arayüzde not göstermez, süresi dolmaz).
   */
  private contextRequest: { istendi: number; gonderildi: number | null; auto?: true } | null = null;
  private contextSentAt = 0;
  /** Son otomatik düzeltmenin anahtarı (oturum | taban ölçümü | neden): her durum için bir kez. */
  private correctionKey = "";

  /**
   * Tahmin tabanı düzeltilmeli mi: nedeni ya da null. Canlı toplam yoksa (oturumda henüz model
   * cevabı yok) ölçülmez. Nedenler: bu oturumda ölçüm yok (yeni oturum, özetleme), pencere değişti
   * (model), canlı toplam sabit kısmın altına düştü (sabit kısım eskidi).
   */
  correctionReason(now = Date.now()): string | null {
    const dump = this.contextMeasurement(now).dump;
    const live = dump?.live;
    if (!live) return null;
    const c = dump.context;
    if (!c || c.carried) return "session";
    if (live.window && c.window && live.window !== c.window) return "window";
    const fixed = c.categories
      .filter((k) => k.kind === "used" && !/^messages$/i.test(k.name))
      .reduce((n, k) => n + k.token, 0);
    if (live.total < fixed) return "stale";
    return null;
  }

  /**
   * Bu an /context gönderilemez mi: nedeni ya da null. Çalışıyor, onay/soru bekliyor (eylem), ekranda
   * tur ya da istem var, az önce yazılmış ya da giriş kutusunda taslak var (kutu görünmüyorsa da).
   */
  contextBlocker(now = Date.now()): string | null {
    if (!this.proc) return "closed";
    if (this.etkinlik(now).action) return "busy";
    if (now - this.lastKeyAt < CONTEXT_INPUT_QUIET_MS) return "typing";
    const screen = this.visibleScreen();
    if (screenRunning(screen) || extractPermissionPrompt(screen) || extractQuestionCard(screen))
      return "busy";
    const draft = inputDraft(this.screen.buffer.active, this.size.rows);
    if (draft === null) return "no input box";
    if (draft) return "draft";
    return null;
  }

  /** Kart halkasının isteği: boştaysa hemen gönderir, meşgulse boşalınca bir kez (contextTick). */
  requestContext(now = Date.now()): ContextRequestResult {
    if (!this.proc) return "kapali";
    const r = this.contextRequest;
    // Bekleyen sessiz düzeltme elle istekle öne alınır (sessizlik beklemez, notu görünür).
    if (r && !(r.auto && r.gonderildi === null))
      return r.gonderildi === null ? "bekliyor" : "olculuyor";
    // Arka arkaya tıklama: az önce gönderildiyse yeniden gönderilmez.
    if (now - this.contextSentAt < CONTEXT_COOLDOWN_MS) return "olculuyor";
    this.contextRequest = { istendi: now, gonderildi: null };
    return this.contextTick(now) ?? "bekliyor";
  }

  /** Bekleyen isteği ilerletir (sunucu kısa aralıkla çağırır); süren durum ya da null. */
  contextTick(now = Date.now()): Exclude<ContextRequestResult, "kapali"> | null {
    if (!this.contextRequest && this.proc) this.scheduleCorrection(now);
    const r = this.contextRequest;
    if (!r) return null;
    if (!this.proc) {
      this.contextRequest = null;
      return null;
    }
    if (r.gonderildi !== null) {
      // Döküm geldi ya da beklenen süre doldu: istek kapanır.
      const dump = this.contextMeasurement(now).dump?.context?.time;
      const arrived = dump ? Date.parse(dump) >= r.gonderildi - 2_000 : false;
      if (arrived || now - r.gonderildi >= CONTEXT_COOLDOWN_MS) {
        this.contextRequest = null;
        return null;
      }
      return "olculuyor";
    }
    if (!r.auto && now - r.istendi >= CONTEXT_PENDING_MAX_MS) {
      this.contextRequest = null;
      return null;
    }
    if (this.contextBlocker(now)) return "bekliyor";
    // Sessiz düzeltme tur biter bitmez değil, ekran bir süre durulunca (yeni mesaj gelebilir).
    if (r.auto && now - this.lastOutputAt < CONTEXT_AUTO_QUIET_MS) return "bekliyor";
    this.submit("/context");
    r.gonderildi = now;
    this.contextSentAt = now;
    this.team.log.info({ role: this.role.id, auto: !!r.auto }, "context: /context sent");
    return "olculuyor";
  }

  /** Düzeltme gerekiyorsa (ve bu durum için daha önce istenmediyse) sessiz istek açar. */
  private scheduleCorrection(now: number): void {
    const reason = this.correctionReason(now);
    if (!reason) return;
    const key = `${this.team.sessionOf(this.role.id) ?? ""}|${this.contextMeasurement(now).dump?.context?.time ?? ""}|${reason}`;
    if (key === this.correctionKey) return;
    this.correctionKey = key;
    this.contextRequest = { istendi: now, gonderildi: null, auto: true };
  }

  /** Arayüzde gösterilen ölçüm durumu (istek yoksa ya da sessiz düzeltmeyse undefined). */
  contextState(): { status: "bekliyor" | "olculuyor"; time: string } | undefined {
    const r = this.contextRequest;
    if (!r || r.auto) return undefined;
    return r.gonderildi === null
      ? { status: "bekliyor", time: new Date(r.istendi).toISOString() }
      : { status: "olculuyor", time: new Date(r.gonderildi).toISOString() };
  }

  input(raw: string): void {
    const data = stripTerminalReplies(raw);
    if (!data) return;
    this.lastInputAt = Date.now();
    // Pencerenin odak dizileri (ESC[I / ESC[O) tuş değildir: kart halkası "yazıyor" saymasın.
    // eslint-disable-next-line no-control-regex
    if (data.replace(/\x1b\[[IO]/g, "")) this.lastKeyAt = this.lastInputAt;
    if (!this.proc) {
      if (data.includes("\r")) this.start();
      return;
    }
    this.proc.write(data);
  }

  private applySize(): void {
    const next = effectiveSize(
      [...this.clients].flatMap((c) => (c.size ? [c.size] : [])),
      this.size,
      this.latest?.size,
    );
    if (next.cols === this.size.cols && next.rows === this.size.rows) return;
    this.size = next;
    this.screen.resize(next.cols, next.rows);
    this.proc?.resize(next.cols, next.rows);
    this.emit({ t: "boyut", c: next.cols, r: next.rows });
  }

  /** Konuşmayı sıfırla: süreç kapanır, yeni oturumla açılır. `kaynak`: kim istedi. */
  restart(source: RefreshSource): void {
    this.lastRefresh = { time: Date.now(), kaynak: source };
    const old = this.proc;
    this.proc = null;
    this.procSeq++;
    old?.kill();
    this.screen.reset();
    this.emit({ t: "o", d: "\x1b[2J\x1b[3J\x1b[H" });
    this.start(true);
  }

  /** Yeni pencere: önce ekranın o anki görüntüsü, ardından canlı çıktı. */
  connect(send: Listener): {
    resize: (cols: number, rows: number) => void;
    close: () => void;
  } {
    const client: Client = { send, size: null, pending: [] };
    this.clients.add(client);
    // Boş yazma, kuyruktaki tüm çıktı işlendikten sonra döner; sonrası `pending`'e düşer.
    this.screen.write("", () => {
      if (!this.clients.has(client)) return;
      send({ t: "boyut", c: this.size.cols, r: this.size.rows });
      send({ t: "o", d: this.serializer.serialize() });
      send(statusFrame(this.open));
      for (const e of client.pending ?? []) send(e);
      client.pending = null;
    });
    return {
      resize: (cols, rows) => {
        if (!Number.isInteger(cols) || !Number.isInteger(rows)) return;
        client.size = { cols, rows };
        this.latest = client;
        this.applySize();
      },
      close: () => {
        this.clients.delete(client);
        if (this.latest === client) this.latest = null;
        this.applySize();
      },
    };
  }

  stop(): void {
    if (this.postponement) clearTimeout(this.postponement);
    this.postponement = null;
    const p = this.proc;
    this.proc = null;
    this.procSeq++;
    p?.kill();
  }

  /** Rol ekipten çıktı: bağlı pencerelere kapalı durumu bildirilir. */
  kapandiBildir(): void {
    this.output(
      "\r\n\x1b[2m[This agent left the team (Settings); the terminal is closed.]\x1b[0m\r\n",
    );
    this.emit(statusFrame(false));
  }

  private emit(event: TerminalEvent): void {
    for (const c of this.clients) {
      if (c.pending) c.pending.push(event);
      else c.send(event);
    }
  }
}

export class TeamTerminals {
  private readonly terminals = new Map<string, RoleTerminal>();
  private readonly stateDir: string;
  private readonly dataDir: string;
  private sessions: Record<string, string> = {};
  /** oturumlar.json'un son okunan değişme zamanı (kanca dosyayı dışarıdan yazar). */
  private sessionsMtime = 0;
  /** Oturum kaydının diskteki yolu (çözümleyici her çağrıda klasörleri yokluyordu). */
  private readonly sessionsPath = memoFor(() => stateFile(this.stateDir, SESSIONS_FILE));

  readonly workspaceRoot: string;
  /** Konsol kopmasından sonra yeniden açmadan önce bekleme (test kısaltır). */
  disconnectAgainMs = DISCONNECT_AGAIN_MS;
  /** Toplu konsol kapanmasından sonra yeniden açmadan önce bekleme (test kısaltır). */
  shutdownWaitingMs = SHUTDOWN_WAITING_MS;
  /** Ortam kodlu açılış hatasında yeniden deneme aralığı (test kısaltır). */
  envIntervalMs = ENV_INTERVAL_MS;
  /** Süreç açılmadan gelen açılış hatasında (ör. eksik istem dosyası) yeniden deneme aralığı. */
  startRetryMs = START_RETRY_MS;
  /** Ekip değişikliğinde (kapatma, model) terminalin sessiz kalması gereken süre (test kısaltır). */
  changeQuietMs = TEAM_CHANGE_QUIET_MS;
  /** Toplu konsol kapanması (Windows oturumu kapanıyor olabilir). */
  readonly kapanis = new ShutdownWatcher({ waitingMs: () => this.shutdownWaitingMs });
  /**
   * Terminallerin Claude Code kaynağı. "installed" (varsayılan, #208): kullanıcının kurduğu `claude`.
   * "managed": SDK paketinin otomatik yükseltilen exe'si (claude-version.ts); yalnız yükseltme senaryosu
   * testinde seçilir, sürüm işaretleme ve tetik yalnız bu kipte çalışır.
   */
  claudeSource: "installed" | "managed" = "installed";

  /** Bu açılışta terminalin çalıştıracağı Claude Code. */
  terminalClaude(): VersionRecord {
    if (this.claudeSource === "managed") return safeVersion(false);
    const installed = installedClaude();
    return { sdk: "", cli: installed.version, yol: installed.path };
  }

  constructor(
    workspaceRoot: string,
    dataDir: string,
    readonly log: Logger,
    /** Claude Code oturum kayıtlarının klasörü (test için; varsayılan ~/.claude/projects). */
    readonly projectsFolder?: string,
  ) {
    // Kurulumda onay verildiyse (WORKSPACE_CLAUDE_TRUST) kökün Claude Code güveni eksikse yeniden yazılır:
    // terminaller (cwd = kök) ve kökün altındaki klasörler güven sorusu sormaz (claude-trust.mjs).
    if (trustConsent()) {
      try {
        if (grantTrust(workspaceRoot).changed)
          log.info({ root: workspaceRoot }, "Claude Code folder trust written");
      } catch (err) {
        log.warn({ err }, "could not write Claude Code folder trust");
      }
    }
    this.workspaceRoot = trustedSpelling(workspaceRoot);
    this.stateDir = teamFolder(dataDir);
    this.dataDir = dataDir;
    this.sessions = readSessions(this.stateDir);
    // Sohbet oturumu olan roller (koordinatör) PTY açmaz; KoordinatorOturumu yürütür.
    for (const role of terminalRoleList())
      this.terminals.set(role.id, new RoleTerminal(workerRole(role.id), this));
  }

  /** `startAll` çağrıldı mı: ekibe sonradan eklenen rol ancak o zaman kendiliğinden açılır. */
  private started = false;
  /** Ekipten çıkan (sayı azaldı) ama işi bitene dek açık kalan roller. */
  private readonly leaving = new Set<string>();
  /**
   * Ekipten çıkan çalışan neden henüz kapatılamaz (açık iş, commit'lenmemiş değişiklik); null: engel
   * yok. Terminal sunucusu giriş noktası verir (reset-guard); yoksa yalnız boşta olması yeter.
   */
  closeBlocker: ((role: string) => string | null) | null = null;

  /** `fresh`: kayıtlı oturumlar sürdürülmez, yenileri açılır. */
  startAll(fresh = false): void {
    this.started = true;
    for (const t of this.terminals.values()) t.start(fresh);
  }

  /** Ekipten çıkmakta olan (işi bitince kapanacak) roller. */
  leavingRoles(): string[] {
    return [...this.leaving];
  }

  /**
   * Ekibi kurulumla eşitler (Ayarlar'da sayı ya da model değişti; terminal sunucusu turu):
   * - eklenen rol hemen yeni oturumla açılır,
   * - çıkan rol boşalınca (tur, onay, açık iş, commit'lenmemiş değişiklik yok) kapanır; o ana dek
   *   açık kalır ve `leaving` olarak yayınlanır; sayı yeniden artarsa ekipte kalır,
   * - modeli değişen rol boştayken aynı oturumla yeni modelde yeniden açılır.
   */
  syncWithSetup(now = Date.now()): { opened: string[]; closed: string[]; remodeled: string[] } {
    const wanted = new Set(terminalRoleList().map((r) => r.id));
    const result = { opened: [] as string[], closed: [] as string[], remodeled: [] as string[] };
    for (const id of wanted) {
      this.leaving.delete(id);
      if (this.terminals.has(id)) continue;
      const t = new RoleTerminal(workerRole(id), this);
      this.terminals.set(id, t);
      // Daha önce ekipten çıkmış rolün eski konuşması sürdürülmez.
      if (this.started) t.start(true);
      result.opened.push(id);
      this.log.info({ role: id }, "team grew: terminal added");
    }
    for (const [id, t] of this.terminals) {
      if (wanted.has(id)) {
        if (t.refreshModel(now)) result.remodeled.push(id);
        continue;
      }
      if (!this.leaving.has(id)) {
        this.leaving.add(id);
        this.log.info({ role: id }, "team shrank: terminal closes once its work is done");
      }
      if (t.open && (!t.idle(now) || this.closeBlocker?.(id))) continue;
      t.stop();
      t.kapandiBildir();
      this.terminals.delete(id);
      this.leaving.delete(id);
      result.closed.push(id);
      this.log.info({ role: id }, "team shrank: terminal closed");
    }
    return result;
  }

  get(id: string): RoleTerminal | undefined {
    return this.terminals.get(id);
  }

  /** Son iki dakikada çıktı üreten terminal var mı (uyku engelleme için). */
  recentlyActive(now = Date.now()): boolean {
    return [...this.terminals.values()].some((t) => now - t.lastOutputAt < ACTIVE_WINDOW_MS);
  }

  /** Her rolün açık olup olmadığı, son çıktı zamanı (ms; hiç yoksa 0) ve anlık işi. */
  snapshot(now = Date.now()): {
    id: string;
    open: boolean;
    lastOutputAt: number;
    busy: boolean;
    action?: TeamAction;
    lastDelivery?: string;
    steps?: TeamStep[];
    yenileme?: TeamRefresh;
    turnStartedAt?: string;
    helpers?: number;
    fableHelpers?: number;
    todo?: TeamTodo;
    backgroundCommands?: TeamBackgroundCommand[];
    acilisHatasi?: TeamStartError;
    leaving?: boolean;
  }[] {
    return [...this.terminals.values()].map((t) => {
      const {
        action: action,
        lastDelivery: lastSubmit,
        steps: steps,
        turnStartedAt: headTurn,
        helpers: helper,
        fableHelpers: fableHelpers,
        todo: todo,
        backgroundCommands: backgroundCommands,
      } = t.etkinlik(now);
      return {
        id: t.role.id,
        open: t.open,
        lastOutputAt: t.lastOutputAt,
        // Çalışıyor: transcript'te süren tur (onay beklerken çalışmıyor sayılır).
        busy: action !== undefined && !PENDING.has(action.kind),
        ...(action ? { action: action } : {}),
        ...(lastSubmit ? { lastDelivery: lastSubmit } : {}),
        ...(steps.length ? { steps: steps } : {}),
        ...(headTurn ? { turnStartedAt: headTurn } : {}),
        ...(helper ? { helpers: helper } : {}),
        ...(fableHelpers ? { fableHelpers: fableHelpers } : {}),
        ...(todo ? { todo: todo } : {}),
        ...(backgroundCommands.length ? { backgroundCommands: backgroundCommands } : {}),
        ...(t.lastRefresh ? { yenileme: t.lastRefresh } : {}),
        ...(t.acilisHatasi && !t.open ? { acilisHatasi: t.acilisHatasi } : {}),
        ...(this.leaving.has(t.role.id) ? { leaving: true } : {}),
      };
    });
  }

  /** Oturum temizliği için ölçüm: açık mı, meşgul mü, bağlam, boşta süresi (transcript + klavye). */
  measurements(now = Date.now()): {
    id: string;
    open: boolean;
    busy: boolean;
    context: number | null;
    bostaMs: number;
    pendingHelper: number;
    dump?: TeamContextDump;
  }[] {
    return [...this.terminals.values()].map((t) => {
      const { action: action } = t.etkinlik(now);
      const { context: context, lastRecord, pendingHelper, dump } = t.contextMeasurement(now);
      const last = Math.max(lastRecord, t.lastInputAt);
      return {
        id: t.role.id,
        open: t.open,
        // izin istemi açıkken de dokunulmaz (/clear diyaloğa yazılmasın)
        busy: action !== undefined,
        context: context,
        bostaMs: last ? now - last : Number.POSITIVE_INFINITY,
        pendingHelper,
        ...(dump ? { dump } : {}),
      };
    });
  }

  /** Terminallerin son 2 dakikadaki SendMessage'ları. */
  messages(now = Date.now()): TeamMessage[] {
    return [...this.terminals.values()].flatMap((t) => t.etkinlik(now).messages);
  }

  private readonly adresler = new Map<string, string>();

  /** Oturum adresi (uds:…) → ad; cevaplar ada değil adrese gönderilir. */
  learnAddress(address: string, name: string): void {
    this.adresler.set(address, name);
  }

  addressList(): [string, string][] {
    return [...this.adresler];
  }

  getName(recipient: string): string {
    return this.adresler.get(recipient) ?? recipient;
  }

  /** Üyenin konuşmasını sıfırla (yeni oturum; arayüzdeki "yeni konuşma" ile aynı yol). */
  newSession(id: string): boolean {
    const t = this.terminals.get(roleIdentity(id));
    if (!t?.open) return false;
    t.restart("sifirlama");
    return true;
  }

  submit(id: string, text: string): boolean {
    // eski uzman adı (mekanik, arge…) geçiş takma adı: yeni çalışana gider
    return this.terminals.get(roleIdentity(id))?.submit(text) ?? false;
  }

  /** Kart halkasının /context isteği (terminal-server `baglamOlc`). */
  requestContext(id: string, now = Date.now()): ContextRequestResult {
    return this.terminals.get(roleIdentity(id))?.requestContext(now) ?? "kapali";
  }

  /** Bekleyen /context isteklerini ilerletir. */
  contextTick(now = Date.now()): void {
    for (const t of this.terminals.values()) t.contextTick(now);
  }

  contextState(id: string): { status: "bekliyor" | "olculuyor"; time: string } | undefined {
    return this.terminals.get(roleIdentity(id))?.contextState();
  }

  sessionOf(id: string): string | undefined {
    try {
      const m = statSync(this.sessionsPath()).mtimeMs;
      if (m !== this.sessionsMtime) {
        this.sessionsMtime = m;
        this.sessions = readSessions(this.stateDir);
      }
    } catch {
      // dosya yoksa bellektekiyle
    }
    return this.sessions[id];
  }

  saveSession(id: string, sessionId: string): void {
    this.sessions[id] = sessionId;
    saveSession(this.stateDir, id, sessionId);
  }

  /** Rolün son /context dökümünün tamamı (kart katmanı okur; /api/ekip/context). */
  contextPath(id: string): string {
    return contextFile(this.stateDir, id);
  }

  /** Rolün canlı bağlam dosyası (statusline komutu yazar; statusline.ts). */
  statuslinePath(id: string): string {
    return statuslineFile(this.stateDir, id);
  }

  /** Rolün olay kancası kaydı (olay-kancasi.ts). */
  eventPath(id: string): string {
    return eventFile(this.stateDir, id);
  }

  /** Kullanıcı MCP sunucularının okunduğu Claude Code ayarı (test için değiştirilebilir). */
  mcpUserConfig = join(homedir(), ".claude.json");

  writeRoleFiles(role: TeamRole): { prompt: string; settings: string; mcp?: string } {
    const mcpServers = teamMcpServers(this.dataDir, this.mcpUserConfig);
    return writeRoleFiles(this.stateDir, role, { sessionHook: true, mcpServers });
  }

  currentRole(role: TeamRole): TeamRole {
    return currentRole(this.stateDir, role);
  }

  /** Sürüm hatası veren boştaki terminalleri yeni sürümle yeniden açar (terminal sunucusu turu). */
  surumIzle(now = Date.now()): string[] {
    return [...this.terminals.values()].filter((t) => t.refreshVersion(now)).map((t) => t.role.id);
  }

  stopAll(): void {
    for (const t of this.terminals.values()) t.stop();
  }
}
