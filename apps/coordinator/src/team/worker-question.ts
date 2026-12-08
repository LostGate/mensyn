// Çalışanın sorusu koordinatöre (2026-12-07): işi koordinatör verdiyse çalışanın sorusu (düz metin,
// AskUserQuestion kartı) kullanıcıya kart açmaz; koordinatöre sistem bildirimi olarak gider
// (farkindalik.ts "calisan_sorusu"). Koordinatör düz metin soruyu SendMessage ile, ekrandaki soru
// kartını `team answer <rol> <cevap>` ile cevaplar; bu komut cevabı Toplantı sayfasının yoluyla
// (/api/meeting/answer) çalışanın terminaline yazar. Saf yardımcılar: bildirim metni, soru kimliği,
// komut satırı cevabının istek gövdesine çevrilmesi.
import type { TeamAction, TeamPending } from "@workspace/db";

const QUESTION_MAX = 1500;
const clip = (s: string, n = QUESTION_MAX) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Aynı soru bir kez bildirilsin: eylem anı + o anki soru metni (çok sorulu kartta her adım ayrı). */
export function questionKey(e: Pick<TeamAction, "time" | "pending">): string {
  const b = e.pending;
  const text =
    b?.kind === "soru"
      ? b.text
      : b?.kind === "anket"
        ? b.questions.map((s) => s.question).join("|")
        : b?.kind === "ekran-anket"
          ? (b.question?.text ?? "review")
          : "";
  return `${e.time}|${text}`;
}

/** Sorunun gövdesi: metin ve (varsa) numaralı seçenekler. */
function questionBody(b: TeamPending | undefined): { lines: string[]; how: string } {
  if (b?.kind === "anket") {
    const lines = b.questions.flatMap((s, i) => [
      `${b.questions.length > 1 ? `Q${i + 1}. ` : ""}${clip(s.question)}${s.multi ? " (multiple choice)" : ""}`,
      ...s.options.map(
        (o, j) => `  ${j + 1}. ${o.label}${o.description ? ` — ${o.description}` : ""}`,
      ),
    ]);
    const several = b.questions.length > 1 ? " (one answer per question, in order)" : "";
    return {
      lines,
      how: `question card on its screen: \`team answer <role> <option no | text>\`${several}`,
    };
  }
  if (b?.kind === "ekran-anket") {
    const q = b.question;
    if (!q)
      return {
        lines: [
          "Review screen of its question card:",
          ...(b.review?.lines ?? []).map((l) => `  ${l}`),
        ],
        how: "question card on its screen: `team answer <role> submit` (or `skip`)",
      };
    return {
      lines: [
        `${clip(q.text)}${q.multi ? " (multiple choice: numbers separated by commas)" : ""}`,
        ...q.options.map(
          (o) => `  ${o.no}. ${o.label}${o.description ? ` — ${o.description}` : ""}`,
        ),
      ],
      how: `question card on its screen: \`team answer <role> <option no${q.otherNo !== null ? " | free text" : ""}>\``,
    };
  }
  return {
    lines: [b?.kind === "soru" ? clip(b.text) : "(question text not readable; check its terminal)"],
    how: "plain-text question: reply with SendMessage to the member",
  };
}

/** Koordinatöre giden bildirim metni (koordinator-session `[System notice …]` başlığını ekler). */
export function questionNotice(o: {
  id: string;
  label: string;
  taskNo?: number;
  pending?: TeamPending;
  user: string;
}): string {
  const { lines, how } = questionBody(o.pending);
  const task = o.taskNo != null ? ` [#${o.taskNo}]` : "";
  return [
    `${o.label} (${o.id})${task} asked a question on the task you gave; ${o.user} was not shown a card. Answer it yourself:`,
    ...lines.map((l) => `> ${l}`),
    `How to answer: ${how.replace("<role>", o.id)}. Ask ${o.user} only if the decision is theirs, then pass the answer on.`,
  ].join("\n");
}

/** /api/meeting/answer gövdesi (rol ve eylem anı dışında). */
export type AnswerBody =
  | { kind: "anket"; answers: { selected: number[]; other?: string }[] | null }
  | {
      kind: "ekran-anket";
      question: string | null;
      answer:
        | { action: "sec"; choice: number[]; other?: string }
        | { action: "gonder" }
        | { action: "atla" };
    };

/** "2", "1,3", "1 3" → [1, 3]; sayı listesi değilse null (serbest metin). */
function numbers(s: string): number[] | null {
  const t = s.trim();
  if (!/^\d+(\s*[,\s]\s*\d+)*$/.test(t)) return null;
  return t.split(/[,\s]+/).map(Number);
}

const SKIP = /^(skip|atla)$/i;
const SUBMIT = /^(submit|gonder|gönder)$/i;

/**
 * `team answer <rol> <cevap…>` → istek gövdesi; uygun değilse hata metni (Error). Seçenek numaraları
 * ekrandaki gibi 1'den başlar.
 */
export function answerBody(pending: TeamPending | undefined, args: string[]): AnswerBody {
  const words = args.map((a) => a.trim()).filter(Boolean);
  if (!words.length) throw new Error("answer is missing");
  if (!pending || pending.kind === "soru")
    throw new Error("this is a plain-text question: reply to the member with SendMessage");
  if (pending.kind === "izin") throw new Error("this is a permission prompt, not a question");
  if (pending.kind === "ekran-anket") {
    const all = words.join(" ");
    if (SKIP.test(all))
      return {
        kind: "ekran-anket",
        question: pending.question?.text ?? null,
        answer: { action: "atla" },
      };
    if (!pending.question) {
      if (SUBMIT.test(all))
        return { kind: "ekran-anket", question: null, answer: { action: "gonder" } };
      throw new Error("the card is on its review screen: answer `submit` or `skip`");
    }
    const n = numbers(all);
    return {
      kind: "ekran-anket",
      question: pending.question.text,
      answer: n ? { action: "sec", choice: n } : { action: "sec", choice: [], other: all },
    };
  }
  if (words.length === 1 && SKIP.test(words[0]!)) return { kind: "anket", answers: null };
  const qs = pending.questions;
  // Tek soruda bütün sözcükler tek cevaptır; çok soruda her argüman bir sorunun cevabı.
  const parts = qs.length === 1 ? [words.join(" ")] : words;
  if (parts.length !== qs.length)
    throw new Error(
      `${qs.length} questions: give one answer per question (quote multi-word answers)`,
    );
  return {
    kind: "anket",
    answers: parts.map((p) => {
      const n = numbers(p);
      return n ? { selected: n.map((x) => x - 1) } : { selected: [], other: p };
    }),
  };
}
