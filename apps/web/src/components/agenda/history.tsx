"use client";

// Gündem > Geçmiş: bugünden kalkan her şey. Tür seçimi (Özetler | Kararlar | Güncellemeler |
// Kapattıklarınız) adreste taşınır (?sekme=); Kararlar ve Güncellemeler mevcut listeleriyle gösterilir.
// Buradaki parçalar: tür şeridi, eski özet kartları ve kapatılan konular ("Geri al").
import Link from "next/link";
import { ArrowUpRight, Undo2 } from "lucide-react";
import { useState } from "react";
import type { LogSummaryRecord, TopicRecord } from "@workspace/shared";
import { DailySummaryCard } from "@/components/meeting/daily-summary";
import { dateTime } from "@/lib/format";
import { agendaTexts } from "@/lib/strings";
import { meetingAddress, type HistoryType } from "@/lib/page-urls";
import { cn } from "@/lib/utils";

const g = agendaTexts;
// "guncellemeler" (Claude Code sürüm notları) ilk genel sürümde gizli (toplanti/page.tsx).
const TYPES: HistoryType[] = ["ozetler", "kararlar", "kapananlar"];

/** Tür şeridi: bağlantı tabanlı; seçili tür adreste durur (geri tuşu ve bildirim bağlantıları çalışır). */
export function HistoryTypes({
  aktif: active,
  numbers,
}: {
  aktif: HistoryType;
  numbers: Partial<Record<HistoryType, number>>;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pt-5 mobil:px-4 mobil:pt-4">
      <nav
        aria-label={g.historySelection}
        className="bg-muted flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg p-1 [scrollbar-width:none]"
      >
        {TYPES.map((type) => (
          <Link
            key={type}
            href={meetingAddress({ sekme: type })}
            scroll={false}
            aria-current={type === active ? "page" : undefined}
            data-gecmis-turu={type}
            className={cn(
              "focus-visible:ring-brand/40 inline-flex h-7 shrink-0 items-center gap-2 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-(--sure-hizli) ease-(--ease-out) outline-none focus-visible:ring-2 active:scale-[0.97] mobil:h-11",
              type === active
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {g.historyTypes[type]}
            {numbers[type] !== undefined && (
              <span className="text-muted-foreground tabular-nums">{numbers[type]}</span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}

const body = "mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 pt-5 pb-10 mobil:px-4 mobil:pt-4";

/** Kayıtlı özet kartları (en yeni başta). Eski kartta "Başlat" kapalıdır; güncel kartta çalışır. */
export function HistorySummaries({ kartlar: cards }: { kartlar: LogSummaryRecord[] }) {
  const [list, setList] = useState(cards);
  const start = (id: string) => (suggestion: string) => {
    fetch("/api/daily-summary", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, suggestion }),
    })
      .then((r) => r.json() as Promise<{ card?: LogSummaryRecord | null }>)
      .then((r) => {
        const card = r.card;
        if (card) setList((l) => l.map((k) => (k.id === card.id ? card : k)));
      })
      .catch(() => null);
  };
  return (
    <div className={body}>
      {list.length ? (
        list.map((k) => <DailySummaryCard key={k.id} oge={k} onStart={start(k.id)} />)
      ) : (
        <p className="text-muted-foreground rounded-xl border border-dashed px-3 py-3 text-[13px] leading-5">
          {g.noSummary}
        </p>
      )}
      <Link
        href="/durum/arsiv"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-brand/40 inline-flex h-8 w-fit items-center gap-1 rounded-lg px-1 text-[13px] font-medium transition-colors duration-(--sure-hizli) ease-(--ease-out) outline-none focus-visible:ring-2 mobil:h-11"
      >
        {g.arsiv}
        <ArrowUpRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}

/** Kullanıcının kapattığı, ertelediği ya da önerilmesini istemediği konular; "Geri al" yeniden gösterir. */
export function Closed({ konular: topics }: { konular: TopicRecord[] }) {
  const [list, setList] = useState(topics);
  const [error, setError] = useState(false);
  const undo = (identity: string) => {
    const previous = list;
    setList((l) => l.filter((k) => k.identity !== identity));
    setError(false);
    fetch("/api/agenda/topic", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "geri-al", id: identity }),
    })
      .then((r) => (r.ok ? null : Promise.reject(new Error())))
      .catch(() => {
        setList(previous);
        setError(true);
      });
  };
  return (
    <div className={body}>
      <p className="text-muted-foreground px-1 text-[13px] leading-5">{g.kapanan.aciklama}</p>
      {error && (
        <p role="alert" className="text-status-error px-1 text-[13px] leading-5">
          {g.not.hata}
        </p>
      )}
      {list.length ? (
        <ul className="flex flex-col gap-2" data-kapananlar>
          {list.map((k) => (
            <li
              key={k.identity}
              className="bg-card flex items-center gap-3 rounded-xl border px-3 py-2"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1 py-1">
                <span className="text-foreground text-[14px] leading-5 text-pretty [overflow-wrap:anywhere]">
                  {k.text}
                </span>
                <span className="text-muted-foreground text-[12px] leading-4">
                  {[
                    k.source,
                    k.status === "ertelendi" && k.end
                      ? g.kapanan.ertelendi(dateTime(k.end))
                      : `${g.kapanan.kapandi} · ${dateTime(k.time)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => undo(k.identity)}
                className="basilir text-foreground hover:bg-muted hover:border-border-strong focus-visible:ring-brand/40 inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium outline-none focus-visible:ring-2 mobil:h-11"
              >
                <Undo2 className="size-3.5" aria-hidden />
                {g.kapanan.undo}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground rounded-xl border border-dashed px-3 py-3 text-[13px] leading-5">
          {g.kapanan.bos}
        </p>
      )}
    </div>
  );
}
