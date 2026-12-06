// Soru kartının (SoruKarti) metin cevabı → terminal tuş planının girdisi (istemci ve sunucu ortak, saf).
// SoruKarti cevabı "Etiket1, Etiket2, serbest metin" biçimindedir; etiketler seçeneklerle eşlenir
// (uzun etiket önce, içinde virgül olan etiket de doğru eşlensin), kalan metin "Diğer" sayılır.
import type { TeamSurveyQuestion } from "@workspace/db";

export interface SurveyAnswer {
  selected: number[];
  other?: string;
}

export function selectionFromAnswer(question: TeamSurveyQuestion, text: string): SurveyAnswer {
  let remaining = `, ${text.trim()}, `;
  const selected: number[] = [];
  const ordered = question.options
    .map((s, i) => ({ etiket: s.label, i }))
    .sort((a, b) => b.etiket.length - a.etiket.length);
  for (const { etiket: label, i } of ordered) {
    const part = `, ${label}, `;
    const place = remaining.indexOf(part);
    if (place < 0) continue;
    selected.push(i);
    remaining = `${remaining.slice(0, place)}, ${remaining.slice(place + part.length)}`;
  }
  const other = remaining.replace(/^(,\s*)+|(,\s*)+$/g, "").trim();
  selected.sort((a, b) => a - b);
  // Tek seçimde serbest metin seçimin yerini alır (TUI'de "Type something" ayrı seçenektir).
  if (other && !question.multi) return { selected: [], other: other };
  return other ? { selected: selected, other: other } : { selected: selected };
}
