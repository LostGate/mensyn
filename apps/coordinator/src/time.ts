// İstanbul saatine göre takvim yardımcıları (toplantılar, abonelik yenilemeleri).
const TZ = "Europe/Istanbul";

/** İstanbul saatine göre tarih (YYYY-AA-GG), saat ve haftanın günü (1 = pazartesi). */
export function localParts(now: Date): {
  date: string;
  hour: number;
  minute: number;
  weekday: number;
} {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: days.indexOf(p.weekday ?? "") + 1,
  };
}
