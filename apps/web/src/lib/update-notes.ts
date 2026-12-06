// Güncelle düğmesinin değişiklik listesi (saf): koordinatörün okuduğu Türkçe notlardan ilk birkaçı,
// kalanı ve notu olmayan commit'ler tek "ve N değişiklik daha" satırında.

export const VISIBLE_NOTE = 5;

export interface NoteView {
  maddeler: string[];
  /** Listede gösterilmeyen değişiklik sayısı (fazla notlar + notsuz commit'ler). */
  kalan: number;
}

export function noteView(
  notes: readonly string[] | undefined,
  noNote: number | undefined,
  en = VISIBLE_NOTE,
): NoteView | null {
  const n = notes ?? [];
  const remaining = Math.max(0, n.length - en) + Math.max(0, noNote ?? 0);
  if (!n.length && !remaining) return null;
  return { maddeler: n.slice(0, en), kalan: remaining };
}
