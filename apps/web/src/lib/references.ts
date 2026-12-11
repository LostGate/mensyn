// Referanslar: kullanıcının beğendiği işler `veri\referanslar\<alan>\<konu>\` altında (görsel/kare,
// TARIF.md, NEDEN.md) ve `INDEX.md`'de birer satır. Sayfa her istekte diski tarar: yeni referans
// eklenince kendiliğinden görünür. Yalnız okuma; dosyalar bu kökün dışına hiçbir yoldan çıkmaz.
import { FOLDERS, dataPlaceResolve, keyedResolve, placeResolve } from "@workspace/shared/yerlesim";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { referenceLibText } from "./strings-lib";

export type MediaType = "gorsel" | "video" | "ses";

const MEDIA: Record<string, MediaType> = {
  ".png": "gorsel",
  ".jpg": "gorsel",
  ".jpeg": "gorsel",
  ".webp": "gorsel",
  ".gif": "gorsel",
  ".mp4": "video",
  ".webm": "video",
  ".mp3": "ses",
  ".wav": "ses",
};

export const MEDIA_CONTENT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

/** Bir referansta en çok bu kadar medya listelenir (büyük kare klasörleri sayfayı şişirmesin). */
const MAX_MEDIA = 48;
/** Alt klasörlerde en çok bu derinliğe inilir (ör. `kareler/`, `ekran/`). */
const MAX_DEPTH = 2;

export interface Media {
  /** Konu klasörüne göre yol, `/` ayraçlı. */
  yol: string;
  tur: MediaType;
}

export interface Reference {
  alan: string;
  konu: string;
  baslik: string;
  /** INDEX.md'deki tek cümle. */
  ozet: string | null;
  /** YYYY-AA-GG (INDEX'ten; yoksa NEDEN.md'nin değişme tarihi). */
  tarih: string;
  /** NEDEN.md'den kullanıcının sözü (tırnak içi, en az üç kelime). */
  soz: string | null;
  /** NEDEN.md'nin ilk açıklama satırı (söz ve INDEX satırı yoksa gösterilir). */
  aciklama: string | null;
  kaynak: string | null;
  kapak: Media | null;
  medya: Media[];
}

export interface ReferenceDetail extends Reference {
  neden: string | null;
  tarif: string | null;
}

/** Yeni alan klasörü adı → eski ad (ui → arayuz): INDEX.md ve etiket sözlüğü eski adlarla yazılmış olabilir. */
const OLD_FIELD = new Map(
  Object.entries(FOLDERS)
    .filter(([k]) => k.startsWith("veri/referanslar/") && k.split("/").length === 3)
    .map(([k, t]) => [t.yeni, k.split("/")[2]!] as const),
);

export function fieldName(field: string): string {
  return (
    referenceLibText.alan[field] ??
    referenceLibText.alan[OLD_FIELD.get(field) ?? ""] ??
    field.charAt(0).toLocaleUpperCase("tr-TR") + field.slice(1)
  );
}

/** Referans kökü: `<veri>\referanslar` (DB klasörünün yanı; yoksa WORKSPACE_ROOT\veri). */
export function referenceRoot(): string | null {
  const data = process.env.DB_PATH
    ? join(process.env.DB_PATH, "..")
    : process.env.WORKSPACE_ROOT
      ? placeResolve(process.env.WORKSPACE_ROOT, "veri")
      : null;
  return data ? dataPlaceResolve(resolve(data), "referanslar") : null;
}

const VALID_NAME = /^[^\/:*?"<>|]+$/;

function validPart(p: string): boolean {
  return p !== "" && p !== "." && p !== ".." && !p.startsWith(".") && VALID_NAME.test(p);
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function folder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** INDEX.md satırları: `- alan · konu · ne · #etiketler · tarih` (baştaki "- ", etiket ve tarih olmayabilir). */
export function readIndex(text: string): Map<string, { ozet: string; tarih: string | null }> {
  const result = new Map<string, { ozet: string; tarih: string | null }>();
  for (const line of text.split(/\r?\n/)) {
    const parts = line
      .replace(/^\s*[-*]\s+/, "")
      .split(" · ")
      .map((s) => s.trim());
    if (parts.length < 3) continue;
    const [field, topic, ...all] = parts;
    // Etiket parçası (`#proje #ışık`) yalnız arama içindir; özet metnine girmez.
    const remaining = all.filter((p) => !/^(#\S+\s*)+$/.test(p));
    const last = remaining.at(-1) ?? "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(last) ? last : null;
    const summary = (date ? remaining.slice(0, -1) : remaining).join(" · ");
    if (field && topic && summary) result.set(`${field}/${topic}`, { ozet: summary, tarih: date });
  }
  return result;
}

/** NEDEN.md'den kullanıcının sözü: en az üç kelimelik ilk tırnak içi metin; yoksa null. */
export function extractWord(reason: string): string | null {
  for (const m of reason.matchAll(/[“"]([^”"\n]{8,400})[”"]/g)) {
    const word = m[1]!.trim();
    if (word.split(/\s+/).length >= 3) return word;
  }
  return null;
}

/** NEDEN.md'nin ilk düz açıklama satırı (söz yoksa kartta yedek metin). */
export function extractDescription(reason: string): string | null {
  for (const raw of reason.split(/\r?\n/)) {
    const s = raw.trim();
    if (!s || s.startsWith("#") || s.startsWith("|") || s.startsWith("```")) continue;
    const clean = s
      .replace(/^[-*]\s+/, "")
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .trim();
    if (clean.length < 8) continue;
    return clean.length > 220 ? `${clean.slice(0, 217).trimEnd()}…` : clean;
  }
  return null;
}

function extractTitle(recipe: string | null, topic: string): string {
  const first = recipe?.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (first) {
    const s = first
      .replace(/^Tarif\s*[:—–-]\s*/i, "")
      .replace(/\s*[—–-]\s*tarif$/i, "")
      // "(onay #72, 2026-10-19)" gibi iç kayıt notu başlıkta gürültü
      .replace(/\s*\((?:[^()]*onay\s*#\d+|\d{4}-\d{2}-\d{2})[^()]*\)\s*$/i, "")
      .trim();
    if (s && !/^tarif$/i.test(s)) return s;
  }
  const d = topic.replace(/[-_]+/g, " ").trim();
  return d.charAt(0).toLocaleUpperCase("tr-TR") + d.slice(1);
}

function extractSource(...texts: (string | null)[]): string | null {
  for (const m of texts) {
    const url = m?.match(/https?:\/\/[^\s)<>"'`]+/)?.[0];
    if (url) return url.replace(/[.,;]+$/, "");
  }
  return null;
}

const sort = (a: string, b: string) =>
  a.localeCompare(b, "tr", { numeric: true, sensitivity: "base" });

/** Konu klasöründeki medya: önce kök dosyalar, sonra alt klasörler (sıralı, sınırlı). */
function scanMedia(dir: string): Media[] {
  const found: Media[] = [];
  const browse = (path: string, prefix: string, depth: number) => {
    let inputs;
    try {
      inputs = readdirSync(path, { withFileTypes: true });
    } catch {
      return;
    }
    const files = inputs
      .filter((g) => g.isFile())
      .map((g) => g.name)
      .sort(sort);
    for (const name of files) {
      if (found.length >= MAX_MEDIA) return;
      const type = MEDIA[extname(name).toLowerCase()];
      if (type) found.push({ yol: prefix + name, tur: type });
    }
    if (depth >= MAX_DEPTH) return;
    const subs = inputs
      .filter((g) => g.isDirectory() && validPart(g.name) && g.name !== "node_modules")
      .map((g) => g.name)
      .sort(sort);
    for (const name of subs) browse(join(path, name), `${prefix}${name}/`, depth + 1);
  };
  browse(dir, "", 0);
  return found;
}

/** Kapak: adında "onizleme" geçen görsel, yoksa ilk görsel, yoksa ilk video. */
function selectCover(media: Media[]): Media | null {
  const images = media.filter((m) => m.tur === "gorsel");
  return (
    images.find((m) => /onizleme|kapak/i.test(m.yol)) ??
    images[0] ??
    media.find((m) => m.tur === "video") ??
    null
  );
}

function selectDate(index: string | null | undefined, ...files: string[]): string {
  if (index) return index;
  for (const d of files) {
    try {
      return statSync(d).mtime.toISOString().slice(0, 10);
    } catch {
      /* sonraki */
    }
  }
  return "";
}

function readReference(
  root: string,
  field: string,
  topic: string,
  index: Map<string, { ozet: string; tarih: string | null }>,
): ReferenceDetail | null {
  const dir = join(root, field, topic);
  const reasonPath = join(dir, "NEDEN.md");
  const recipePath = join(dir, "TARIF.md");
  const reason = readText(reasonPath);
  const recipe = readText(recipePath);
  // NEDEN ya da TARIF olmayan klasör referans değildir (ör. ilham koleksiyonları).
  if (reason === null && recipe === null) return null;
  const media = scanMedia(dir);
  // INDEX.md satırları eski alan adıyla durabilir (arayuz); klasör taşınınca yeni ada (ui) düşer.
  const line =
    index.get(`${field}/${topic}`) ?? index.get(`${OLD_FIELD.get(field) ?? field}/${topic}`);
  return {
    alan: field,
    konu: topic,
    baslik: extractTitle(recipe, topic),
    ozet: line?.ozet ?? null,
    tarih: selectDate(line?.tarih, reasonPath, recipePath),
    soz: reason ? extractWord(reason) : null,
    aciklama: reason ? extractDescription(reason) : null,
    kaynak: extractSource(reason, recipe),
    kapak: selectCover(media),
    medya: media,
    neden: reason,
    tarif: recipe,
  };
}

/** Liste için metinsiz kopya (NEDEN/TARIF sayfaya taşınmaz). */
function summarize(r: ReferenceDetail): Reference {
  const copy: Reference & Partial<Pick<ReferenceDetail, "neden" | "tarif">> = { ...r };
  delete copy.neden;
  delete copy.tarif;
  return copy;
}

/** Tüm referanslar, en yeni önce. Kök yoksa boş liste. */
export function listReferences(root: string | null = referenceRoot()): Reference[] {
  if (!root || !folder(root)) return [];
  const index = readIndex(readText(join(root, "INDEX.md")) ?? "");
  const result: Reference[] = [];
  for (const field of readdirSync(root).filter(validPart).sort(sort)) {
    if (!folder(join(root, field))) continue;
    for (const topic of readdirSync(join(root, field)).filter(validPart).sort(sort)) {
      if (!folder(join(root, field, topic))) continue;
      const r = readReference(root, field, topic, index);
      if (!r) continue;
      result.push(summarize(r));
    }
  }
  return result.sort((a, b) => b.tarih.localeCompare(a.tarih) || sort(a.baslik, b.baslik));
}

/** Tek referansın ayrıntısı (NEDEN ve TARIF metniyle); geçersiz ya da olmayan adda null. */
export function referenceDetail(
  field: string,
  topic: string,
  root: string | null = referenceRoot(),
): ReferenceDetail | null {
  if (!root || !validPart(field) || !validPart(topic)) return null;
  const dir = resolve(keyedResolve(root, "veri/referanslar", field, topic));
  if (!dir.startsWith(resolve(root) + sep) || !folder(dir) || !inside(root, dir)) return null;
  return readReference(root, basename(dirname(dir)), topic, index(root));
}

function index(root: string) {
  return readIndex(readText(join(root, "INDEX.md")) ?? "");
}

/** Bağlantılar dahil gerçek yol kökün içinde mi. */
function inside(root: string, path: string): boolean {
  try {
    return realpathSync(path).startsWith(realpathSync(root) + sep);
  } catch {
    return false;
  }
}

/**
 * Sunulacak referans medyasının mutlak yolu. Yalnız referans kökünün içindeki görsel/video/ses
 * dosyası; `..`, mutlak yol, sürücü harfi, gizli parça, kök dışına bağlantı ve diğer türler: null.
 */
export function referenceFile(
  parts: string[],
  root: string | null = referenceRoot(),
): string | null {
  if (!root || parts.length < 3 || parts.length > 2 + MAX_DEPTH + 1) return null;
  if (!parts.every(validPart)) return null;
  if (!MEDIA[extname(parts.at(-1)!).toLowerCase()]) return null;
  const path = resolve(root, ...parts);
  if (!path.startsWith(resolve(root) + sep)) return null;
  if (!existsSync(path) || !statSync(path).isFile()) return null;
  return inside(root, path) ? path : null;
}

/** Medyanın API adresi. */
export function mediaAddress(field: string, topic: string, path: string): string {
  return `/api/references/file/${[field, topic, ...path.split("/")].map(encodeURIComponent).join("/")}`;
}

/** "2026-10-19" → "19 Eki 2026". */
export function dateLabel(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  return new Date(`${date}T12:00:00`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
