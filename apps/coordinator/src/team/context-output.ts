// Claude Code /context çıktısı → yapılandırılmış döküm (2026-12-03, #128). Etkileşimli Claude Code
// /context'i konuşma kaydına yalnız renkli metin olarak yazar (`<local-command-stdout>`; `contextUsage`
// alanı yalnız SDK oturumunda var). Metin Claude Code'un kendi hesabıdır: kare ızgara (hücre başına
// glif + renk), sağ sütun (model, toplam), kategori listesi (renk, değer, yüzde), notlar ve bölüm
// listeleri (MCP tools, Memory files, Skills …). Değerler yazıldığı gibi tutulur; tahmin eklenmez.

export type ContextGlyph = "dolu" | "kismi" | "bos" | "pay";

export interface ContextCell {
  g: ContextGlyph;
  /** "#rrggbb" (renksizse boş). */
  r: string;
}

export interface ContextCategory {
  ad: string;
  /** Claude Code'un yazdığı değer ("2.9k", "33"). */
  deger: string;
  /** Yüzde metni ("0.7%", "<0.1%"); Claude Code yüzde yazmadıysa (ertelenmiş satır) boş. */
  oran: string;
  renk: string;
  /** "MCP tools (deferred)" gibi: pencerede yer tutmaz, istenince yüklenir. */
  ertelenmis?: true;
  g: ContextGlyph;
  /** Değerin sayısı (token; "2.9k" → 2900). */
  token: number;
}

export interface ContextSection {
  /** "MCP tools" */
  baslik: string;
  /** "/mcp (loaded on-demand)" */
  ek?: string;
  /** Öğe sayısı: listeden sayılır ya da daraltılmış satırdan ("40 MCP tools") okunur. */
  sayi?: number;
  gruplar: { ad?: string; ogeler: { ad: string; deger?: string }[] }[];
}

export interface ContextOutput {
  model?: string;
  modelId?: string;
  /** "54.9k/400k tokens (14%)" */
  ozet?: string;
  toplam: number;
  pencere: number;
  yuzde: number;
  izgara: ContextCell[][];
  /** "Estimated tokens by category" */
  kategoriBasligi?: string;
  kategoriler: ContextCategory[];
  /** "Auto-compact window" → "auto (400k tokens)" */
  notlar: { ad: string; deger: string }[];
  bolumler: ContextSection[];
}

interface Part {
  t: string;
  r: string;
}

const GLYPH: Record<string, ContextGlyph> = { "⛁": "dolu", "⛀": "kismi", "⛶": "bos", "⛝": "pay" };
const hex = (n: number) => n.toString(16).padStart(2, "0");

/** Satırları renkli parçalara böler (yalnız 24 bit ön plan rengi; diğer kaçışlar atılır). */
function split(text: string): Part[][] {
  let color = "";
  return text.split(/\r?\n/).map((line) => {
    const out: Part[] = [];
    let last = 0;
    // eslint-disable-next-line no-control-regex
    for (const m of line.matchAll(/\x1b\[([\d;]*)m/g)) {
      if (m.index! > last) out.push({ t: line.slice(last, m.index), r: color });
      const k = (m[1] ?? "").split(";").map(Number);
      for (let i = 0; i < k.length; i++) {
        if (k[i] === 0 || k[i] === 39) color = "";
        else if (k[i] === 38 && k[i + 1] === 2) {
          color = `#${hex(k[i + 2]!)}${hex(k[i + 3]!)}${hex(k[i + 4]!)}`;
          i += 4;
        } else if (k[i] === 38 && k[i + 1] === 5) i += 2;
      }
      last = m.index! + m[0].length;
    }
    if (last < line.length) out.push({ t: line.slice(last), r: color });
    return out;
  });
}

/** "2.9k" → 2900, "1m" → 1 000 000, "~330" → 330, "< 20" → 20. */
export function tokenCount(s: string): number {
  const m = /([\d.,]+)\s*([km])?/i.exec(s);
  if (!m) return 0;
  const n = Number(m[1]!.replace(/,/g, ""));
  const layer = m[2]?.toLowerCase() === "m" ? 1e6 : m[2]?.toLowerCase() === "k" ? 1e3 : 1;
  return Number.isFinite(n) ? Math.round(n * layer) : 0;
}

const LINE_GLYPH = /^(?:[⛁⛀⛶⛝] )+/;
const CATEGORY = /^([⛁⛀⛶⛝])\s+(.+?):\s+([~<\d.,]+[km]?)(?:\s+(?:tokens?\s+)?\((<?\s*[\d.]+%)\))?$/i;
/** Daraltılmış bölüm satırı: "40 MCP tools", "1 memory file · /memory". */
const COUNT = /^(\d+)\s+([A-Za-z][\w ]*?)(?:\s+·\s+(\/.*))?$/;
const SUMMARY = /^([\d.]+[km]?)\/([\d.]+[km]?)\s+tokens\s+\((\d+)%\)$/i;
const SECTION = /^(.+?) · (\/.*)$/;
const ITEM = /^[├└]\s+(.*)$/;
const ITEM_VALUE = /^(.*):\s+((?:~|<\s*)?[\d.,]+[km]?\s+tokens?)$/i;

/** /context çıktısını ayrıştırır; "Context usage" yoksa ya da ızgara bulunamazsa null. */
export function parseContextOutput(content: string): ContextOutput | null {
  const raw = content
    .replace(/^[\s\S]*?<local-command-stdout>/, "")
    .replace(/<\/local-command-stdout>[\s\S]*$/, "");
  const lines = split(raw);
  const plain = lines.map((p) => p.map((x) => x.t).join(""));
  const head = plain.findIndex((s) => /^\s*Context usage\s*$/i.test(s));
  if (head < 0) return null;
  const grid: ContextCell[][] = [];
  /** sağ sütun: metin ve metindeki ilk glifin rengi */
  const right: { t: string; r: string }[] = [];
  let i = head + 1;
  for (; i < lines.length; i++) {
    const d = plain[i]!;
    if (!d.trim()) break;
    if (LINE_GLYPH.test(d)) {
      const order: ContextCell[] = [];
      let remaining = LINE_GLYPH.exec(d)![0].length;
      let rightText = "";
      let rightColor = "";
      for (const p of lines[i]!) {
        for (const c of p.t) {
          if (remaining > 0) {
            remaining--;
            if (GLYPH[c]) order.push({ g: GLYPH[c]!, r: p.r });
          } else {
            if (!rightColor && GLYPH[c]) rightColor = p.r;
            rightText += c;
          }
        }
      }
      grid.push(order);
      right.push({ t: rightText.trim(), r: rightColor });
    } else {
      // ızgaranın altında süren sağ sütun (kategori listesi)
      let r = "";
      for (const p of lines[i]!) if (!r && [...p.t].some((c) => GLYPH[c])) r = p.r;
      right.push({ t: d.trim(), r });
    }
  }
  if (!grid.length) return null;
  const out: ContextOutput = {
    toplam: 0,
    pencere: 0,
    yuzde: 0,
    izgara: grid,
    kategoriler: [],
    notlar: [],
    bolumler: [],
  };
  for (const s of right) {
    if (!s.t) continue;
    const k = CATEGORY.exec(s.t);
    if (k) {
      out.kategoriler.push({
        ad: k[2]!,
        deger: k[3]!,
        oran: k[4]?.replace(/\s+/g, "") ?? "",
        renk: s.r,
        g: GLYPH[k[1]!]!,
        token: tokenCount(k[3]!),
        ...(/\(deferred\)/i.test(k[2]!) ? { ertelenmis: true as const } : {}),
      });
      continue;
    }
    const o = SUMMARY.exec(s.t);
    if (o) {
      out.ozet = s.t;
      out.toplam = tokenCount(o[1]!);
      out.pencere = tokenCount(o[2]!);
      out.yuzde = Number(o[3]);
    } else if (/^claude-/i.test(s.t)) out.modelId = s.t;
    else if (!out.model && !out.kategoriler.length && !out.ozet) out.model = s.t;
    else if (!out.kategoriler.length) out.kategoriBasligi = s.t;
  }
  // notlar ve bölümler
  let section: ContextSection | null = null;
  for (; i < plain.length; i++) {
    const d = plain[i]!.trim();
    if (!d) continue;
    const count = COUNT.exec(d);
    if (count) {
      // Ad tekile/çoğula göre değişir ("1 memory file"): başlık büyük harfle, çoğul yazılır.
      const ad = count[2]!.replace(/^\w/, (x) => x.toUpperCase());
      out.bolumler.push({
        baslik: /s$/.test(ad) ? ad : `${ad}s`,
        ...(count[3] ? { ek: count[3] } : {}),
        sayi: Number(count[1]),
        gruplar: [],
      });
      section = null;
      continue;
    }
    const b = SECTION.exec(d);
    if (b) {
      section = { baslik: b[1]!, ek: b[2]!, gruplar: [] };
      out.bolumler.push(section);
      continue;
    }
    const item = ITEM.exec(d);
    if (item && section) {
      if (!section.gruplar.length) section.gruplar.push({ ogeler: [] });
      const v = ITEM_VALUE.exec(item[1]!);
      section.gruplar.at(-1)!.ogeler.push(v ? { ad: v[1]!, deger: v[2]! } : { ad: item[1]! });
      continue;
    }
    // "/context all to expand" (daraltılmış görünümün ipucu)
    if (/^\/context\b/.test(d)) continue;
    const not = /^([A-Z][^:├└]*?):\s+(.+)$/.exec(d);
    if (not && !section) {
      out.notlar.push({ ad: not[1]!, deger: not[2]! });
      continue;
    }
    if (section) section.gruplar.push({ ad: d, ogeler: [] });
  }
  for (const b of out.bolumler)
    if (b.sayi === undefined) b.sayi = b.gruplar.reduce((n, g) => n + g.ogeler.length, 0);
  return out;
}
