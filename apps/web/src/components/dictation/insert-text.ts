// Dikte metnini yazma kutusunda imlecin yerine ekler: seçim varsa onun yerine geçer, gerekirse
// kenarlara boşluk koyar; cümle ortasına eklenen metnin ilk harfi küçülür ("Merhaba" → "merhaba").

import { local } from "@/lib/language";

export function addDictationText(
  text: string,
  start: number,
  last: number,
  added: string,
): { metin: string; cursor: number } {
  const e = added.trim();
  const b = Math.max(0, Math.min(start, text.length));
  const s = Math.max(b, Math.min(last, text.length));
  if (!e) return { metin: text, cursor: s };
  const before = text.slice(0, b);
  const later = text.slice(s);
  let body = e;
  const previousFull = before.trimEnd();
  // Cümle ortası: önceki karakter cümle sonu değil; kısaltma (ör. "API") bozulmasın diye ikinci harf küçükse.
  if (previousFull && !/[.!?…:\n]$/.test(previousFull) && /^\p{Lu}\p{Ll}/u.test(body)) {
    body = body[0]!.toLocaleLowerCase(local()) + body.slice(1);
  }
  const leftGap = before && !/\s$/.test(before) ? " " : "";
  const rightGap = later && !/^[\s.,;:!?…)\]]/.test(later) ? " " : "";
  const extra = leftGap + body + rightGap;
  return { metin: before + extra + later, cursor: before.length + leftGap.length + body.length };
}
