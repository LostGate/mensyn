// Claude Code giriş kutusundaki taslak (2026-12-04, bağlam halkasının kendiliğinden /context'i için).
// Kutu iki düz çizgi arasında "❯ …" satırıdır (Claude Code 2.1.x); soluk (dim) metin Claude Code'un
// önerisi ya da yer tutucusudur, kullanıcının yazdığı taslak sayılmaz. Taslak varken terminale bir şey
// gönderilirse yazılanın sonuna eklenip birlikte gönderilir: o an gönderim yapılmaz.

/** xterm tamponundan gereken kadarı (@xterm/headless IBuffer ile uyumlu). */
export interface DraftBuffer {
  baseY: number;
  getLine(y: number):
    | {
        length: number;
        getCell(x: number): { getChars(): string; isDim(): number | boolean } | undefined;
        translateToString(trimRight?: boolean): string;
      }
    | undefined;
}

const RULE = /^\s*[─━╌┄]{20,}/;
const PROMPT = /^\s*❯/;

/**
 * Görünen ekrandaki giriş kutusunun taslağı: kutu boşsa "", taslak varsa metni; kutu ekranda yoksa
 * (izin istemi, soru kartı, kaydırılmış ekran) null: bilinmiyor, gönderilmez.
 */
export function inputDraft(buf: DraftBuffer, rows: number): string | null {
  const lines: string[] = [];
  for (let i = buf.baseY; i < buf.baseY + rows; i++)
    lines.push(buf.getLine(i)?.translateToString(true) ?? "");
  // En alttaki kutu: üstünde düz çizgi olan "❯" satırı.
  let head = -1;
  for (let i = lines.length - 1; i > 0; i--) {
    if (PROMPT.test(lines[i]!) && RULE.test(lines[i - 1]!)) {
      head = i;
      break;
    }
  }
  if (head < 0) return null;
  let text = "";
  for (let i = head; i < lines.length && (i === head || !RULE.test(lines[i]!)); i++) {
    const line = buf.getLine(buf.baseY + i);
    if (!line) break;
    let skippedMark = i !== head;
    for (let x = 0; x < line.length; x++) {
      const cell = line.getCell(x);
      const ch = cell?.getChars() ?? "";
      if (!ch) continue;
      if (!skippedMark && ch === "❯") {
        skippedMark = true;
        continue;
      }
      // Soluk metin öneri/yer tutucu.
      text += cell!.isDim() ? " " : ch;
    }
    text += "\n";
  }
  return text.replace(/\s+/g, " ").trim();
}
