"use client";

// "Arkada ne var" (2026-11-02, F2; pencere 2026-12-03): kenar çubuğunun üst satırında Güncelle
// düğmesiyle aynı dilde hap. Kapalıyken yalnız özet tutar (/api/throttle/jobs, 6 sn; mevcut yük).
// Basınca haptan büyüyen pencere açılır (arkada/background-window.tsx): işler, sahipleri, canlı çıktı.
// Pencere açıkken hap yoklamayı bırakır; veri pencereden akar.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelBirakan, PanelCalisan, PanelSiradaki } from "@workspace/nazik/panel.mjs";
import type { OdakDurumu } from "@workspace/nazik/focus.mjs";
import { lazy, local } from "@/lib/language";
import { texts } from "@/lib/strings";
import { backgroundExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { BackgroundWindow } from "./background/background-window";
import { StatusDot } from "./status";

interface Summary {
  slot: number;
  calisan: PanelCalisan[];
  sirada: PanelSiradaki[];
  birakilan: PanelBirakan[];
  odak: OdakDurumu;
  now: number;
  /** Çalışanların süren arka plan komutu sayısı. */
  komut?: number;
}

const CLOSED_MS = 6_000;

/** "45 sn", "12 dk", "1 sa 5 dk" */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return backgroundExtraText.seconds(seconds);
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return backgroundExtraText.dk(minutes);
  return minutes % 60
    ? backgroundExtraText.hoursMinutes(Math.floor(minutes / 60), minutes % 60)
    : backgroundExtraText.hours(Math.floor(minutes / 60));
}

/** Kare başı süre: "5,4 sn", "14 sn", "1 dk 20 sn" */
export function frameDuration(ms: number): string {
  if (ms >= 60_000) {
    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.round((ms % 60_000) / 1000);
    return seconds
      ? backgroundExtraText.minutesSeconds(minutes, seconds)
      : backgroundExtraText.dk(minutes);
  }
  const fraction = ms < 10_000 ? 1 : 0;
  return backgroundExtraText.seconds(
    (ms / 1000).toLocaleString(local(), {
      minimumFractionDigits: fraction,
      maximumFractionDigits: fraction,
    }),
  );
}

const t = lazy(() => texts.background);

/** Ham komut yerine kullanıcının anlayacağı iş adı ("npx vitest run" → "Uygulamayı deniyor"). */
export function plainTaskName(g: { etiket: string; tur?: string }): string {
  const e = g.etiket.toLowerCase();
  const s = t.plain;
  if (g.tur === "render" || /blender|render|cycles/.test(e)) return s.render;
  if (/ffmpeg|remotion|video/.test(e)) return s.video;
  if (/playwright|screenshot|ekran|cek\.mjs|isaretle/.test(e)) return s.screen;
  if (g.tur === "test" || /vitest|jest|pytest|\btest\b/.test(e)) return s.test;
  if (/\b(build|tsc|typecheck|derle)\b/.test(e)) return s.build;
  if (/\b(npm|pnpm|yarn|pip) (i|install|ci|add)\b/.test(e)) return s.kurulum;
  return s.diger;
}

/** "Deniz'in" (Türkçe iyelik eki) ya da "Deniz's"; kullanıcının kendisi için "Senin" / "Your". */
export function possessive(name: string): string {
  return backgroundExtraText.possessive(name, name === t.you);
}

/** `compact`: telefon üst şeridi; yalnız arkada iş ya da odak varken görünür. */
export function BackgroundSummary({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<Summary | null>(null);
  const [pill, setPill] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = pill !== null;

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/throttle/jobs", { cache: "no-store" });
      if (!res.ok) return;
      setData((await res.json()) as Summary);
    } catch {
      // sunucu yeniden başlıyor olabilir
    }
  }, []);

  // Kapalıyken özet yoklaması; pencere açıkken durur (pencere kendi verisini çeker).
  useEffect(() => {
    if (open) return;
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), CLOSED_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load, open]);

  const close = useCallback(() => {
    setPill(null);
    button.current?.focus({ preventScroll: true });
  }, []);

  if (!data) return null;
  const worker = data.calisan;
  const first = worker[0];
  const number = worker.length + (data.komut ?? 0);
  const empty = !number && !data.sirada.length;
  if (compact && empty && !data.odak.acik && !open) return null;
  const stopped =
    worker.length > 0 && !data.komut && worker.every((g) => g.durum === "duraklatildi");
  const tone = data.odak.acik || stopped ? "waiting" : number ? "running" : "idle";
  const pillRatio = first?.ilerleme?.toplamKare
    ? Math.min(1, first.ilerleme.bitenKare / first.ilerleme.toplamKare)
    : first?.tahminMs && first.sureMs !== undefined
      ? Math.min(0.97, first.sureMs / first.tahminMs)
      : undefined;
  const label = number ? t.pillTask(number) : empty ? t.pillEmpty : t.pillTask(0);

  return (
    <div className={cn("relative", compact ? "min-w-0" : "w-full")}>
      <button
        ref={button}
        type="button"
        data-arkada={tone}
        onClick={(e) => setPill(open ? null : e.currentTarget.getBoundingClientRect())}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${t.baslik}: ${label}`}
        className={cn(
          "basilir transition-soft flex h-9 w-full items-center gap-2.5 rounded-lg border px-2.5 text-left text-[13px] transition-colors",
          "collapsed:w-9 collapsed:justify-center collapsed:px-0",
          "bg-card hover:bg-sidebar-hover",
          open && "bg-sidebar-hover",
          // Telefon üst şeridi: dokunma alanı 44 px kalır, çerçeve ve zemin yok (şeritte kutu gibi durmasın).
          compact && "h-8 w-auto max-w-[44vw] min-w-0 border-transparent bg-transparent px-2",
        )}
      >
        <span className="flex size-[18px] shrink-0 items-center justify-center">
          <StatusDot tone={tone} pulse={tone === "running"} />
        </span>
        <span className="collapsed:hidden flex min-w-0 flex-1 items-center gap-2">
          <span
            className={cn(
              "truncate",
              empty && !data.odak.acik ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {data.odak.acik && !number ? t.pillFocus : label}
          </span>
          {worker.length > 0 && !compact && (
            <span
              className="bg-muted relative h-1 w-10 shrink-0 overflow-hidden rounded-full"
              aria-hidden
            >
              {pillRatio === undefined ? (
                <span
                  className={cn(
                    "absolute inset-y-0 left-0 w-2/5 rounded-full motion-safe:animate-calisma-cizgisi",
                    stopped ? "bg-status-waiting" : "bg-status-running",
                  )}
                />
              ) : (
                <span
                  className={cn(
                    "absolute inset-y-0 left-0 rounded-full",
                    stopped ? "bg-status-waiting" : "bg-status-running",
                  )}
                  style={{ width: `${Math.max(4, pillRatio * 100)}%` }}
                />
              )}
            </span>
          )}
          {data.sirada.length > 0 && (
            <span className="text-muted-foreground ml-auto shrink-0 text-[12px]">
              {t.pillQueued(data.sirada.length)}
            </span>
          )}
        </span>
      </button>
      {open && <BackgroundWindow pill={pill} onClose={close} />}
    </div>
  );
}
