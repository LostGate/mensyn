// Referans arama (2026-10-22): `veri\referanslar\INDEX.md` satırlarından iş tarifine en uygun 1–3
// referans. Görsel ya da NEDEN/TARIF okumaz; yalnız INDEX'teki alan, konu, kısa açıklama ve
// etiketlerle puanlar (ucuz, her işte çalıştırılabilir).
// Satır biçimi: `- alan · konu · neyi alınır · #proje #ne-için · tarih` (etiket ve tarih isteğe bağlı).
import { keyedResolve } from "@workspace/shared/yerlesim";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export interface IndexLine {
  alan: string;
  konu: string;
  /** Neyi örnek alırız: tek satır. */
  ne: string;
  etiketler: string[];
  tarih: string | null;
  /** İlham galerisi gibi bölüm adı (puanlamada küçük ağırlık). */
  bolum: string;
}

export interface ReferenceResult extends IndexLine {
  puan: number;
  yol: string;
}

/** Türkçe harfleri sadeleştirip küçült: "Işık" → "isik". */
export function sadele(s: string): string {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function words(s: string): string[] {
  return sadele(s)
    .split(/[^a-z0-9]+/)
    .filter((k) => k.length >= 2);
}

/**
 * `- ` ile başlayan her referans satırı okunur (dosya sonuna eklenen de). "Silinecek" bölümünün
 * `alan/konu` listesindekiler ve o bölümdeki satırlar atlanır; başlık/açıklama satırları da.
 */
export function parseIndex(text: string): IndexLine[] {
  const result: IndexLine[] = [];
  const deletable = new Set<string>();
  let section = "";
  for (const line of text.split(/\r?\n/)) {
    const title = line.match(/^##\s+(.+)$/);
    if (title) {
      section = title[1]!.trim();
      continue;
    }
    if (/^silinecek/i.test(sadele(section)) && !/^\s*-\s+/.test(line)) {
      for (const m of line.matchAll(/[\w-]+\/[\w-]+/g)) deletable.add(m[0]);
      continue;
    }
    if (!/^\s*-\s+/.test(line)) continue;
    const parts = line
      .replace(/^\s*-\s+/, "")
      .split(" · ")
      .map((p) => p.trim());
    if (parts.length < 3) continue;
    const [field, topic, ...remaining] = parts;
    if (!field || !topic || /\s/.test(field) || /\s/.test(topic)) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(remaining.at(-1) ?? "") ? remaining.pop()! : null;
    const labelPart = remaining.findIndex((p) => /^(#\S+\s*)+$/.test(p));
    const labels =
      labelPart >= 0
        ? remaining
            .splice(labelPart, 1)[0]!
            .split(/\s+/)
            .map((e) => e.replace(/^#/, ""))
        : [];
    const ne = remaining.join(" · ");
    if (ne)
      result.push({ alan: field, konu: topic, ne, etiketler: labels, tarih: date, bolum: section });
  }
  return result.filter((s) => !deletable.has(`${s.alan}/${s.konu}`));
}

/**
 * Sorgu kelimesi → etiket/alan karşılıkları (sadeleştirilmiş). Kelime INDEX'te geçmese de iş
 * tarifinin dilini referansın etiketine bağlar ("robot kol" → #ornek-proje, "kart" → arayuz).
 * Etiketin kendisi (ör. proje adı) anahtar olmaz: etiket eşleşmesi onu zaten tam puanla bulur. Anahtarlar
 * tırnaksız ve proje adı içermez; açık dışa aktarım proje adlarını tireli karşılıklarla değiştirir,
 * tırnaksız anahtarda bu geçersiz TS olurdu (ilk açık betanın CI'ı, 2026-12-11).
 */
const SYNONYM: Record<string, string[]> = {
  robot: ["ornek-proje"],
  kol: ["ornek-proje"],
  cobot: ["ornek-proje"],
  reduktor: ["ornek-proje"],
  workspace: ["workspace"],
  ekip: ["workspace"],
  ajan: ["workspace"],
  terminal: ["workspace"],
  onay: ["workspace", "etkilesim"],
  sesli: ["workspace"],
  thought: ["video-projesi"],
  tiktok: ["video-projesi"],
  shorts: ["video-projesi"],
  bilim: ["video-projesi"],
  roblox: ["uzay-oyunu"],
  orbit: ["uzay-oyunu"],
  oyun: ["uzay-oyunu"],
  piksel: ["pixel"],
  pixel: ["pixel"],
  logo: ["kimlik", "gorsel"],
  marka: ["kimlik"],
  maket: ["kimlik"],
  render: ["render"],
  blender: ["render"],
  urun: ["render"],
  arayuz: ["arayuz"],
  ui: ["arayuz"],
  kart: ["arayuz"],
  ekran: ["arayuz"],
  site: ["arayuz"],
  sayfa: ["arayuz"],
  panel: ["arayuz"],
  dugme: ["arayuz", "etkilesim"],
  video: ["video"],
  reel: ["video"],
  motion: ["video", "hareket"],
  animasyon: ["hareket"],
  kurgu: ["kurgu"],
  gecis: ["gecis"],
  isik: ["isik"],
  aydinlatma: ["isik"],
  malzeme: ["malzeme"],
  renk: ["renk"],
  palet: ["renk"],
  yazi: ["tipografi"],
  altyazi: ["tipografi"],
  font: ["tipografi"],
  duzen: ["duzen"],
  yerlesim: ["duzen"],
  kadraj: ["kadraj"],
  kamera: ["kadraj"],
  cad: ["cad"],
  solidworks: ["cad"],
  kutu: ["cad"],
  rapor: ["rapor"],
};

/** Puanlamaya katkısı olmayan sık kelimeler. */
const PADDING = new Set(
  [
    "icin",
    "ile",
    "bir",
    "bu",
    "ve",
    "veya",
    "gibi",
    "yap",
    "yapi",
    "yeni",
    "olan",
    "olarak",
    "hazirla",
    "tasarla",
    "tasarim",
    "the",
    "and",
    "for",
    "daha",
    "cok",
    "her",
    "mi",
    "de",
    "da",
  ].map(sadele),
);

/** Ek almış Türkçe kelimeyi köküyle eşle: biri diğerinin başıysa ve kısa olan ≥4 harfse. */
function matches(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short);
}

const WEIGHT = { etiket: 3, alan: 3, konu: 2, ne: 1 } as const;

export function puanla(line: IndexLine, query: string): number {
  const queryK = [...new Set(words(query).filter((k) => !PADDING.has(k)))];
  if (!queryK.length) return 0;
  const labelK = line.etiketler.flatMap((e) => words(e));
  const labelFull = new Set(line.etiketler.map(sadele));
  const fieldK = sadele(line.alan);
  const topicK = words(line.konu);
  const neK = words(line.ne);
  let score = 0;
  for (const k of queryK) {
    let best = 0;
    if (matches(k, fieldK)) best = Math.max(best, WEIGHT.alan);
    if (labelK.some((e) => matches(k, e))) best = Math.max(best, WEIGHT.etiket);
    if (topicK.some((e) => matches(k, e))) best = Math.max(best, WEIGHT.konu);
    if (neK.some((e) => matches(k, e))) best = Math.max(best, WEIGHT.ne);
    // Eş anlam: alan ya da etiket karşılığı (kelimenin kendisi geçmese de).
    for (const [root, targets] of Object.entries(SYNONYM)) {
      if (!matches(k, root)) continue;
      for (const h of targets) {
        if (h === fieldK) best = Math.max(best, WEIGHT.alan);
        else if (labelFull.has(h)) best = Math.max(best, WEIGHT.etiket - 0.5);
      }
    }
    score += best;
  }
  // Galeriler ve fikir videoları çıta değil: eşit puanda asıl referans önce gelsin.
  if (/ilham/i.test(line.bolum)) score *= 0.8;
  return Math.round(score * 10) / 10;
}

export interface FindOption {
  limit?: number;
  /** En iyi puana göre alt sınır oranı: 2. ve 3. sonuç en az bu kadar olmalı. */
  oran?: number;
  /** Bu puanın altı "uygun referans yok" sayılır. */
  esik?: number;
}

export function findReference(
  lines: IndexLine[],
  query: string,
  root: string,
  { limit = 3, oran: ratio = 0.6, esik: threshold = 4 }: FindOption = {},
): ReferenceResult[] {
  const scored = lines
    .map((s) => ({
      ...s,
      puan: puanla(s, query),
      yol: keyedResolve(root, "veri/referanslar", s.alan, s.konu),
    }))
    .filter((s) => s.puan >= threshold)
    .sort((a, b) => b.puan - a.puan || (b.tarih ?? "").localeCompare(a.tarih ?? ""));
  const best = scored[0]?.puan ?? 0;
  return scored.filter((s) => s.puan >= best * ratio).slice(0, limit);
}

export function readIndexFile(root: string): IndexLine[] {
  const path = join(root, "INDEX.md");
  return existsSync(path) ? parseIndex(readFileSync(path, "utf8")) : [];
}

/** Komut çıktısı: sonuç başına iki satır (ad + neyi alınır, sonra yol). */
export function resultText(results: ReferenceResult[]): string {
  if (!results.length) return "uygun referans yok";
  return results
    .map(
      (s, i) =>
        `${i + 1}. ${s.alan}/${s.konu} — ${s.ne}${s.etiketler.length ? ` (${s.etiketler.map((e) => `#${e}`).join(" ")})` : ""}\n   ${s.yol}`,
    )
    .join("\n");
}

// Çıta (2026-10-22): `veri\referanslar\cita\<alan>.md` dış galerilerden çıkarılmış işçilik tabanı
// (alt sınır, şablon değil). Dosya başında `anahtar:` (eşleşecek kelimeler) ve `canli:` (canlı arama
// bağlantıları, ` | ` ile ayrılır) satırları; maddeler "## Çıta maddeleri" altında numaralı,
// örnek görüntüler `ornekler/<ad>.png` yollarıyla geçer. `referans bul` referanslardan sonra yazar.

export interface Cita {
  alan: string;
  baslik: string;
  yol: string;
  anahtarlar: string[];
  canli: string[];
  maddeSayisi: number;
  ornekler: string[];
}

export function parseBar(field: string, text: string, path: string, root: string): Cita {
  const lines = text.split(/\r?\n/);
  const value = (name: string) =>
    lines
      .find((s) => s.toLowerCase().startsWith(`${name}:`))
      ?.slice(name.length + 1)
      .trim() ?? "";
  let entrySection = false;
  let entryCount = 0;
  for (const s of lines) {
    if (/^##\s/.test(s)) entrySection = /madde/i.test(s);
    else if (entrySection && /^\d+\.\s/.test(s)) entryCount++;
  }
  const examples = [
    ...new Set([...text.matchAll(/ornekler\/[\w.-]+\.(?:png|jpe?g|webp)/g)].map((m) => m[0])),
  ];
  return {
    alan: field,
    baslik: (lines.find((s) => s.startsWith("# ")) ?? field).replace(/^#\s*(Çıta:\s*)?/, ""),
    yol: path,
    anahtarlar: [...new Set([field, ...value("anahtar").split(/\s+/)].flatMap((k) => words(k)))],
    canli: value("canli")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean),
    maddeSayisi: entryCount,
    ornekler: examples.map((o) =>
      join(keyedResolve(root, "veri/referanslar", "cita"), ...o.split("/")),
    ),
  };
}

export function readBarFiles(root: string): Cita[] {
  const folder = keyedResolve(root, "veri/referanslar", "cita");
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((f) => f.endsWith(".md") && !/^(readme|index)\.md$/i.test(f))
    .sort()
    .map((f) => {
      const path = join(folder, f);
      return parseBar(f.replace(/\.md$/, ""), readFileSync(path, "utf8"), path, root);
    });
}

/** İş tarifine en uygun çıta (eşit puanda en çok iki); hiçbir anahtar eşleşmezse boş. */
export function findBar(bars: Cita[], query: string): Cita[] {
  const queryK = [...new Set(words(query).filter((k) => !PADDING.has(k)))];
  const scored = bars
    .map((c) => ({ c, puan: queryK.filter((k) => c.anahtarlar.some((a) => matches(k, a))).length }))
    .filter((x) => x.puan > 0)
    .sort((a, b) => b.puan - a.puan);
  const best = scored[0]?.puan ?? 0;
  return scored
    .filter((x) => x.puan === best)
    .slice(0, 2)
    .map((x) => x.c);
}

/** Komut çıktısındaki kısa çıta bloğu. */
export function barText(bars: Cita[]): string {
  return bars
    .map((c) =>
      [
        `Bar (a floor, not a template): ${c.alan} — ${c.maddeSayisi} item(s)`,
        `   ${c.yol}`,
        c.ornekler.length
          ? `   examples (${dirname(c.ornekler[0]!)}): ${c.ornekler.map((o) => basename(o)).join(" · ")}`
          : "",
        c.canli.length ? `   live search: ${c.canli.join(" · ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n");
}
