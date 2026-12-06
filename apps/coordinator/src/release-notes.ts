// Güncelleme notları: canlı sürüm ile main arasındaki commit'lerin gövdesindeki "Surum-notu:" satırları
// (kullanıcıya Türkçe kısa özet; commit konusu İngilizce kalır). Satırsız commit'ler yalnız sayılır.
// Örnek gövde satırı: "Surum-notu: Yüz kartları sesli modda donmuyor"

export const VERSION_NOTE = "Surum-notu";

const LINE = /^Surum-notu:[ \t]*(\S.*?)[ \t]*$/gim;

/** Gövdelerden (yeniden eskiye) notlar ve notsuz commit sayısı; aynı not bir kez. */
export function versionNotes(bodies: string[]): { notlar: string[]; notsuz: number } {
  const notes: string[] = [];
  let noNote = 0;
  for (const body of bodies) {
    const found = [...body.matchAll(LINE)].map((m) => m[1]!);
    if (!found.length) noNote++;
    for (const n of found) if (!notes.includes(n)) notes.push(n);
  }
  return { notlar: notes, notsuz: noNote };
}

/** `git log --format=%B%x1e` çıktısını commit gövdelerine böler. */
export function separateBodies(output: string): string[] {
  return output
    .split("\x1e")
    .map((g) => g.trim())
    .filter(Boolean);
}
