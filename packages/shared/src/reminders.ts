// Hatırlatıcılar ve tekrarlayan işler: zaman İstanbul saatiyle (UTC+3, yaz saati yok) konuşulur,
// veritabanında UTC ISO olarak durur.

export const REMINDER_KINDS = ["hatirlatma", "gorev"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const REPEAT_RULES = ["yok", "gunluk", "hafta_ici", "haftalik", "aylik"] as const;
export type RepeatRule = (typeof REPEAT_RULES)[number];

const OFFSET_MS = 3 * 3_600_000;

/** "2026-09-28T10:00" (İstanbul) → UTC ISO. */
export function istanbulToUtc(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) throw new Error(`Geçersiz zaman: ${local} (YYYY-AA-GG SS:DD bekleniyor)`);
  const [, y, mo, d, h, mi] = m.map(Number) as number[];
  return new Date(Date.UTC(y!, mo! - 1, d!, h!, mi!) - OFFSET_MS).toISOString();
}

/** UTC → İstanbul "YYYY-AA-GG SS:DD". */
export function utcToIstanbul(iso: string): string {
  const d = new Date(Date.parse(iso) + OFFSET_MS);
  return d.toISOString().slice(0, 16).replace("T", " ");
}

export interface Repeat {
  rule: RepeatRule;
  /** Haftalıkta gün (1 pazartesi … 7 pazar), aylıkta ayın günü (1–31). */
  day?: number | null;
  /** "SS:DD" İstanbul. */
  time: string;
}

/** Kuralın `after` anından sonraki ilk gerçekleşmesi (UTC ISO); tekrar yoksa null. */
export function nextOccurrence(r: Repeat, after: Date): string | null {
  if (r.rule === "yok") return null;
  const [hh, mm] = r.time.split(":").map(Number) as [number, number];
  const local = new Date(after.getTime() + OFFSET_MS); // UTC alanları = İstanbul yerel
  for (let i = 0; i <= 400; i++) {
    const d = new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i, hh, mm),
    );
    const at = d.getTime() - OFFSET_MS;
    if (at <= after.getTime()) continue;
    const weekday = ((d.getUTCDay() + 6) % 7) + 1; // 1 = pazartesi
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    const ok =
      r.rule === "gunluk" ||
      (r.rule === "hafta_ici" && weekday <= 5) ||
      (r.rule === "haftalik" && weekday === (r.day ?? 1)) ||
      (r.rule === "aylik" && d.getUTCDate() === Math.min(r.day ?? 1, lastDay));
    if (ok) return new Date(at).toISOString();
  }
  return null;
}

export function repeatText(r: Repeat): string {
  const days = ["", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi", "pazar"];
  switch (r.rule) {
    case "gunluk":
      return `her gün ${r.time}`;
    case "hafta_ici":
      return `hafta içi her gün ${r.time}`;
    case "haftalik":
      return `her ${days[r.day ?? 1]} ${r.time}`;
    case "aylik":
      return `her ayın ${r.day ?? 1}'i ${r.time}`;
    default:
      return "bir kez";
  }
}
