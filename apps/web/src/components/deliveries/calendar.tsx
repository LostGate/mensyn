"use client";

// Başlığın altındaki teslim göstergesi: GitHub katkı takvimi gibi son haftaların her günü bir kare
// (dolu = o gün teslim var, koyuluk = dosya sayısı) ve sağında iki sayı: bu ayki teslim, son teslim zamanı.
import { useMemo, useState } from "react";
import type { Delivery } from "@/lib/deliveries";
import { local } from "@/lib/language";
import { relativeTime } from "@/lib/format";
import { deliveryText as t } from "@/lib/strings";
import {
  thisMonthCount,
  calendarLevel,
  deliveryCalendar,
  type CalendarDay,
} from "@/lib/delivery-view";
import { cn } from "@/lib/utils";
import { useDeliveryList } from "./delivery-store";

const WEEK = 16;
const FRAME = 9;
const INTERIM = 2;
const STEP = FRAME + INTERIM;

// Boş kare ön plan renginin hafif tonu (iki temada da görünür); dolu kareler marka renginde.
const LEVEL = [
  "bg-[color-mix(in_oklch,var(--foreground)_8%,transparent)]",
  "bg-[color-mix(in_oklch,var(--brand)_32%,transparent)]",
  "bg-[color-mix(in_oklch,var(--brand)_55%,transparent)]",
  "bg-[color-mix(in_oklch,var(--brand)_78%,transparent)]",
  "bg-brand",
] as const;

const monthShort = (d: Date) =>
  new Intl.DateTimeFormat(local(), { month: "short", timeZone: "UTC" }).format(d);
const dayLong = (d: Date) =>
  new Intl.DateTimeFormat(local(), {
    day: "numeric",
    month: "long",
    weekday: "short",
    timeZone: "UTC",
  }).format(d);
const date = (day: string) => new Date(`${day}T00:00:00Z`);

/** Ay etiketleri: ayın ilk Pazartesi'sini taşıyan sütunun üstünde (sığmayan ilk etiket atlanır). */
function monthLabels(week: CalendarDay[][]): { sutun: number; ad: string }[] {
  const out: { sutun: number; ad: string }[] = [];
  week.forEach((s, i) => {
    const month = s[0]!.gun.slice(0, 7);
    if (i > 0 && week[i - 1]![0]!.gun.slice(0, 7) === month) return;
    out.push({ sutun: i, ad: monthShort(date(s[0]!.gun)) });
  });
  return out.filter((e, i) => i === out.length - 1 || out[i + 1]!.sutun - e.sutun >= 3);
}

function NumberCell({ etiket: label, deger: value }: { etiket: string; deger: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="text-[14px] leading-tight font-medium whitespace-nowrap tabular-nums">
        {value}
      </span>
    </div>
  );
}

export function DeliveryCalendar({ first, now }: { first: Delivery[]; now: number }) {
  const files = useDeliveryList(first);
  const week = useMemo(() => deliveryCalendar(files, now, WEEK), [files, now]);
  const months = useMemo(() => monthLabels(week), [week]);
  const today = week.flat().findLast((g) => !g.future)?.gun;
  const [over, setOver] = useState<{ g: CalendarDay; sutun: number; y: number } | null>(null);
  const newest = files.reduce<string | null>(
    (m, f) => (m === null || f.modifiedAt > m ? f.modifiedAt : m),
    null,
  );

  return (
    <div className="flex items-end gap-8 mobil:w-full mobil:justify-between mobil:gap-4">
      <div className="relative" onMouseLeave={() => setOver(null)}>
        <div className="text-subtle-foreground relative mb-1 h-3 text-[11px] leading-3">
          {months.map((a) => (
            <span key={a.sutun} className="absolute top-0" style={{ left: a.sutun * STEP }}>
              {a.ad}
            </span>
          ))}
        </div>
        <div
          role="img"
          aria-label={t.calendar.etiket(WEEK)}
          className="grid grid-flow-col"
          style={{
            gridTemplateRows: `repeat(7, ${FRAME}px)`,
            gridAutoColumns: `${FRAME}px`,
            gap: INTERIM,
          }}
        >
          {week.flat().map((g, i) => (
            <span
              key={g.gun}
              onMouseEnter={() =>
                !g.future && setOver({ g, sutun: Math.floor(i / 7), y: (i % 7) * STEP })
              }
              className={cn(
                "rounded-[2px]",
                g.future ? "bg-transparent" : LEVEL[calendarLevel(g.n)],
                g.gun === today && "ring-foreground/35 ring-1",
              )}
            />
          ))}
        </div>
        {over && (
          <span
            role="tooltip"
            className="bg-foreground text-background pointer-events-none absolute z-30 -translate-y-full rounded-md px-2 py-1 text-xs whitespace-nowrap shadow-sm"
            // Sağ yarıdaki günlerde ipucu sola doğru açılır (sayılarla çakışmaz).
            style={{
              top: over.y + 16 - 6,
              ...(over.sutun >= WEEK / 2
                ? { right: (WEEK - 1 - over.sutun) * STEP }
                : { left: over.sutun * STEP }),
            }}
          >
            <span className="font-medium">{t.calendar.dosya(over.g.n)}</span>
            <span className="opacity-70"> · {dayLong(date(over.g.gun))}</span>
          </span>
        )}
      </div>
      <div className="flex gap-8 pb-px mobil:gap-5">
        <NumberCell
          etiket={t.calendar.thisMonth}
          deger={t.calendar.dosya(thisMonthCount(files, now))}
        />
        <NumberCell etiket={t.calendar.son} deger={newest ? relativeTime(newest, now) : "—"} />
      </div>
    </div>
  );
}
