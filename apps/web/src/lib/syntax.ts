// Kod bloğu için hafif sözdizimi renklendirme (saf, bağımlılıksız): yorum, dize, sayı, anahtar
// kelime ve işlev çağrısı. Claude Desktop renkleri (ölçüldü: olcum.md "Kod sözdizimi") bu beş türe
// eşlenir; dil ayrımı yapılmaz, yaygın dillerin anahtar kelimeleri tek kümede.
export type Token = {
  tur: "metin" | "yorum" | "dize" | "sayi" | "anahtar" | "islev";
  metin: string;
};

const KEY = new Set(
  (
    "if else elif for while do return def class function const let var import from export " +
    "default new try catch finally throw await async yield in of is not and or None True False " +
    "null undefined true false this self with as pass break continue switch case lambda type " +
    "interface enum extends implements public private protected static void int float bool " +
    "string fn pub use mut struct impl match local then end elseif nil"
  ).split(" "),
);

const PATTERN =
  /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b|\b0x[\da-f]+\b)|([A-Za-z_$][\w$]*)/gi;

/**
 * `#` ve `--` yorumu: satır başında ya da boşluktan sonra gelip ardından boşluk/satır sonu gelirse
 * (CSS rengi `#fff`, `a--b` bozulmasın). Satır başındaki `#` her zaman yorum (kabuk, Python).
 */
function isComment(code: string, i: number, m: string): boolean {
  if (m.startsWith("//") || m.startsWith("/*")) return true;
  const lineStart = /(^|\n)[ \t]*$/.test(code.slice(0, i));
  if (lineStart && m.startsWith("#")) return true;
  const mark = m.startsWith("#") ? 1 : 2;
  const next = m[mark];
  return (
    (lineStart || /\s/.test(code[i - 1] ?? "")) && (next === undefined || /\s/.test(next))
  );
}

export function tokenize(code: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  const add = (type: Token["tur"], text: string) => {
    const previous = out.at(-1);
    if (previous && previous.tur === type) previous.metin += text;
    else out.push({ tur: type, metin: text });
  };
  const pattern = new RegExp(PATTERN.source, PATTERN.flags);
  for (let m = pattern.exec(code); m; m = pattern.exec(code)) {
    const i = m.index;
    const [full, comment, string, number, name] = m;
    if (comment !== undefined && !isComment(code, i, comment)) {
      // Yorum değil: işaretin kendisi metin kalır, arama bir sonraki karakterden sürer.
      pattern.lastIndex = i + 1;
      continue;
    }
    if (i > last) add("metin", code.slice(last, i));
    if (comment !== undefined) add("yorum", full);
    else if (string !== undefined) add("dize", full);
    else if (number !== undefined) add("sayi", full);
    else if (name !== undefined) {
      if (KEY.has(name)) add("anahtar", full);
      else if (/^\s*\(/.test(code.slice(i + full.length))) add("islev", full);
      else add("metin", full);
    }
    last = i + full.length;
  }
  if (last < code.length) add("metin", code.slice(last));
  return out;
}
