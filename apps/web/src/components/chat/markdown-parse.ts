// Sohbet Markdown'ının blok ayrıştırıcısı (saf): paragraf, başlık, iç içe liste, alıntı, yatay
// çizgi, hizalı tablo. Kod blokları (```) markdown.tsx'te ayrılır; buraya düz metin parçası gelir.

export type Alignment = "sol" | "orta" | "sag" | null;
/** no: numaralı listede yazılan sayı (1, 2, 10 gibi atlamalar korunur). */
export type Entry = { metin: string; no: number; alt: List[] };
export type List = { ordered: boolean; bas: number; maddeler: Entry[] };
export type Block =
  | { tur: "p"; satirlar: string[] }
  | { tur: "h"; seviye: 1 | 2 | 3; metin: string }
  | { tur: "liste"; liste: List }
  | { tur: "alinti"; metin: string }
  | { tur: "cizgi" }
  | { tur: "tablo"; satirlar: string[][]; alignment: Alignment[] };

const ENTRY = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/;
const TITLE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const LINE = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_BORDER = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

export const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const readAlignment = (h: string): Alignment =>
  h.startsWith(":") && h.endsWith(":") ? "orta" : h.endsWith(":") ? "sag" : null;

/** Sayı sütunu: gövdedeki dolu hücrelerin hepsi "sayı + kısa birim" (₺180, 2,0 A, %12, 1/256). */
const NUMBER_PATTERN = /^[^\p{L}\d]*\d[\d.,/:\s×x-]*\s?[\p{L}%°₺$€·/]{0,5}$/u;
export function numberColumn(body: string[][], column: number): boolean {
  const full = body.map((r) => r[column] ?? "").filter((c) => c !== "" && c !== "—" && c !== "-");
  return full.length > 0 && full.every((c) => NUMBER_PATTERN.test(c.replace(/[*_`~]/g, "")));
}

type RawEntry = { indent: number; ordered: boolean; no: number; metin: string };

function setupList(raw: RawEntry[]): List {
  const root: List = { ordered: raw[0]!.ordered, bas: raw[0]!.no, maddeler: [] };
  const stack: { indent: number; liste: List }[] = [{ indent: raw[0]!.indent, liste: root }];
  for (const m of raw) {
    while (stack.length > 1 && m.indent < stack.at(-1)!.indent) stack.pop();
    let upper = stack.at(-1)!;
    if (m.indent >= upper.indent + 2 && upper.liste.maddeler.length > 0) {
      const sub: List = { ordered: m.ordered, bas: m.no, maddeler: [] };
      upper.liste.maddeler.at(-1)!.alt.push(sub);
      upper = { indent: m.indent, liste: sub };
      stack.push(upper);
    }
    upper.liste.maddeler.push({ metin: m.metin, no: m.no, alt: [] });
  }
  return root;
}

export function separateToBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (TABLE_ROW.test(line)) {
      const table: string[][] = [];
      let alignment: Alignment[] = [];
      while (i < lines.length && TABLE_ROW.test(lines[i]!)) {
        const s = lines[i]!;
        if (table.length === 1 && TABLE_BORDER.test(s) && s.includes("-"))
          alignment = cells(s).map(readAlignment);
        else table.push(cells(s));
        i++;
      }
      blocks.push({ tur: "tablo", satirlar: table, alignment });
      continue;
    }
    if (LINE.test(line)) {
      blocks.push({ tur: "cizgi" });
      i++;
      continue;
    }
    const b = TITLE.exec(line);
    if (b) {
      blocks.push({ tur: "h", seviye: Math.min(3, b[1]!.length) as 1 | 2 | 3, metin: b[2]! });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) inner.push(QUOTE.exec(lines[i++]!)![1]!);
      blocks.push({ tur: "alinti", metin: inner.join("\n") });
      continue;
    }
    if (ENTRY.test(line)) {
      const raw: RawEntry[] = [];
      while (i < lines.length) {
        const s = lines[i]!;
        const m = ENTRY.exec(s);
        if (m) {
          raw.push({
            indent: m[1]!.length,
            ordered: !!m[3],
            no: m[3] ? Number(m[3]) : 1,
            metin: m[4]!,
          });
        } else if (s.trim() && /^\s{2,}/.test(s)) {
          // girintili devam satırı: son maddeye eklenir
          raw[raw.length - 1]!.metin += ` ${s.trim()}`;
        } else if (!s.trim() && ENTRY.test(lines[i + 1] ?? "")) {
          // maddeler arası tek boş satır listeyi bölmez
        } else break;
        i++;
      }
      // Kök düzeyde tür değişirse (madde → numara) ayrı liste.
      let start = 0;
      const rootIndent = raw[0]!.indent;
      for (let k = 1; k <= raw.length; k++) {
        const changed =
          k < raw.length && raw[k]!.indent <= rootIndent && raw[k]!.ordered !== raw[start]!.ordered;
        if (k === raw.length || changed) {
          blocks.push({ tur: "liste", liste: setupList(raw.slice(start, k)) });
          start = k;
        }
      }
      continue;
    }
    const p: string[] = [];
    while (i < lines.length) {
      const s = lines[i]!;
      if (!s.trim() || TABLE_ROW.test(s) || TITLE.test(s) || QUOTE.test(s) || LINE.test(s)) break;
      if (ENTRY.test(s) && p.length > 0) break;
      p.push(s);
      i++;
    }
    if (p.length) blocks.push({ tur: "p", satirlar: p });
    else i++;
  }
  return blocks;
}

/** Satır içi parçalar: kalın, eğik, üstü çizili, kod, bağlantı, çıplak adres. */
export type Part =
  | { tur: "metin"; metin: string }
  | { tur: "kalin" | "egik" | "cizili"; metin: string }
  | { tur: "kod"; metin: string }
  | { tur: "bag"; metin: string; url: string; chip: boolean };

const LINE_INNER =
  /(\*\*[^*\n]+?\*\*|~~[^~\n]+?~~|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"'`|]+|(?<![\w*])\*(?=[^\s*])[^*\n]+?(?<=[^\s*])\*(?![\w*])|(?<![\w_])_(?=[^\s_])[^_\n]+?(?<=[^\s_])_(?![\w_]))/g;

/** Adresin okunur adı: "www." atılır ("github.com"). */
export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Kaynak gibi kullanılan bağlantı metni (alan adı, sayı, "kaynak") çip olur. */
const SOURCE_TEXT = /^(\d{1,3}|kaynak|source|link|bağlantı)$/i;

export function lineInner(text: string): Part[] {
  const output: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(LINE_INNER)) {
    const p = m[0];
    const start = m.index;
    if (start > last) output.push({ tur: "metin", metin: text.slice(last, start) });
    last = start + p.length;
    if (p.startsWith("**")) output.push({ tur: "kalin", metin: p.slice(2, -2) });
    else if (p.startsWith("~~")) output.push({ tur: "cizili", metin: p.slice(2, -2) });
    else if (p.startsWith("`")) output.push({ tur: "kod", metin: p.slice(1, -1) });
    else if (p.startsWith("[")) {
      const a = /^\[([^\]]+)\]\((.+)\)$/.exec(p)!;
      const name = a[1]!;
      const chip = SOURCE_TEXT.test(name.trim()) || name.trim() === siteName(a[2]!);
      output.push({
        tur: "bag",
        metin: chip && SOURCE_TEXT.test(name.trim()) ? siteName(a[2]!) : name,
        url: a[2]!,
        chip,
      });
    } else if (p.startsWith("http")) {
      // Sondaki noktalama adrese ait değil.
      const queue = /[.,;:!?)\]]+$/.exec(p)?.[0] ?? "";
      const url = queue ? p.slice(0, -queue.length) : p;
      output.push({ tur: "bag", metin: siteName(url), url, chip: true });
      if (queue) output.push({ tur: "metin", metin: queue });
    } else output.push({ tur: "egik", metin: p.slice(1, -1) });
  }
  if (last < text.length) output.push({ tur: "metin", metin: text.slice(last) });
  return output;
}
