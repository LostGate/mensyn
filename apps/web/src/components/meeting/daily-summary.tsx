"use client";

// Toplantı > Günlük özet sekmesi (2026-11-17; önce sohbetteydi). Koordinatör (gunluk-ozet.ts) her gün
// seçilen saatte kartı yazar: bugün yapılabilecek 2–3 iş ("Başlat" kuyruğa ekler), kararınızı
// bekleyenler, dün bitenler ve önerilerden başlayan işlerin haftalık payı. Veri /api/daily-summary.
import {
  SIZE_LABEL,
  startStatus,
  type LogSuggestion,
  type LogSummaryRecord,
} from "@workspace/shared";
import { Check, Play, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { clockTime } from "@/lib/format";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { dateExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.sohbet.dailySummary);

/** "2026-11-16" → "16 Kasım Pazartesi". */
export function dateText(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  const g = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dateExtraText.dayMonth(d, dateExtraText.months[m - 1]!, dateExtraText.gunler[g]!);
}

function Section({ baslik: title, children }: { baslik: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-muted-foreground text-[12px] leading-4 font-medium">{title}</h4>
      {children}
    </section>
  );
}

function SuggestionLine({
  oneri: suggestion,
  durum: status,
  onStart,
}: {
  oneri: LogSuggestion;
  durum: { aktif: boolean; neden?: string };
  onStart: () => void;
}) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const z = setTimeout(() => setWaiting(false), 8000);
    return () => clearTimeout(z);
  }, [waiting]);
  const started = suggestion.status === "baslatildi";
  return (
    <li
      data-oneri={suggestion.id}
      className="flex items-center gap-3 rounded-xl border px-3 py-3 mobil:flex-col mobil:items-stretch"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-muted-foreground flex items-center gap-2 text-[12px] leading-4">
          <span className="truncate">{suggestion.projectName}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{SIZE_LABEL[suggestion.magnitude]}</span>
        </span>
        <span className="text-foreground text-[14px] leading-5 font-medium text-pretty">
          {suggestion.title}
        </span>
        <span className="text-foreground-soft text-[13px] leading-5 text-pretty">
          {suggestion.benefit}
        </span>
      </div>
      {started ? (
        <span className="text-foreground-soft inline-flex h-8 shrink-0 items-center gap-2 px-3 text-[13px] font-medium tabular-nums mobil:h-10">
          <Check className="text-status-done size-3.5" aria-hidden />
          {t.inQueue(suggestion.queueNo)}
        </span>
      ) : (
        <button
          type="button"
          disabled={!status.aktif || waiting}
          title={status.aktif ? undefined : status.neden}
          onClick={() => {
            setWaiting(true);
            onStart();
          }}
          className={cn(
            "basilir inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-colors duration-150 ease-(--ease-out) outline-none mobil:h-10",
            "text-foreground hover:bg-muted hover:border-border-strong focus-visible:ring-brand/40 focus-visible:ring-2",
            "disabled:text-muted-foreground disabled:hover:border-border disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
          )}
        >
          <Play className="size-3.5" aria-hidden />
          {waiting ? t.adding : t.start}
        </button>
      )}
    </li>
  );
}

export function DailySummaryCard({
  oge: item,
  onStart,
}: {
  oge: LogSummaryRecord;
  onStart: (suggestionId: string) => void;
}) {
  const o = item.summary;
  const { budget: budget } = o;
  const ratio = budget.used === null ? 0 : Math.min(100, (budget.used / budget.limit) * 100);
  return (
    <article
      data-gunluk-ozet={item.id}
      className="bg-card flex flex-col gap-4 rounded-2xl border p-4 font-sans mobil:p-3"
    >
      <header className="flex items-center gap-3">
        <span className="text-status-waiting inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklch,var(--status-waiting)_14%,transparent)]">
          <Sun className="size-4" aria-hidden />
        </span>
        <h3 className="text-foreground min-w-0 flex-1 truncate text-[14px] leading-5 font-medium">
          {dateText(o.date)}
        </h3>
        <span className="text-muted-foreground shrink-0 text-[12px] tabular-nums">
          {clockTime(item.time)}
        </span>
      </header>

      {(o.suggestions.length > 0 || o.warning) && (
        <Section baslik={t.oneriler}>
          {o.suggestions.length > 0 && (
            <ul className="flex flex-col gap-2">
              {o.suggestions.map((n) => (
                <SuggestionLine
                  key={n.id}
                  oneri={n}
                  durum={startStatus(o, n)}
                  onStart={() => onStart(n.id)}
                />
              ))}
            </ul>
          )}
          {o.warning && <p className="text-muted-foreground text-[13px] leading-5">{o.warning}</p>}
        </Section>
      )}

      {o.pending.length > 0 && (
        <Section baslik={t.bekleyenler}>
          <ul className="flex flex-col gap-2">
            {o.pending.map((b, i) => (
              <li key={i} className="flex gap-2 text-[13px] leading-5">
                <span
                  className="bg-status-waiting my-2 h-1 w-1.5 shrink-0 rounded-full"
                  aria-hidden
                />
                <span className="text-foreground-soft min-w-0 text-pretty">
                  {b.text}{" "}
                  <span className="text-muted-foreground whitespace-nowrap">
                    ·{"\u00a0"}
                    {b.source}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section baslik={t.bitenler}>
        {o.finished.length ? (
          <ul className="flex flex-col gap-2">
            {o.finished.map((b, i) => (
              <li key={i} className="flex gap-2 text-[13px] leading-5">
                <Check className="text-status-done h-5 w-3.5 shrink-0" aria-hidden />
                <span className="text-foreground-soft min-w-0 text-pretty">{b}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-[13px] leading-5">{t.noFinished}</p>
        )}
      </Section>

      <footer className="flex flex-col gap-2 border-t pt-3">
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground min-w-0 flex-1 text-[12px] leading-4 tabular-nums">
            {t.pay(budget.used, budget.limit)}
          </span>
          <span
            className="bg-muted h-1 w-24 shrink-0 overflow-hidden rounded-full"
            role="meter"
            aria-label={t.pay(budget.used, budget.limit)}
            aria-valuemin={0}
            aria-valuemax={budget.limit}
            aria-valuenow={budget.used ?? 0}
          >
            <span
              className={cn(
                "block h-full rounded-full transition-[width] duration-300",
                budget.full ? "bg-status-error" : "bg-status-done",
              )}
              style={{ width: `${ratio}%` }}
            />
          </span>
        </div>
        <p
          className={cn(
            "text-[12px] leading-4",
            budget.full && !o.stale ? "text-status-error" : "text-muted-foreground",
          )}
        >
          {o.stale ? t.eski : budget.full ? t.shareFilled(budget.limit) : t.onlyOnSelect}
        </p>
      </footer>
    </article>
  );
}
