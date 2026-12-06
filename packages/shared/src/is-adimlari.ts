// İş adımları (saf): koordinatörün iş mesajındaki "Adımlar:" listesi iş defterine adım olarak girer;
// çalışanın `is ara` ara sonuçları sıradaki adımı, `is teslim` hepsini bitirir. Sohbetteki iş kartı
// (bekliyor / sürüyor / bitti, ilerleme oranı) bu listeyi çizer.

export type TaskStepStatus = "bekliyor" | "suruyor" | "bitti";

export interface TaskStep {
  text: string;
  status: TaskStepStatus;
}

/** Bir işte tutulan en çok adım; fazlası listeyi okunmaz yapar. */
export const MAX_STEPS = 12;
/** Adım metni üst sınırı (kartta tek-iki satır). */
export const MAX_STEP_TEXT = 90;
/** Bundan uzun adım ilk doğal duraktan (parantez, iki nokta, cümle sonu) kısaltılır. */
const STEP_SHORTEN = 70;

// Türkçe ve İngilizce başlık (dil geçişi #142): Adımlar: / Steps:, Yapılacak: / To-do:
const TITLE =
  /^\s*(?:\*\*)?(adımlar|adimlar|steps|yapılacaklar|yapilacaklar|yapılacak|yapilacak|to-?dos?)(?:\*\*)?\s*:\s*(?:\*\*)?\s*$/i;
const ENTRY = /^\s*(?:\d{1,2}[.)]|[-•*])\s+(\S.*)$/;

/** Uzun maddeyi başlığa indirir: ilk doğal durak, yoksa kelime sınırından kırpma. */
export function stepText(raw: string): string {
  let m = raw
    .replace(/\s+/g, " ")
    .replace(/\*\*|`/g, "")
    .trim();
  if (m.length > STEP_SHORTEN) {
    const pause = /\s\(|:\s|;\s|\.\s|\s[—–]\s/.exec(m.slice(24));
    if (pause) m = m.slice(0, 24 + pause.index);
  }
  if (m.length > MAX_STEP_TEXT) {
    const cut = m.slice(0, MAX_STEP_TEXT - 1);
    const gap = cut.lastIndexOf(" ");
    m = `${(gap > 40 ? cut.slice(0, gap) : cut).replace(/[\s,;:.]+$/, "")}…`;
  }
  return m.replace(/[\s,;:]+$/, "");
}

/**
 * Koordinatör mesajındaki adım listesi: "Adımlar:" (ya da "Yapılacak:") satırından sonra gelen
 * numaralı / tireli satırlar. Mesajda ikisi de varsa "Adımlar:" kazanır. Liste yoksa boş döner.
 */
export function stepsExtract(message: string): string[] {
  const lines = message.split(/\r?\n/);
  let selected: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const b = TITLE.exec(lines[i]!);
    if (!b) continue;
    const found: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const s = lines[j]!;
      const m = ENTRY.exec(s);
      if (m) found.push(stepText(m[1]!));
      // Boş satır yalnız ardından madde geliyorsa listeyi bitirmez.
      else if (!s.trim()) {
        if (!ENTRY.test(lines[j + 1] ?? "")) break;
      }
      // Girintili devam satırı maddeye eklenmez ama listeyi de bitirmez.
      else if (!found.length || !/^\s{2,}\S/.test(s)) break;
    }
    const clean = [...new Set(found.filter(Boolean))].slice(0, MAX_STEPS);
    if (!clean.length) continue;
    if (/^(?:ad[ıi]mlar|steps)$/i.test(b[1]!)) return clean;
    if (!selected.length) selected = clean;
  }
  return selected;
}

/** Yeni işin adımları: ilki sürüyor (iş verildi, çalışan başlıyor), gerisi bekliyor. */
export function stepsSetup(texts: readonly string[]): TaskStep[] {
  return texts.map((text, i) => ({ text: text, status: i === 0 ? "suruyor" : "bekliyor" }));
}

/** Devam mesajıyla gelen ek adımlar sona eklenir (aynı metin ikinci kez girmez). */
export function stepsAdd(current: readonly TaskStep[], texts: readonly string[]): TaskStep[] {
  const old = new Set(current.map((a) => a.text));
  const newValue = texts.filter((m) => !old.has(m));
  const list: TaskStep[] = [
    ...current.map((a) => ({ ...a })),
    ...newValue.map((text): TaskStep => ({ text: text, status: "bekliyor" })),
  ].slice(0, MAX_STEPS);
  // Hepsi bitmiş listeye adım eklendiyse ilki sürer.
  if (newValue.length && !list.some((a) => a.status === "suruyor")) {
    const first = list.find((a) => a.status === "bekliyor");
    if (first) first.status = "suruyor";
  }
  return list;
}

/**
 * Ara sonuç: `biten` verilirse o numaraya (1'den) kadar olan adımlar biter, sonraki sürer. Verilmezse
 * süren adım biter ve sıradaki başlar; son adım ara sonuçla bitmez (onu teslim bitirir).
 */
export function stepAdvance(steps: readonly TaskStep[], finished?: number): TaskStep[] {
  if (!steps.length) return [];
  let n: number;
  if (finished !== undefined) n = Math.min(Math.max(0, Math.floor(finished)), steps.length);
  else {
    const ongoing = steps.findIndex((a) => a.status === "suruyor");
    const firstOpen = steps.findIndex((a) => a.status !== "bitti");
    if (firstOpen === -1) return steps.map((a) => ({ ...a }));
    n = Math.min((ongoing === -1 ? firstOpen : ongoing) + 1, steps.length - 1);
  }
  const list = steps.map((a, i): TaskStep => ({
    ...a,
    // Geri alınmaz: daha önce biten adım bitmiş kalır.
    status: i < n || a.status === "bitti" ? "bitti" : "bekliyor",
  }));
  const next = list.find((a) => a.status === "bekliyor");
  if (next) next.status = "suruyor";
  return list;
}

/** Teslim: bütün adımlar biter. */
export function stepsFinish(steps: readonly TaskStep[]): TaskStep[] {
  return steps.map((a) => ({ ...a, status: "bitti" }));
}

export function stepCount(steps: readonly TaskStep[]): { complete: number; total: number } {
  return { complete: steps.filter((a) => a.status === "bitti").length, total: steps.length };
}
