"use client";
// Başlıktaki "Kapatacağım" düğmesi ve kapanış penceresi: süren her iş için şimdi kapatırsam ne olur
// ve tek birincil eylem "Kapatacağım". İşlerin ilerlemesi burada gösterilmez (sohbetteki iş paneli).
// Hazırlık arka planda sürer (/api/team/shutdown); panel kapansa da hap ilerlemeyi gösterir, hepsi
// hazır olunca masaüstü bildirimi (telefona sunucu gönderir). `compact`: telefon üst şeridi.
import { useCallback, useEffect, useRef, useState } from "react";
import { Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/status";
import {
  type ProgressData,
  pillText,
  showPreparation,
  preparationOngoing,
  lines,
  upperStatus,
  type Line,
} from "@/lib/task-progress-view";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.kapanis);
const CLOSED_MS = 15_000;
const OPEN_MS = 3_000;

interface NotificationBridge {
  bildir?: (d: { baslik: string; proje: string | null }) => void;
}

function TaskLine({ s }: { s: Line }) {
  return (
    <li data-gidisat-is={s.id} className="flex flex-col gap-1 px-4 py-3">
      <div className="flex min-w-0 items-baseline gap-2 text-[13px]">
        <span className="text-foreground shrink-0 font-medium">{s.ad}</span>
        {s.konu && <span className="text-muted-foreground min-w-0 truncate">{s.konu}</span>}
      </div>
      {s.preparation ? (
        <div
          data-gidisat-hazirlik={s.preparation.ton}
          className="flex min-w-0 gap-2 text-[12px] leading-[18px]"
        >
          <span className="flex h-[18px] shrink-0 items-center">
            <StatusDot tone={s.preparation.ton} pulse={s.preparation.ton === "running"} />
          </span>
          <span className="min-w-0">
            <span className="text-foreground">{s.preparation.metin}</span>
            {s.preparation.ayrinti && (
              <span className="text-muted-foreground"> · {s.preparation.ayrinti}</span>
            )}
          </span>
        </div>
      ) : (
        s.kapat && (
          <div
            data-gidisat-kapat={s.kapat.ton}
            className="flex min-w-0 gap-2 text-[12px] leading-[18px]"
          >
            {/* nokta ilk satırın ortasında (18 px satır) */}
            <span className="flex h-[18px] shrink-0 items-center">
              <StatusDot tone={s.kapat.ton} />
            </span>
            <span className="min-w-0">
              <span className="text-foreground">{s.kapat.metin}</span>
              {s.kapat.ayrinti && (
                <span className="text-muted-foreground"> · {s.kapat.ayrinti}</span>
              )}
            </span>
          </div>
        )
      )}
    </li>
  );
}

export function ShutdownButton({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const [data, setData] = useState<ProgressData | null>(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ref = useRef<HTMLDivElement>(null);
  const previousStage = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/team/progress", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const v = (await res.json()) as ProgressData;
      setData(v);
      setError(false);
      setNow(Date.now());
      // Hazırlık bitti: masaüstü bildirimi (pencere arkadaysa da görünür).
      const a = v.kapanis?.asama ?? null;
      if (previousStage.current === "suruyor" && a === "bitti" && v.kapanis) {
        const ready = v.kapanis.uyeler.filter((u) => u.hazir).length;
        const bridge = (window as { workspaceMasaustu?: NotificationBridge }).workspaceMasaustu;
        bridge?.bildir?.({
          baslik:
            ready === v.kapanis.uyeler.length
              ? t.notification
              : `${t.partly(ready, v.kapanis.uyeler.length)}`,
          proje: null,
        });
      }
      previousStage.current = a;
    } catch {
      setError(true);
    }
  }, []);

  const inProgress = preparationOngoing(data?.kapanis ?? null);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), open || inProgress ? OPEN_MS : CLOSED_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load, open, inProgress]);

  // Hazırlık sürerken geçen saniye.
  useEffect(() => {
    if (!inProgress) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [inProgress]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const request = async (method: "POST" | "DELETE") => {
    setWaiting(true);
    try {
      await fetch("/api/team/shutdown", { method });
      await load();
    } catch {
      setError(true);
    } finally {
      setWaiting(false);
    }
  };

  const pill = pillText(data, now, compact);
  const k = data && showPreparation(data.kapanis, now) ? data.kapanis : null;
  // Telefonda yalnız iş ya da hazırlık varken görünür (üst şerit kalabalıklaşmasın).
  if (compact && (!data || (!data.gidisat.tasks.length && !k))) return null;
  const list = data ? lines(data, now) : [];
  const upper = data ? upperStatus(data) : null;
  const elapsedSeconds = k ? Math.max(0, Math.round((now - k.basladi) / 1000)) : 0;
  const readyNumber = k?.uyeler.filter((u) => u.hazir).length ?? 0;

  return (
    <div ref={ref} className={cn("relative", className)}>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-gidisat-hap={pill.ton}
        className={cn(
          "text-foreground-soft max-w-[320px]",
          compact && "h-10 max-w-[44vw] min-w-0 shrink px-2",
        )}
        onClick={() => setOpen((a) => !a)}
      >
        {pill.ton === "idle" ? (
          <Power className="size-3.5!" aria-hidden />
        ) : (
          <StatusDot tone={pill.ton} pulse={pill.ton === "running" && inProgress} />
        )}
        <span className="truncate tabular-nums">{pill.metin}</span>
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label={t.baslik}
          data-gidisat-panel={k?.asama ?? "gidisat"}
          className={cn(
            "bg-popover border-popover-border shadow-pop animate-buyu absolute z-30 flex w-[420px] flex-col overflow-hidden rounded-xl border",
            compact
              ? "fixed inset-x-3 top-[calc(env(safe-area-inset-top)+3.25rem)] w-auto"
              : "top-full right-0 mt-2 origin-top-right",
          )}
        >
          <div className="flex items-center justify-between gap-4 px-4 pt-3 pb-3">
            <span className="text-[14px] font-semibold">{t.baslik}</span>
            {upper && !k && (
              <span
                data-gidisat-ust={upper.ton}
                className="text-muted-foreground flex items-center gap-2 text-[12px]"
              >
                <StatusDot tone={upper.ton} />
                {upper.metin}
              </span>
            )}
          </div>
          <div className="bg-popover-border h-px" />
          <div className="max-h-[min(520px,60vh)] overflow-y-auto">
            {!data && (
              <p className="text-muted-foreground px-4 py-4 text-[13px]">
                {error ? t.unreachable : t.loading}
              </p>
            )}
            {data && !list.length && !data.gidisat.sahipsizAgir.length && (
              <p data-gidisat-bos className="text-muted-foreground px-4 py-4 text-[13px]">
                {t.bos}
              </p>
            )}
            {list.length > 0 && (
              <ul className="divide-popover-border divide-y">
                {list.map((s) => (
                  <TaskLine key={s.id} s={s} />
                ))}
              </ul>
            )}
            {data && data.gidisat.sahipsizAgir.length > 0 && (
              <div className="border-popover-border flex flex-col gap-1 border-t px-4 py-3">
                <span className="text-muted-foreground text-[12px]">{t.heavyJobTitle}</span>
                {data.gidisat.sahipsizAgir.map((a, i) => (
                  <span key={i} className="text-foreground truncate text-[13px]">
                    {t.heavyJob(a.label, a.sirada)}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="bg-popover-border h-px" />
          <div className="flex flex-col gap-3 px-4 py-3">
            {!k && (
              <p className="text-muted-foreground text-[12px] leading-relaxed">{t.aciklama}</p>
            )}
            {k?.asama === "suruyor" && (
              <p role="status" className="text-foreground text-[13px] font-medium tabular-nums">
                {k.uyeler.length
                  ? t.hazirlaniyor(readyNumber, k.uyeler.length, elapsedSeconds)
                  : t.preparingEmpty(elapsedSeconds)}
              </p>
            )}
            {k?.asama === "bitti" && (
              <div
                role="status"
                data-gidisat-sonuc={readyNumber === k.uyeler.length ? "hazir" : "kismen"}
              >
                <p className="text-foreground text-[13px] font-medium">
                  {readyNumber === k.uyeler.length
                    ? t.allReady
                    : t.partly(readyNumber, k.uyeler.length)}
                </p>
                <p className="text-muted-foreground mt-1 text-[12px] leading-relaxed">
                  {readyNumber === k.uyeler.length ? t.allReadyDescription : t.partlyDescription}
                </p>
              </div>
            )}
            {k?.asama === "vazgecildi" && (
              <p role="status" className="text-muted-foreground text-[13px]">
                {t.givenUp}
              </p>
            )}
            {k?.asama === "hata" && (
              <p role="status" className="text-status-error text-[13px]">
                {k.hata ?? t.unreachable}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {k?.asama === "suruyor" ? (
                <Button
                  variant="outline"
                  size="sm"
                  data-gidisat-vazgec
                  disabled={waiting}
                  onClick={() => void request("DELETE")}
                >
                  {t.giveUp}
                </Button>
              ) : k?.asama === "bitti" ? (
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  {t.tamam}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  data-gidisat-kapat-dugmesi
                  disabled={waiting || !data}
                  onClick={() => void request("POST")}
                >
                  <Power aria-hidden />
                  {t.onayla}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
