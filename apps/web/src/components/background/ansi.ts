// Terminal çıktısı → satırlar ve renkli parçalar (2026-12-03, "Arkada ne var" penceresi). Yalnız SGR
// renkleri (16 renk, kalın, sönük) tutulur; imleç hareketi gibi diğer kaçışlar atılır. Satır içindeki
// \r (ilerleme çubuğu) satırı baştan yazar: son hâli kalır. Renkler terminal paletinden gelir.

export type AnsiColor =
  "kirmizi" | "yesil" | "sari" | "mavi" | "mor" | "camgobegi" | "gri" | "beyaz";

export interface AnsiPart {
  metin: string;
  renk?: AnsiColor;
  bold?: boolean;
  dim?: boolean;
}

export interface AnsiStatus {
  renk?: AnsiColor;
  bold?: boolean;
  dim?: boolean;
}

const COLOR: Record<number, AnsiColor> = {
  30: "gri",
  31: "kirmizi",
  32: "yesil",
  33: "sari",
  34: "mavi",
  35: "mor",
  36: "camgobegi",
  37: "beyaz",
  90: "gri",
  91: "kirmizi",
  92: "yesil",
  93: "sari",
  94: "mavi",
  95: "mor",
  96: "camgobegi",
  97: "beyaz",
};

const ESCAPE_PATTERN =
  /\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[=>]/g;

function sgr(codes: string, d: AnsiStatus): AnsiStatus {
  const n = codes === "" ? [0] : codes.split(";").map((x) => Number(x) || 0);
  let s = { ...d };
  for (let i = 0; i < n.length; i++) {
    const k = n[i]!;
    if (k === 0) s = {};
    else if (k === 1) s.bold = true;
    else if (k === 2) s.dim = true;
    else if (k === 22) s = { ...s, bold: undefined, dim: undefined };
    else if (k === 39) s.renk = undefined;
    else if (COLOR[k]) s.renk = COLOR[k];
    else if (k === 38 || k === 48) i += n[i + 1] === 5 ? 2 : 4; // 256/RGB renk: atlanır
  }
  return s;
}

/** Tek satırı parçalara böler; satır sonundaki durum sonraki satıra taşınır. */
export function parseLine(
  raw: string,
  entry: AnsiStatus = {},
): { pieces: AnsiPart[]; durum: AnsiStatus } {
  // \r: satır baştan yazılır (sondaki \r'yi atla: CRLF)
  let line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  const r = line.lastIndexOf("\r");
  if (r >= 0) line = line.slice(r + 1);
  const pieces: AnsiPart[] = [];
  let d = entry;
  let last = 0;
  const add = (text: string) => {
    if (!text) return;
    const p: AnsiPart = { metin: text };
    if (d.renk) p.renk = d.renk;
    if (d.bold) p.bold = true;
    if (d.dim) p.dim = true;
    const previous = pieces.at(-1);
    if (previous && previous.renk === p.renk && previous.bold === p.bold && previous.dim === p.dim)
      previous.metin += text;
    else pieces.push(p);
  };
  for (const m of line.matchAll(ESCAPE_PATTERN)) {
    add(line.slice(last, m.index));
    if (m[2] === "m") d = sgr(m[1] ?? "", d);
    last = m.index! + m[0].length;
  }
  add(line.slice(last).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ""));
  return { pieces, durum: d };
}

/** Satırın düz metni (arama, kopyalama, hata tespiti). */
export const plainText = (p: AnsiPart[]) => p.map((x) => x.metin).join("");

/** Hata satırı mı (vurgu): test düşmesi, hata, istisna. */
export function errorLine(text: string): boolean {
  return /(\bFAIL\b|\b(error|failed|exception|hata|düştü)\b|✗|×\s|^\s*at\s.+:\d+:\d+\)?$|ERR!)/i.test(
    text,
  );
}

/** Uyarı satırı mı (hafif vurgu). */
export function warningLine(text: string): boolean {
  return /\b(warn(ing)?|uyarı)\b/i.test(text);
}
