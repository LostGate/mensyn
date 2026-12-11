// Teslim dosyalarının içerik özeti (docx, pptx, xlsx, zip, ipynb). Hiçbir şey çıkarılmaz/çalıştırılmaz;
// yalnız metin okunur. Sonuç diske önbelleklenir (teslim-ozet/<anahtar>.json).
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import type JSZipType from "jszip";
import { cacheKey, cacheRoot, shared } from "@/lib/thumbnail-server";

export type DeliverySummary =
  | { tur: "docx"; sayfa?: number; kelime?: number; baslik?: string; paragraflar: string[] }
  | { tur: "pptx"; slayt: number; basliklar: string[] }
  | { tur: "xlsx"; sayfalar: { ad: string; boyut?: string }[] }
  | {
      tur: "zip";
      girdiSayisi: number;
      toplamBoyut: number;
      girdiler: { ad: string; boyut: number; klasor: boolean }[];
    }
  | {
      tur: "ipynb";
      hucre: number;
      kod: number;
      markdown: number;
      dil?: string;
      ilkHucreler: { tur: string; satirlar: string[] }[];
    };

const MAX_FILE = 200 * 1024 * 1024;
const MAX_XML = 20 * 1024 * 1024;
const MAX_IPYNB = 50 * 1024 * 1024;
const SUMMARY_EXTENSION = new Set([".docx", ".pptx", ".xlsx", ".zip", ".ipynb"]);

type Zip = JSZipType;

function open(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

function cut(s: string, n = 200): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/** Zip girdisinin açılmış boyutu (jszip iç verisi); bilinmiyorsa null. */
function openedSize(f: unknown): number | null {
  const d = (f as { _data?: { uncompressedSize?: number } })._data;
  return typeof d?.uncompressedSize === "number" ? d.uncompressedSize : null;
}

/** XML'i metin olarak okur; aşırı büyükse ya da yoksa null. */
async function readXml(zip: Zip, name: string): Promise<string | null> {
  const f = zip.file(name);
  if (!f) return null;
  const b = openedSize(f);
  if (b === null || b > MAX_XML) return null;
  return f.async("string");
}

/** Girdinin yalnız ilk baytlarını okur (büyük sayfa XML'inde dimension başta). */
async function readHead(zip: Zip, name: string, byte = 8192): Promise<string | null> {
  const f = zip.file(name);
  if (!f) return null;
  const parts: Buffer[] = [];
  let total = 0;
  await new Promise<void>((resolve, rejection) => {
    const flow = f.nodeStream();
    flow.on("data", (p: Buffer) => {
      parts.push(p);
      total += p.length;
      if (total >= byte) {
        flow.pause();
        resolve();
      }
    });
    flow.on("end", () => resolve());
    flow.on("error", rejection);
  });
  return Buffer.concat(parts).toString("utf8");
}

function texts(xml: string, label: "w" | "a"): string {
  const re = new RegExp(`<${label}:t(?:\\s[^>]*)?>([^<]*)</${label}:t>`, "g");
  let s = "";
  for (const m of xml.matchAll(re)) s += m[1];
  return open(s);
}

/** İlk dolu DrawingML paragrafının metni (≤200 karakter). */
function firstParagraph(xml: string): string {
  for (const m of xml.matchAll(/<a:p[ >][\s\S]*?<\/a:p>/g)) {
    const t = cut(texts(m[0], "a"));
    if (t) return t;
  }
  return "";
}

async function docxSummary(zip: Zip): Promise<DeliverySummary> {
  const app = (await readXml(zip, "docProps/app.xml")) ?? "";
  const core = (await readXml(zip, "docProps/core.xml")) ?? "";
  const count = (name: string) => {
    const m = new RegExp(`<${name}>(\\d+)</${name}>`).exec(app);
    return m ? Number(m[1]) : undefined;
  };
  const titleM = /<dc:title>([^<]*)<\/dc:title>/.exec(core);
  const title = titleM ? cut(open(titleM[1]!)) : "";
  const paragraphs: string[] = [];
  const doc = await readXml(zip, "word/document.xml");
  if (doc) {
    for (const m of doc.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
      const t = cut(texts(m[0], "w"));
      if (t) paragraphs.push(t);
      if (paragraphs.length >= 3) break;
    }
  }
  const page = count("Pages");
  const word = count("Words");
  return {
    tur: "docx",
    ...(page !== undefined ? { sayfa: page } : {}),
    ...(word !== undefined ? { kelime: word } : {}),
    ...(title ? { baslik: title } : {}),
    paragraflar: paragraphs,
  };
}

async function pptxSummary(zip: Zip): Promise<DeliverySummary> {
  const names = Object.keys(zip.files)
    .map((a) => ({ a, n: /^ppt\/slides\/slide(\d+)\.xml$/.exec(a) }))
    .filter((x) => x.n)
    .map((x) => ({ a: x.a, n: Number(x.n![1]) }))
    .sort((x, y) => x.n - y.n);
  const titles: string[] = [];
  for (const { a } of names.slice(0, 8)) {
    const xml = await readXml(zip, a);
    let title = "";
    if (xml) {
      for (const sp of xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
        if (/<p:ph[^>]*type="(?:title|ctrTitle)"/.test(sp[0])) {
          title = firstParagraph(sp[0]);
          if (title) break;
        }
      }
      if (!title) title = firstParagraph(xml);
    }
    titles.push(title);
  }
  return { tur: "pptx", slayt: names.length, basliklar: titles };
}

async function xlsxSummary(zip: Zip): Promise<DeliverySummary> {
  const wb = (await readXml(zip, "xl/workbook.xml")) ?? "";
  const rels = (await readXml(zip, "xl/_rels/workbook.xml.rels")) ?? "";
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]*)"/.exec(m[0])?.[1];
    const t = /\bTarget="([^"]*)"/.exec(m[0])?.[1];
    if (id && t) target.set(id, t);
  }
  const pages: { ad: string; boyut?: string }[] = [];
  let i = 0;
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    i++;
    if (pages.length >= 50) break;
    const name = /\bname="([^"]*)"/.exec(m[0])?.[1];
    if (name === undefined) continue;
    const rid = /\br:id="([^"]*)"/.exec(m[0])?.[1];
    let path = rid ? target.get(rid) : undefined;
    path = path
      ? path.startsWith("/")
        ? path.slice(1)
        : `xl/${path}`
      : `xl/worksheets/sheet${i}.xml`;
    const start = await readHead(zip, path).catch(() => null);
    const size = start ? /<dimension\s+ref="([^"]*)"/.exec(start)?.[1] : undefined;
    pages.push({ ad: open(name), ...(size ? { boyut: size } : {}) });
  }
  return { tur: "xlsx", sayfalar: pages };
}

function zipSummary(zip: Zip): DeliverySummary {
  const inputs: { ad: string; boyut: number; klasor: boolean }[] = [];
  let total = 0;
  let number = 0;
  for (const [name, f] of Object.entries(zip.files)) {
    number++;
    const size = openedSize(f) ?? 0;
    total += size;
    if (inputs.length < 20) inputs.push({ ad: name, boyut: size, klasor: f.dir });
  }
  return { tur: "zip", girdiSayisi: number, toplamBoyut: total, girdiler: inputs };
}

function ipynbSummary(text: string): DeliverySummary | null {
  const j = JSON.parse(text) as {
    cells?: { cell_type?: string; source?: string | string[] }[];
    metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } };
  };
  if (!Array.isArray(j.cells)) return null;
  const cells = j.cells;
  const language = j.metadata?.kernelspec?.language ?? j.metadata?.language_info?.name;
  return {
    tur: "ipynb",
    hucre: cells.length,
    kod: cells.filter((h) => h.cell_type === "code").length,
    markdown: cells.filter((h) => h.cell_type === "markdown").length,
    ...(language ? { dil: language } : {}),
    ilkHucreler: cells.slice(0, 3).map((h) => {
      const source = Array.isArray(h.source) ? h.source.join("") : (h.source ?? "");
      return {
        tur: h.cell_type ?? "raw",
        satirlar: source
          .split(/\r?\n/)
          .slice(0, 6)
          .map((s) => s.slice(0, 200)),
      };
    }),
  };
}

async function generate(full: string, ext: string): Promise<DeliverySummary | null> {
  if (ext === ".ipynb") {
    if (statSync(full).size > MAX_IPYNB) return null;
    return ipynbSummary(readFileSync(full, "utf8"));
  }
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(readFileSync(full));
  if (ext === ".docx") return docxSummary(zip);
  if (ext === ".pptx") return pptxSummary(zip);
  if (ext === ".xlsx") return xlsxSummary(zip);
  return zipSummary(zip);
}

/** Dosyanın içerik özeti (önbellekli). Desteklenmeyen, çok büyük ya da bozuk dosyada null. */
export async function deliverySummary(full: string): Promise<DeliverySummary | null> {
  const ext = extname(full).toLowerCase();
  if (!SUMMARY_EXTENSION.has(ext)) return null;
  let size: number;
  try {
    size = statSync(full).size;
  } catch {
    return null;
  }
  if (size > MAX_FILE) return null;
  const key = cacheKey(full);
  if (!key) return null;
  const root = cacheRoot("teslim-ozet");
  const file = join(root, `${key}.json`);
  const read = (): DeliverySummary | null => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as DeliverySummary;
    } catch {
      return null;
    }
  };
  const existing = read();
  if (existing) return existing;
  return shared(`o:${key}`, async () => {
    const repeat = read();
    if (repeat) return repeat;
    try {
      const summary = await generate(full, ext);
      if (!summary) return null;
      mkdirSync(root, { recursive: true });
      writeFileSync(file, JSON.stringify(summary));
      return summary;
    } catch {
      return null;
    }
  });
}
