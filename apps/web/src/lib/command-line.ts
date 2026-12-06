// Terminal çıktısında kullanıcıya verilen çalıştırılabilir komutları bulur (▶ Çalıştır düğmesi).
// Claude Code satır içi kodu ters tırnaksız, ayrı renkte çizer; bu yüzden hücre rengine bakılır.

/** Bir ekran satırının hücresi: karakter ve ön plan rengi ("" = varsayılan renk). */
export interface Cell {
  ch: string;
  fg: string;
}

export interface FoundCommand {
  /** Gönderilecek komut, `!` ön ekiyle (ör. "! npm test"). */
  komut: string;
  /** Satırdaki ilk ve son hücre (son dahil değil). */
  bas: number;
  son: number;
  /** Komut sonraki satırda sürüyor (düğme o satırın sonuna konur). */
  devam?: boolean;
}

// Kod bloğunda tek satır olarak verilen komutların ilk sözcüğü.
const COMMAND_WORDS = new Set([
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "node",
  "git",
  "gh",
  "claude",
  "calisma",
  "onay",
  "beyin",
  "belge",
  "eda",
  "cad",
  "python",
  "py",
  "pip",
  "winget",
  "gcloud",
  "az",
  "docker",
  "tailscale",
  "powershell",
  "pwsh",
]);

const text = (h: Cell[], a: number, b: number) =>
  h
    .slice(a, b)
    .map((c) => c.ch || " ")
    .join("");

function trim(h: Cell[], a: number, b: number): [number, number] {
  while (a < b && !h[a]!.ch.trim()) a++;
  while (b > a && !h[b - 1]!.ch.trim()) b--;
  return [a, b];
}

/** Komut metni makul mü (boş değil, cümle sonu noktalamasıyla bitmiyor, çok uzun değil). */
function valid(k: string): boolean {
  const body = k.replace(/^!\s*/, "");
  return body.length >= 2 && body.length <= 300 && /^[\w.\\/"'~-]/.test(body);
}

/**
 * Satırdaki komutlar:
 * 1. `! komut` — renkli (satır içi kod) ise renk bitene kadar, düz metinse satır `!` ile başlıyorsa
 *    satır sonuna kadar.
 * 2. `$ komut` satırı.
 * 3. Kod bloğunda tek başına duran komut satırı (girintili, bilinen bir araçla başlayan; önceki ve
 *    sonraki satır da komutsa çok satırlı blok sayılır ve atlanır).
 */
export function commandsInLine(
  h: Cell[],
  neighbors: { onceki?: Cell[]; sonraki?: Cell[] } = {},
): FoundCommand[] {
  const found: FoundCommand[] = [];
  const [first, lastCell] = trim(h, 0, h.length);
  if (first >= lastCell) return found;

  for (let i = first; i < lastCell; i++) {
    if (h[i]!.ch !== "!") continue;
    const before = i === 0 ? " " : h[i - 1]!.ch || " ";
    if (before.trim() && !"(\"'“`:".includes(before)) continue;
    if ((h[i + 1]?.ch || " ").trim()) continue;
    const color = h[i]!.fg;
    let j = i + 1;
    if (color) while (j < h.length && h[j]!.fg === color) j++;
    else if (i === first) j = lastCell;
    else continue; // düz metnin ortasındaki "!" komut değildir
    const [a, b] = trim(h, i, j);
    let k = text(h, a, b);
    // Claude Code uzun satırı kendisi kırar: renkli kod satır sonuna dayanıyor ve sonraki satır
    // aynı renkle başlıyorsa komut orada sürer.
    let continued = false;
    const s = neighbors.sonraki;
    if (color && b === lastCell && s) {
      const [hours] = trim(s, 0, s.length);
      let sb = hours;
      while (sb < s.length && s[sb]!.fg === color) sb++;
      if (sb > hours) {
        k += ` ${text(s, ...trim(s, hours, sb))}`;
        continued = true;
      }
    }
    k = k.replace(/[`'"”.,;:)]+$/, "");
    if (valid(k))
      found.push({
        komut: k.replace(/^!\s*/, "! "),
        bas: a,
        son: Math.min(b, a + k.length),
        devam: continued,
      });
    i = j;
  }
  if (found.length) return found;

  const line = text(h, first, lastCell);
  if (/^\$ \S/.test(line)) {
    const k = line.slice(2).trim();
    if (valid(k)) return [{ komut: `! ${k}`, bas: first, son: lastCell }];
  }
  if (first >= 2 && codeLine(line)) {
    const isCommand = (s?: Cell[]) => {
      if (!s) return false;
      const [a, b] = trim(s, 0, s.length);
      return a < b && a >= 2 && codeLine(text(s, a, b));
    };
    if (!isCommand(neighbors.onceki) && !isCommand(neighbors.sonraki) && valid(line))
      return [{ komut: `! ${line}`, bas: first, son: lastCell }];
  }
  return found;
}

function codeLine(s: string): boolean {
  const firstWord = /^([A-Za-z][\w.-]*)(\s|$)/.exec(s)?.[1];
  return !!firstWord && COMMAND_WORDS.has(firstWord.toLowerCase()) && !/[.:?]$/.test(s);
}

// Silme, geri alınamaz git, dışarı gönderim, kurulum, süreç kapatma: tek tık değil, onay ister.
const DANGEROUS = [
  /\b(rm|rmdir|rd|del|erase|format|mkfs|shutdown|taskkill|kill|pkill)\b/i,
  /\b(Remove-Item|Stop-Process|Clear-Content|Clear-RecycleBin|Format-Volume|Set-ExecutionPolicy)\b/i,
  /\bgit\s+(push|reset\s+--hard|clean|checkout\s+--|branch\s+-D|stash\s+(drop|clear)|rebase)\b/i,
  /\b(npm|pnpm|yarn)\s+(publish|unpublish)\b/i,
  /\b(winget|choco|scoop)\s+(install|uninstall|upgrade)\b/i,
  /\bnpm\s+(i|install)\s+(-g|--global)\b/i,
  /\breg\s+(add|delete)\b/i,
  /\b(?:calisma\s+(kapat|teslim)|work\s+(close|land))\b/i,
  /--force\b|\s-rf?\b|\bdrop\b/i,
  /\|\s*(sh|bash|iex|Invoke-Expression)\b/i,
  /(^|[^>])>\s*[^>&\s]/, // dosyanın üzerine yazma
];

export function isDangerous(command: string): boolean {
  return command.includes("\n") || DANGEROUS.some((r) => r.test(command));
}

/**
 * Terminale yazılacak parçalar: önce `!` (Claude Code kabuk kipine geçer), sonra komut, en son
 * Enter ayrı basılır (metinle aynı parçada gelirse yapıştırma sayılıp gönderilmeyebilir).
 */
export function sendParts(command: string): { d: string; delayMs: number }[] {
  const body = command.replace(/^!\s*/, "").replace(/[\r\n]+/g, " ");
  return [
    { d: "!", delayMs: 0 },
    { d: body, delayMs: 150 },
    { d: "\r", delayMs: 600 },
  ];
}

/** xterm (tarayıcı ya da headless) tampon satırının yapısal türü. */
interface BufferLine {
  getCell(x: number):
    | {
        getChars(): string;
        isFgDefault(): boolean;
        getFgColorMode(): number;
        getFgColor(): number;
      }
    | undefined;
}

/** xterm tampon satırını hücrelere çevirir; renk "kip:değer" anahtarıdır. */
export function cells(line: BufferLine | undefined, cols: number): Cell[] {
  const out: Cell[] = [];
  if (!line) return out;
  for (let x = 0; x < cols; x++) {
    const c = line.getCell(x);
    if (!c) break;
    out.push({
      ch: c.getChars(),
      fg: c.isFgDefault() ? "" : `${c.getFgColorMode()}:${c.getFgColor()}`,
    });
  }
  return out;
}

/** Kaydırılmış (isWrapped) ekran satırları birleşmiş tek mantıksal satır. */
export interface LogicalLine {
  cells: Cell[];
  /** İlk ekran satırının tampon indeksi. */
  first: number;
}

/** `bas`..`son` (dahil değil) tampon satırlarını kapsayan mantıksal satırlar. */
export function logicalLines(
  b: {
    length: number;
    getLine(y: number): (BufferLine & { isWrapped: boolean }) | undefined;
  },
  start: number,
  last: number,
  cols: number,
): LogicalLine[] {
  const out: LogicalLine[] = [];
  let y = Math.max(0, start);
  while (y > 0 && b.getLine(y)?.isWrapped) y--;
  for (; y < Math.min(last, b.length); y++) {
    const l = b.getLine(y);
    const h = cells(l, cols);
    const last = out[out.length - 1];
    if (l?.isWrapped && last) last.cells.push(...h);
    else out.push({ cells: h, first: y });
  }
  // son satır sonraki ekran satırlarına kayıyorsa onları da al
  while (y < b.length && b.getLine(y)?.isWrapped && out.length) {
    out[out.length - 1]!.cells.push(...cells(b.getLine(y), cols));
    y++;
  }
  return out;
}
