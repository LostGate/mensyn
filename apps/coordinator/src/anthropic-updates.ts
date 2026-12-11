// Anthropic güncellemeleri (2026-11-19): günde bir kez herkese açık kaynaklar okunur, yeni öğe varsa
// model kısa açıklama + "bizde neyi daha iyi yaparız" önerisi yazar; yoksa hiçbir şey eklenmez.
// Ayrı zamanlayıcı yok: Claude Code sürüm izleyicisinin dakikalık turu (ClaudeGuncelleyici.tick)
// `tick()`'i çağırır; aralığı burası tutar (başarılı tur 24 sa, hata 1 sa). Bildirim/mesaj gönderilmez.
// Kaynaklar (yalnız herkese açık, robots.txt izinli, turda en çok 5 istek):
//   Claude Code CHANGELOG (GitHub raw) + sürüm tarihleri (npm kaydı, yalnız yeni sürüm varsa)
//   Claude Platform sürüm notları (docs .md), Claude uygulamaları sürüm notları (Help Center), Anthropic haberleri
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { storedRead, storedWrite, UPDATES_FILE_KEYS } from "@workspace/shared";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { query as sdkQuery, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  UPDATE_RECORD_LIMIT,
  ENGLISH_PAGE_NAMES,
  WORKSPACE_PAGES,
  MODEL_IDS,
  emptyUpdateFile,
  type UpdateFile,
  type UpdateRecord,
  type UpdateSource,
  type UpdateSuggestion,
} from "@workspace/shared";
import { sdkClaudeExecutable, terminalEnv } from "./team/terminals";
import { claudeBackend } from "./claude/backend";
import { cliText } from "./claude/cli-text";
import { address } from "@workspace/shared";
import type { UiLanguage } from "./ui-language";

export const CHECK_INTERVAL_MS = 24 * 60 * 60_000;
export const ERROR_INTERVAL_MS = 60 * 60_000;
/** İlk turda ve her turda bakılan geçmiş. */
export const HISTORY_DAY = 30;
const MODEL_TIMEOUT_MS = 5 * 60_000;
/** Tek model çağrısına giren en çok ham metin (karakter). */
const BATCH_LIMIT = 45_000;
const ITEM_TEXT_LIMIT = 6_000;
/** Claude Code sürüm notları uzun olabilir; madde kaybı olmasın. */
const VERSION_TEXT_LIMIT = 12_000;

export const SOURCE_ADDRESSES = {
  changelog: "https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md",
  changelogPage: "https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md",
  npm: "https://registry.npmjs.org/@anthropic-ai/claude-code",
  platform: "https://platform.claude.com/docs/en/release-notes/overview.md",
  platformPage: "https://platform.claude.com/docs/en/release-notes/overview",
  uygulamalar: "https://support.claude.com/en/articles/12138966-release-notes",
  haberler: "https://www.anthropic.com/news",
  site: "https://www.anthropic.com",
} as const;

/** Kaynaktan çıkan tek yenilik (ham, İngilizce). */
export interface RawItem {
  id: string;
  kaynak: UpdateSource;
  /** YYYY-MM-DD; bilinmiyorsa null (ör. npm'e ulaşılamadı). */
  tarih: string | null;
  baslik: string;
  metin: string;
  baglanti: string;
}

// ---------- yardımcılar ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE_RE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2}), (\d{4})\b/;

/** "Nov 9, 2026" / "November 17, 2026" → "2026-11-09". */
export function englishDate(s: string): string | null {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!.toLowerCase()) + 1;
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
}

const ASSETS: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  mdash: "—",
  ndash: "–",
  hellip: "…",
};

export function resolveAsset(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (full, k: string) => {
    if (k[0] === "#") {
      const n = k[1] === "x" || k[1] === "X" ? Number.parseInt(k.slice(2), 16) : Number(k.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : full;
    }
    return ASSETS[k.toLowerCase()] ?? full;
  });
}

/** HTML parçası → düz metin (blok sonları satır olur). */
export function htmlText(html: string): string {
  return resolveAsset(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<(br|\/p|\/li|\/h[1-6]|\/div)\b[^>]*>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

const trim = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const summary8 = (s: string) =>
  createHash("sha1").update(s.replace(/\s+/g, " ").trim().toLowerCase()).digest("hex").slice(0, 8);

/** "November 17, 2026" → "november-17-2026" (docs başlık çapası). */
const anchor = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// ---------- ayrıştırıcılar ----------

/** CHANGELOG.md → sürüm başına öğe (`## 2.1.327`). Tarih npm kaydından gelir. */
export function parseChangelog(md: string, dates: Record<string, string> = {}): RawItem[] {
  const out: RawItem[] = [];
  const parts = md.split(/^## +/m).slice(1);
  for (const p of parts) {
    const line = p.indexOf("\n");
    const version = (line < 0 ? p : p.slice(0, line)).trim();
    if (!/^\d+\.\d+\.\d+/.test(version)) continue;
    const text = (line < 0 ? "" : p.slice(line + 1)).trim();
    const iso = dates[version];
    out.push({
      id: `claude-code:${version}`,
      kaynak: "claude-code",
      tarih: iso ? iso.slice(0, 10) : null,
      baslik: `Claude Code ${version}`,
      metin: trim(text, VERSION_TEXT_LIMIT),
      baglanti: `${SOURCE_ADDRESSES.changelogPage}#${version.replace(/\./g, "")}`,
    });
  }
  return out;
}

/** npm kaydının `time` alanı → { "2.1.327": ISO }. */
export function npmDates(json: string): Record<string, string> {
  try {
    const t = (JSON.parse(json) as { time?: Record<string, string> }).time ?? {};
    return Object.fromEntries(Object.entries(t).filter(([k]) => /^\d+\.\d+\.\d+/.test(k)));
  } catch {
    return {};
  }
}

/** Platform sürüm notları (.md): `### November 17, 2026` altındaki her madde ayrı öğe. */
export function parsePlatform(md: string): RawItem[] {
  const out: RawItem[] = [];
  const parts = md.split(/^### +/m).slice(1);
  for (const p of parts) {
    const line = p.indexOf("\n");
    const title = (line < 0 ? p : p.slice(0, line)).trim();
    const date = englishDate(title);
    if (!date) continue;
    const body = (line < 0 ? "" : p.slice(line + 1)).split(/^#{1,2} /m)[0] ?? "";
    const items = body
      .split(/^\s*[*-] +/m)
      .map((m) => m.trim())
      .filter(Boolean);
    for (const m of items) {
      const clean = m.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
      out.push({
        id: `platform:${date}:${summary8(m)}`,
        kaynak: "platform",
        tarih: date,
        baslik: trim(clean.split(/(?<=[.!?])\s/)[0] ?? clean, 140),
        metin: trim(clean, ITEM_TEXT_LIMIT),
        baglanti: `${SOURCE_ADDRESSES.platformPage}#${anchor(title)}`,
      });
    }
  }
  return out;
}

/** Claude uygulamaları sürüm notları (Help Center HTML): `<h3 id=…>November 17, 2026` başına bir öğe. */
export function parseApp(html: string): RawItem[] {
  const out: RawItem[] = [];
  const re = /<h3\b[^>]*?id="([^"]+)"[^>]*>([\s\S]*?)<\/h3>/gi;
  const titles = [...html.matchAll(re)];
  for (let i = 0; i < titles.length; i++) {
    const b = titles[i]!;
    const date = englishDate(htmlText(b[2]!));
    if (!date) continue;
    const bas = b.index! + b[0].length;
    const next = titles[i + 1]?.index ?? html.length;
    let body = html.slice(bas, next);
    const month = body.search(/<h2\b/i);
    if (month >= 0) body = body.slice(0, month);
    const text = htmlText(body);
    if (!text) continue;
    out.push({
      id: `uygulamalar:${date}:${summary8(text)}`,
      kaynak: "uygulamalar",
      tarih: date,
      baslik: trim(text.split("\n")[0] ?? text, 140),
      metin: trim(text, ITEM_TEXT_LIMIT),
      baglanti: `${SOURCE_ADDRESSES.uygulamalar}#${b[1]}`,
    });
  }
  return out;
}

/** Haber kategorisi sayfaları (öğe değil). */
const NEWS_CATEGORIES = new Set([
  "announcements",
  "features",
  "partnerships",
  "policy",
  "product",
  "safeguards",
  "security",
  "research",
  "societal-impacts",
  "economic-research",
]);

/**
 * Haberler sayfası: her kart (`<article`, ayrıntı bölgesi) bir tarih ve başlıklı bir bağlantı taşır.
 * Parçadaki ilk tarih + ilk başlıklı bağlantı eşlenir; aynı adres bir kez alınır.
 */
export function parseNews(html: string): RawItem[] {
  const out = new Map<string, RawItem>();
  const parts = html.split(/<article\b|role="region"/i).slice(1);
  for (const p of parts) {
    const tm =
      /<time[^>]*>([^<]+)<\/time>|<div[^>]*>\s*([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})\s*<\/div>/.exec(
        p,
      );
    const date = tm ? englishDate(tm[1] ?? tm[2] ?? "") : null;
    if (!date) continue;
    const linkRe = /<a\b[^>]*?href="(\/[^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    for (const l of p.matchAll(linkRe)) {
      const path = l[1]!;
      const h = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(l[2]!);
      if (!h) continue;
      const part = path.split("/").filter(Boolean);
      if (part[0] === "news" && (part.length < 2 || NEWS_CATEGORIES.has(part[1]!))) continue;
      const title = htmlText(h[1]!);
      if (!title || out.has(path)) break;
      const summaryP = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(l[2]!.slice(h.index + h[0].length));
      out.set(path, {
        id: `haberler:${path}`,
        kaynak: "haberler",
        tarih: date,
        baslik: trim(title, 160),
        metin: trim(
          [title, summaryP ? htmlText(summaryP[1]!) : ""].filter(Boolean).join("\n"),
          1200,
        ),
        baglanti: `${SOURCE_ADDRESSES.site}${path}`,
      });
      break;
    }
  }
  return [...out.values()];
}

// ---------- dosya ----------

export function readFile(path: string): UpdateFile {
  try {
    const d = storedRead<Partial<UpdateFile>>(
      JSON.parse(readFileSync(path, "utf8")),
      UPDATES_FILE_KEYS,
    );
    return {
      kayitlar: Array.isArray(d.kayitlar) ? d.kayitlar : [],
      durum: { ...d.durum, gorulen: d.durum?.gorulen ?? [] },
    };
  } catch {
    return emptyUpdateFile();
  }
}

/** Yarım dosya okunmasın: geçici dosya + yeniden adlandırma. */
export function writeFile(path: string, d: UpdateFile): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeFileSync(temporary, JSON.stringify(storedWrite(d, UPDATES_FILE_KEYS), null, 2));
  renameSync(temporary, path);
}

// ---------- model ----------

export type UpdateQuery = (prompt: string) => Promise<string | null>;

const SOURCE_GUIDELINE: Record<UpdateSource, string> = {
  "claude-code":
    "These are Claude Code releases. Do not write a card per release: group the changes that concern us into 1–4 cards by topic (one card may cover several releases). Small bug fixes, enterprise/cloud-only settings and platforms that do not concern us (macOS/Linux-specific, Bedrock/Vertex) are skipped.",
  platform:
    "These are Claude API / SDK / Console release notes. Merge items on the same topic into one card; skip only items specific to enterprise billing or to clouds we do not use.",
  uygulamalar:
    "These are release notes of the Claude apps (claude.ai, Desktop, mobile). Merge those on the same topic.",
  haberler:
    "These are Anthropic news page headlines. Only product news (a new model, feature, price/limit change) becomes a card; corporate news such as an IPO, partnerships, offices, policy or research posts is skipped.",
};

export function recordPrompt(
  source: UpdateSource,
  items: RawItem[],
  context: string,
  previousTitles: string[],
  /** Kartların yazılacağı dil (arayüz dili). */
  language: UiLanguage = "en",
): string {
  const list = items
    .map((o) => `<oge id="${o.id}" tarih="${o.tarih ?? "?"}">\n${o.metin}\n</oge>`)
    .join("\n");
  return [
    "Task: turn the changes Anthropic has just published into records (cards) for " +
      address() +
      ", written in " +
      (language === "tr" ? "Turkish" : "English") +
      " (the interface language), and for each card suggest what we could do better in Mensyn.",
    "",
    "<workspace_baglami>",
    context,
    "</workspace_baglami>",
    "",
    previousTitles.length
      ? `Latest cards already recorded (do not write the same news again, e.g. the same model or feature, even if it comes from another source; skip it):\n${previousTitles.map((b) => `- ${b}`).join("\n")}\n`
      : "",
    'The real page and tab names of the Mensyn interface, as listed in the shared interface dictionary (use only these names in the "nerede" field of the suggestion; do not invent or translate page names):',
    pageList(),
    "",
    SOURCE_GUIDELINE[source],
    "",
    "<yeni_ogeler>",
    list,
    "</yeni_ogeler>",
    "",
    "Rules:",
    "- Use only what the items say; do not make up information, numbers or features. Do not write what you are not sure of.",
    `- "baslik": in ${language === "tr" ? "Turkish" : "English"}, at most 70 characters, the news itself (e.g. "Session billing group can now be named"). The version number does not go in the title.`,
    `- "ozet": 1–3 short sentences, plain ${language === "tr" ? "Turkish" : "English"}, no jargon (explain in one sentence if needed). Command, setting and model names go in \`backticks\`, as they are.`,
    '- "oneri": a concrete suggestion for Mensyn: "ozellik" (which feature/command/setting; short, at most 15 words), "nerede" (which section of Mensyn, or which rule/flow in the team setup), "kazanc" (what it gains, one sentence). If it is something already done in the Mensyn context, useless to us, or needs an API key/extra cost, use "oneri": null.',
    "- The suggestion is read-only; do not change anything yourself, " +
      address() +
      " asks for it in the chat.",
    '- "konu": a short English key of the news (model id or feature name, lowercase with hyphens: e.g. "claude-fable-5-2", "release-channel-desktop"). The same news gets the same key whichever source it comes from.',
    '- Each card lists in its "ogeler" field the ids of the items it is based on. Put items for which no card is written into "atlananlar".',
    "- Keep the number of cards low: skip something trivial rather than making it a card.",
    "",
    'Write only this JSON (no other text): {"kartlar":[{"ogeler":["…"],"konu":"…","baslik":"…","ozet":"…","oneri":{"ozellik":"…","nerede":"…","kazanc":"…"}}],"atlananlar":["…"]}',
  ].join("\n");
}

function pageList(): string {
  return WORKSPACE_PAGES.map(
    (s) => `- ${s.ad}: ${s.ne}${s.sekmeler ? ` (sekmeler: ${s.sekmeler.join(", ")})` : ""}`,
  ).join("\n");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ENGLISH_NAME_RE = new RegExp(
  `\\b(${Object.keys(ENGLISH_PAGE_NAMES)
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join("|")})\\b(?=\\s*(?:>|sekme|sayfa|bölüm|ekran|panel|kart|"))`,
  "gi",
);

/**
 * Öneri metninde kalan İngilizce arayüz adını Türkçesiyle değiştirir ("Meeting sekmesi" → "Gündem
 * sekmesi"). Yalnız sekme/sayfa/bölüm sözcüğünden ya da ">" işaretinden önce: ürün adları ("Claude
 * Meetings") olduğu gibi kalır.
 */
export function fixPageNames(s: string): string {
  return s.replace(ENGLISH_NAME_RE, (name) => ENGLISH_PAGE_NAMES[name.toLowerCase()] ?? name);
}

const cleanText = (v: unknown, n: number): string | null =>
  typeof v === "string" && v.trim() ? trim(v.trim().replace(/\s+/g, " "), n) : null;

/** Model cevabı → kayıtlar (doğrulanmış). Geçersiz JSON: null (parti yeniden denenir). */
export function resolveAnswer(
  answer: string,
  source: UpdateSource,
  items: RawItem[],
  now: Date,
  /** "tr": öneri metnindeki İngilizce sayfa adları Türkçeleştirilir (Türkçe arayüz sözlüğü). */
  language: UiLanguage = "tr",
): UpdateRecord[] | null {
  const bas = answer.indexOf("{");
  const son = answer.lastIndexOf("}");
  if (bas < 0 || son <= bas) return null;
  let data: { kartlar?: unknown };
  try {
    data = JSON.parse(answer.slice(bas, son + 1)) as { kartlar?: unknown };
  } catch {
    return null;
  }
  if (!Array.isArray(data.kartlar)) return null;
  const map = new Map(items.map((o) => [o.id, o]));
  const today = now.toISOString().slice(0, 10);
  const out: UpdateRecord[] = [];
  for (const k of data.kartlar as Record<string, unknown>[]) {
    if (!k || typeof k !== "object") continue;
    const basis = (Array.isArray(k.ogeler) ? k.ogeler : [])
      .map((id) => map.get(String(id)))
      .filter((o): o is RawItem => !!o);
    const title = cleanText(k.baslik, 90);
    const summary = cleanText(k.ozet, 600);
    if (!basis.length || !title || !summary) continue;
    const o = k.oneri as Record<string, unknown> | null | undefined;
    const suggestion: UpdateSuggestion | null =
      o && typeof o === "object"
        ? (() => {
            const plain = (v: unknown, n: number) => {
              const t = cleanText(v, n);
              return t && (language === "tr" ? fixPageNames(t) : t);
            };
            const feature = plain(o.ozellik, 320);
            const where = plain(o.nerede, 320);
            const gain = plain(o.kazanc, 360);
            return feature && where && gain
              ? { ozellik: feature, nerede: where, kazanc: gain }
              : null;
          })()
        : null;
    // Tarih ve bağlantı modelden değil, kaynaktan: en yeni dayanak öğe.
    const newest = [...basis].sort((a, b) =>
      (b.tarih ?? today).localeCompare(a.tarih ?? today),
    )[0]!;
    const idler = basis.map((d) => d.id);
    const topic = typeof k.konu === "string" ? topicKey(k.konu) : "";
    out.push({
      id: `${source}-${summary8(idler.join("|") + title)}`,
      tarih: newest.tarih ?? today,
      kaynak: source,
      baslik: title,
      ozet: summary,
      oneri: suggestion,
      baglanti: newest.baglanti,
      ogeler: idler,
      eklendi: now.toISOString(),
      ...(topic ? { konu: topic } : {}),
    });
  }
  return out;
}

// ---------- tekilleştirme ----------

/** Kaynaklar arası aynı yenilik için en çok gün farkı. */
const UNIQUE_DAY = 3;
const SOURCE_PRIORITY: UpdateSource[] = ["haberler", "platform", "uygulamalar", "claude-code"];
const INERT = new Set(
  "için ile artık yeni daha olarak bir bu şu çok yalnız ve veya ama gibi kadar olan oldu çıktı geldi eklendi".split(
    " ",
  ),
);

export const topicKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

/** Metindeki model adları: "Claude Fable 5.2" / `claude-fable-5-2` → "fable-5.2". */
export function modelKeys(text: string): Set<string> {
  const out = new Set<string>();
  const s = text.toLowerCase();
  for (const m of s.matchAll(/\b(opus|sonnet|haiku|fable|mythos)[\s-]+(\d+)(?:[.-](\d+))?\b/g))
    out.add(`${m[1]}-${m[2]}${m[3] ? `.${m[3]}` : ""}`);
  return out;
}

const roots = (s: string) =>
  new Set(
    s
      .toLocaleLowerCase("tr")
      .replace(/`[^`]*`/g, " ")
      .split(/[^a-zçğıöşü0-9]+/)
      .filter((w) => w.length >= 4 && !INERT.has(w))
      .map((w) => w.slice(0, 5)),
  );

/** Başlık benzerliği (Jaccard, kelime kökleri). */
export function titleSimilarity(a: string, b: string): number {
  const x = roots(a);
  const y = roots(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / (x.size + y.size - common);
}

const dayDifference = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** İki kart aynı yeniliği mi anlatıyor: farklı kaynak, yakın tarih ve aynı konu/model/başlık. */
export function sameNovelty(a: UpdateRecord, b: UpdateRecord): boolean {
  if (a.kaynak === b.kaynak || dayDifference(a.tarih, b.tarih) > UNIQUE_DAY) return false;
  if (a.konu && a.konu === b.konu) return true;
  const ma = modelKeys(`${a.baslik} ${a.ozet} ${a.konu ?? ""}`);
  const mb = modelKeys(`${b.baslik} ${b.ozet} ${b.konu ?? ""}`);
  for (const m of ma) if (mb.has(m)) return true;
  return titleSimilarity(a.baslik, b.baslik) >= 0.5;
}

/** Kalan kart: önerisi olan, sonra resmî kaynağa yakın olan. */
function prioritized(a: UpdateRecord, b: UpdateRecord): boolean {
  if (!!a.oneri !== !!b.oneri) return !!a.oneri;
  return SOURCE_PRIORITY.indexOf(a.kaynak) <= SOURCE_PRIORITY.indexOf(b.kaynak);
}

function merge(remaining: UpdateRecord, outgoing: UpdateRecord): UpdateRecord {
  const ek = [
    ...(remaining.ekKaynaklar ?? []),
    { kaynak: outgoing.kaynak, baglanti: outgoing.baglanti },
    ...(outgoing.ekKaynaklar ?? []),
  ].filter(
    (e, i, l) =>
      e.baglanti !== remaining.baglanti && l.findIndex((x) => x.baglanti === e.baglanti) === i,
  );
  return {
    ...remaining,
    oneri: remaining.oneri ?? outgoing.oneri,
    ogeler: [...new Set([...remaining.ogeler, ...outgoing.ogeler])],
    ekKaynaklar: ek,
  };
}

/**
 * Yeni kartları mevcutlarla ve birbirleriyle tekilleştirir: aynı yenilik tek kart olur (öğeler ve
 * bağlantılar birleşir). Mevcut kart yerinde kalır, yalnız zenginleşir.
 */
export function dedupe(current: UpdateRecord[], fresh: UpdateRecord[]): UpdateRecord[] {
  const list = [...current];
  const oldNumber = current.length;
  for (const k of fresh) {
    const i = list.findIndex((x) => sameNovelty(x, k));
    if (i < 0) {
      list.push(k);
      continue;
    }
    const x = list[i]!;
    // Mevcut (eski turdan) kart kimliğini korur; aynı turdakiler arasında öncelikli olan kalır.
    list[i] = i < oldNumber || prioritized(x, k) ? merge(x, k) : merge(k, x);
  }
  return list;
}

const UPDATE_SYSTEM =
  "You are an assistant that summarizes Anthropic news briefly and accurately, in the language requested in the task. You produce only the requested JSON; you do not make up information.";

/** Tek model çağrısı (araç yok, oturum diske yazılmaz, abonelik kimliği). */
export function modelQuery(
  log: { warn: (o: object, m: string) => void },
  query: typeof sdkQuery = sdkQuery,
): UpdateQuery {
  return async (prompt) => {
    const ctrl = new AbortController();
    const time = setTimeout(() => ctrl.abort(), MODEL_TIMEOUT_MS);
    let text = "";
    try {
      if (query === sdkQuery && claudeBackend("oneshot") === "cli") {
        const answer = await cliText({
          model: MODEL_IDS.opus,
          systemPrompt: UPDATE_SYSTEM,
          prompt,
          env: terminalEnv(),
          name: "anthropic-guncellemeler",
          abortSignal: ctrl.signal,
        });
        return answer || null;
      }
      const q = query({
        prompt: prompt,
        options: {
          model: MODEL_IDS.opus,
          systemPrompt: UPDATE_SYSTEM,
          thinking: { type: "disabled" },
          tools: [],
          settingSources: [],
          persistSession: false,
          abortController: ctrl,
          pathToClaudeCodeExecutable: sdkClaudeExecutable(),
          env: terminalEnv(),
          extraArgs: { "strict-mcp-config": null, name: "anthropic-guncellemeler" },
        },
      });
      for await (const m of q as AsyncIterable<SDKMessage>) {
        if (m.type !== "assistant" || m.parent_tool_use_id) continue;
        for (const b of (m.message as { content?: { type?: string; text?: string }[] }).content ??
          [])
          if (b.type === "text") text += b.text ?? "";
      }
      return text.trim() || null;
    } catch (err) {
      log.warn({ hata: (err as Error).message }, "update model did not respond");
      return null;
    } finally {
      clearTimeout(time);
    }
  };
}

// ---------- bağlam ----------

function filePart(path: string, n: number): string {
  try {
    return existsSync(path) ? trim(readFileSync(path, "utf8").trim(), n) : "";
  } catch {
    return "";
  }
}

/** Profilin istenen `## ` bölümleri. */
export function profileSections(text: string, names: string[]): string {
  return text
    .split(/^(?=## )/m)
    .filter((b) => names.some((a) => b.startsWith(`## ${a}`)))
    .join("\n")
    .trim();
}

/** Modelin Workspace'i bilmesi için: ekip kuralları, profil, sistemin teknik notları, son değişiklikler. */
export function setupContext(p: {
  teamRules: string;
  profil: string;
  teknik: string;
  lastChanges?: string[];
  claudeVersion?: string | undefined;
}): string {
  const profile = filePart(p.profil, 20_000);
  return [
    "Mensyn: " +
      address() +
      "'s personal AI team. Electron + Next.js interface on a Windows 11 desktop, Node coordinator, SQLite. The team is Claude Code terminals open side by side (1 coordinator + 6 peer workers); it runs on the user's Claude subscription through the installed Claude Code, no API key is used.",
    p.claudeVersion ? `Claude Code version in the team: ${p.claudeVersion}.` : "",
    "## Team rules (summary)",
    filePart(p.teamRules, 9_000),
    "## " + address() + "'s profile (relevant sections)",
    trim(
      profileSections(profile, ["Nasıl karar verir", "Ekip düzeni", "Teknik", "Onay sınırları"]),
      5_000,
    ),
    "## Technical notes of the system",
    filePart(p.teknik, 4_000),
    p.lastChanges?.length
      ? `## Added to the system in the last 30 days\n${p.lastChanges
          .slice(0, 50)
          .map((s) => `- ${s}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// ---------- tur ----------

export interface TrackingDependency {
  dosya: string;
  /** GET; hata fırlatır. */
  fetch: (url: string) => Promise<string>;
  sorgu: UpdateQuery;
  context: () => Promise<string> | string;
  /** Kartların yazılacağı arayüz dili (verilmezse İngilizce). */
  dil?: () => UiLanguage;
  log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };
  now?: () => number;
}

export type RoundResult = { added: number; yeni: number } | null;

export class UpdateTracking {
  private busy = false;

  constructor(private readonly d: TrackingDependency) {}

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  isTime(d: UpdateFile = readFile(this.d.dosya)): boolean {
    const { sonKontrol: lastCheck, sonBasarili: lastSuccessful } = d.durum;
    if (!lastCheck) return true;
    const elapsed = this.now - Date.parse(lastCheck);
    return elapsed >= (lastSuccessful === lastCheck ? CHECK_INTERVAL_MS : ERROR_INTERVAL_MS);
  }

  /** Sürüm izleyicisinin dakikalık turundan çağrılır; zamanı gelmediyse hemen döner. */
  async tick(): Promise<RoundResult> {
    if (this.busy || !this.isTime()) return null;
    this.busy = true;
    try {
      return await this.tur();
    } finally {
      this.busy = false;
    }
  }

  private async fetchSafe(url: string, errors: Record<string, string>, k: string) {
    try {
      return await this.d.fetch(url);
    } catch (err) {
      errors[k] = (err as Error).message.slice(0, 160);
      return null;
    }
  }

  /** Kaynakları oku; ayrıştırılamayan (boş) kaynak hata sayılır. */
  async collect(
    seen: Set<string>,
  ): Promise<{ ogeler: RawItem[]; hatalar: Record<string, string> }> {
    const errors: Record<string, string> = {};
    const [cl, pl, uy, hb] = await Promise.all([
      this.fetchSafe(SOURCE_ADDRESSES.changelog, errors, "claude-code"),
      this.fetchSafe(SOURCE_ADDRESSES.platform, errors, "platform"),
      this.fetchSafe(SOURCE_ADDRESSES.uygulamalar, errors, "uygulamalar"),
      this.fetchSafe(SOURCE_ADDRESSES.haberler, errors, "haberler"),
    ]);
    const items: RawItem[] = [];
    if (cl !== null) {
      let versions = parseChangelog(cl);
      // Sürüm tarihi yalnız yeni sürüm varsa npm'den (tek istek).
      if (versions.some((s) => !seen.has(s.id))) {
        const npm = await this.fetchSafe(SOURCE_ADDRESSES.npm, {}, "npm");
        if (npm) versions = parseChangelog(cl, npmDates(npm));
      }
      if (versions.length) items.push(...versions);
      else errors["claude-code"] = "could not be parsed";
    }
    for (const [k, text, f] of [
      ["platform", pl, parsePlatform],
      ["uygulamalar", uy, parseApp],
      ["haberler", hb, parseNews],
    ] as const) {
      if (text === null) continue;
      const o = f(text);
      if (o.length) items.push(...o);
      else errors[k] = "could not be parsed";
    }
    return { ogeler: items, hatalar: errors };
  }

  private async tur(): Promise<RoundResult> {
    const now = new Date(this.now);
    const time = now.toISOString();
    const file = readFile(this.d.dosya);
    const first = !file.durum.sonBasarili;
    const seen = new Set(file.durum.gorulen);
    file.durum.sonKontrol = time;

    const { ogeler: items, hatalar: errors } = await this.collect(seen);
    const threshold = new Date(this.now - HISTORY_DAY * 86_400_000).toISOString().slice(0, 10);
    const today = time.slice(0, 10);
    const fresh = items
      .filter((o) => !seen.has(o.id))
      // Tarihi bilinmeyen sürüm: ilk turda eski olabilir (atlanır), sonraki turlarda bugünün yeniliğidir.
      .map((o) => (o.tarih || first ? o : { ...o, tarih: today }))
      .filter((o) => o.tarih && o.tarih >= threshold);
    // Pencere dışı ve tarihsiz öğeler de görüldü sayılır (bir daha bakılmaz).
    const outside = items.filter((o) => !seen.has(o.id) && !fresh.includes(o));
    for (const o of outside) seen.add(o.id);

    let added = 0;
    let modelError = false;
    if (fresh.length) {
      const context = await this.d.context();
      for (const batch of batches(fresh)) {
        const previous = file.kayitlar.slice(0, 40).map((k) => k.baslik);
        const language = this.d.dil?.() ?? "en";
        const answer = await this.d.sorgu(
          recordPrompt(batch[0]!.kaynak, batch, context, previous, language),
        );
        const records = answer
          ? resolveAnswer(answer, batch[0]!.kaynak, batch, now, language)
          : null;
        if (!records) {
          modelError = true;
          errors[batch[0]!.kaynak] = "model reply could not be read";
          continue;
        }
        for (const o of batch) seen.add(o.id);
        file.kayitlar = dedupe(file.kayitlar, records);
        added += records.length;
      }
      file.kayitlar.sort(
        (a, b) => b.tarih.localeCompare(a.tarih) || b.eklendi.localeCompare(a.eklendi),
      );
      file.kayitlar = file.kayitlar.slice(0, UPDATE_RECORD_LIMIT);
    }

    file.durum.gorulen = [...seen].slice(-3000);
    if (Object.keys(errors).length) file.durum.hatalar = errors;
    else delete file.durum.hatalar;
    // Kaynak hatası günü bozmaz (yarın yeniden bakılır); model hatası bir saat sonra yeniden denenir.
    if (!modelError && Object.keys(errors).length < 4) file.durum.sonBasarili = time;
    writeFile(this.d.dosya, file);
    this.d.log.info(
      { yeni: fresh.length, eklenen: added, hatalar: Object.keys(errors) },
      "anthropic updates checked",
    );
    return { added: added, yeni: fresh.length };
  }
}

/** Yeni öğeler → kaynak başına, metin sınırını aşmayan partiler (eskiden yeniye). */
export function batches(items: RawItem[]): RawItem[][] {
  const out: RawItem[][] = [];
  const sources: UpdateSource[] = ["claude-code", "platform", "uygulamalar", "haberler"];
  for (const k of sources) {
    const ks = items
      .filter((o) => o.kaynak === k)
      .sort((a, b) => (a.tarih ?? "").localeCompare(b.tarih ?? ""));
    let batch: RawItem[] = [];
    let height = 0;
    for (const o of ks) {
      if (batch.length && height + o.metin.length > BATCH_LIMIT) {
        out.push(batch);
        batch = [];
        height = 0;
      }
      batch.push(o);
      height += o.metin.length;
    }
    if (batch.length) out.push(batch);
  }
  return out;
}

/** Gerçek GET: genel istemci adı, kişisel bilgi yok, 30 sn zaman aşımı. */
export async function fetchReal(url: string): Promise<string> {
  const r = await fetch(url, {
    headers: { "user-agent": "workspace-updates/1.0 (+daily, public pages only)" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.text();
}
