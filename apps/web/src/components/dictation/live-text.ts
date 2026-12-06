// Canlı dikte: konuşma sürerken ara metin yazma kutusunda imlecin yerine akar, her yeni ara sonuç
// aynı bölgeyi değiştirir, kesinleşen metin de oraya yerleşir. Bölgenin dışındaki metin (kullanıcının
// kayıt sırasında yazdıkları dahil) korunur.
import { addDictationText } from "./insert-text";

export interface LiveResult {
  metin: string;
  /** Yeni imleç; kullanıcının imleci bölgenin dışındaysa olduğu yerde (kaydırılmış) kalır. */
  cursor: number;
}

export class LiveDictation {
  /** Bölgenin kutudaki başlangıcı. */
  private bas: number;
  /** Bölgeye son yazılan dizi (kenar boşluklarıyla birlikte). */
  private ek = "";
  /** Bölge kaybolduysa (kullanıcı içine yazdı) önceki metnin bu kadarı yeniden yazılmaz. */
  private skip = 0;
  /** Bölgeye son yazılan dikte metni (birikimli, `atla` uygulanmamış). */
  private lastDictation = "";

  /** Kayıt başında: imleç ya da seçim. Seçim varsa ilk ara sonuç onun yerine geçer. */
  constructor(
    text: string,
    start: number,
    last: number = start,
  ) {
    const b = Math.max(0, Math.min(start, text.length));
    const s = Math.max(b, Math.min(last, text.length));
    this.bas = b;
    this.ek = text.slice(b, s);
  }

  /**
   * Birikimli dikte metnini (ara ya da kesin) bölgeye yazar. `metin` kutunun şu anki değeri,
   * `imlec` kullanıcının şu anki imleci.
   */
  yaz(text: string, dictation: string, cursor: number = text.length): LiveResult {
    let start = this.bas;
    let length = this.ek.length;
    if (text.slice(start, start + length) !== this.ek) {
      // Bölge yer değiştirdi (önüne yazıldı) ya da bozuldu: aynı diziyi en yakın yerde ara.
      const place = this.ek ? nearest(text, this.ek, start) : -1;
      if (place >= 0) start = place;
      else {
        // Kullanıcı bölgenin içine yazdı: oradaki metin onun; dikte imleçten sürer.
        this.skip = this.lastDictation.length;
        start = Math.max(0, Math.min(cursor, text.length));
        length = 0;
      }
    }
    const before = text.slice(0, start);
    const later = text.slice(start + length);
    const newValue = dictation.length >= this.skip ? dictation.slice(this.skip) : dictation;
    const r = addDictationText(before + later, before.length, before.length, newValue);
    const extra = r.metin.slice(before.length, r.metin.length - later.length);
    this.bas = start;
    this.ek = extra;
    this.lastDictation = dictation;
    const diff = extra.length - length;
    let newCursor: number;
    // Dolu bölgenin tam başındaki imleç kullanıcınındır (önüne yazdı); boş bölgede imleç bölgedir.
    if (cursor < start || (cursor === start && length > 0)) newCursor = cursor;
    else if (cursor > start + length) newCursor = cursor + diff;
    else newCursor = r.cursor;
    return { metin: r.metin, cursor: newCursor };
  }
}

function nearest(text: string, needle: string, target: number): number {
  let en = -1;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
    if (en < 0 || Math.abs(i - target) < Math.abs(en - target)) en = i;
  }
  return en;
}
