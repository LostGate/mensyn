"use client";

// Başlık çubuğunun ortasında sistem göstergesi (2026-12-03): sunucu makinesinin (servisler laptopta)
// CPU %, CPU °C, GPU %, GPU °C değerleri, tek satır. Sıcaklık nazik eşiklerinde (uyarı/tehlike) renk
// alır, normalde nötr. Üzerine gelince ya da tıklayınca kart: makine adı, son 60 sn mini grafik, nazik
// slotu. Veri ortak /api/live SSE'sinin "sistem" olayı (2 sn); pencere gizli/küçültülmüşken istenmez,
// sunucu da örneklemeyi durdurur. Ortadaki boşluğa göre tam → kısa → yalnız simge kipine geçer (diğer öğelerle
// çakışmaz). Okunamayan değer "—".
import { Cpu, Gpu, Thermometer } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { liveSubscriber, requestSystem } from "@/lib/live-stream";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { useWindowVisible } from "@/lib/window-visible";
import {
  degree,
  degreeFull,
  chartPath,
  throttleStatus,
  summary,
  temperatureTone,
  selectLayout,
  percent,
  type Mode,
  type Layout,
  type SistemOrnegi,
  type Tone,
} from "@/lib/system-indicator";
import { cn } from "@/lib/utils";
import { plainTaskName } from "./background-summary";

const t = lazy(() => texts.sistem);
const HISTORY_MS = 60_000;
/** Bu süre yeni örnek gelmezse değerler bayat sayılır ve "—" görünür. */
const STALE_MS = 6_000;
const OPENING_MS = 120;
const CLOSING_MS = 180;

const TONE_COLOR: Record<Tone, string> = {
  normal: "",
  uyari: "text-status-waiting",
  tehlike: "text-status-error",
};

function useSystemFlow(open: boolean) {
  const [examples, setExamples] = useState<SistemOrnegi[]>([]);
  /** Bayat sayılan son örneğin zamanı (BAYAT_MS boyunca yenisi gelmedi). */
  const [staleT, setStaleT] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    const add = (newValue: SistemOrnegi[]) =>
      setExamples((old) => {
        const last = newValue[newValue.length - 1]?.t ?? Date.now();
        const combined = [...old.filter((o) => o.t < (newValue[0]?.t ?? Infinity)), ...newValue];
        return combined.filter((o) => last - o.t < HISTORY_MS);
      });
    const decode = (data: string, f: (v: unknown) => void) => {
      try {
        f(JSON.parse(data));
      } catch {
        // bozuk olay yok sayılır
      }
    };
    const b1 = liveSubscriber("sistem-gecmis", (v) => decode(v, (x) => add(x as SistemOrnegi[])));
    const b2 = liveSubscriber("sistem", (v) => decode(v, (x) => add([x as SistemOrnegi])));
    // Ortak /api/live bağlantısı ?sistem=1 ile açılır; gizlenince bırakılır, sunucu örneklemeyi durdurur.
    const b3 = requestSystem();
    return () => {
      b3();
      b2();
      b1();
      // gizlenince eski değer saklanmaz: geri gelince yeni ölçüm gelene dek "—"
      setExamples([]);
    };
  }, [open]);
  const last = examples[examples.length - 1];
  useEffect(() => {
    if (!last) return;
    const z = setTimeout(() => setStaleT(last.t), STALE_MS);
    return () => clearTimeout(z);
  }, [last]);
  return { examples, son: last && last.t === staleT ? undefined : last };
}

/** Değer yuvası: tabular rakam, sabit genişlik, sağa yaslı (değer değişince yazı kaymaz). */
function Value({
  children,
  ton: tone = "normal",
  wide = "w-[3ch]",
}: {
  children: string;
  ton?: Tone;
  wide?: string;
}) {
  return (
    <span
      className={cn(
        "inline-block text-right tabular-nums",
        wide,
        tone !== "normal" && cn(TONE_COLOR[tone], "font-medium"),
      )}
    >
      {children}
    </span>
  );
}

function Chart({
  examples,
  anahtar: key,
  simdi: now,
}: {
  examples: SistemOrnegi[];
  anahtar: "cpu" | "gpu";
  simdi: number;
}) {
  const { line, alan: field } = chartPath(examples, key, now);
  return (
    <svg
      viewBox="0 0 120 28"
      preserveAspectRatio="none"
      className="text-foreground-soft h-8 w-full"
      aria-hidden
    >
      {/* %50 kılavuz çizgisi */}
      <line
        x1="0"
        x2="120"
        y1="14"
        y2="14"
        className="stroke-popover-border"
        strokeDasharray="2 3"
        vectorEffect="non-scaling-stroke"
      />
      <path d={field} fill="currentColor" opacity={0.08} />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Section({
  ad: name,
  alt: sub,
  percentValue,
  c,
  ton: tone,
  examples,
  anahtar: key,
  simdi: now,
}: {
  ad: string;
  alt?: string | null;
  percentValue: number | null | undefined;
  c: number | null | undefined;
  ton: Tone;
  examples: SistemOrnegi[];
  anahtar: "cpu" | "gpu";
  simdi: number;
}) {
  const o = summary(examples, key);
  return (
    <div className="flex flex-col gap-1.5 px-3.5 py-3">
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] font-medium">{name}</span>
        {sub && <span className="text-muted-foreground min-w-0 truncate text-[12px]">{sub}</span>}
        <span className="ml-auto flex items-baseline gap-3 text-[13px] tabular-nums">
          <span>{percent(percentValue)}</span>
          <span
            className={cn(
              "w-[5ch] text-right",
              tone !== "normal" && cn(TONE_COLOR[tone], "font-medium"),
            )}
          >
            {degreeFull(c)}
          </span>
        </span>
      </div>
      <Chart examples={examples} anahtar={key} simdi={now} />
      <div className="text-subtle-foreground flex justify-between text-[11px] tabular-nums">
        <span>{t.last60}</span>
        <span>{t.ozet(o.ort, o.most)}</span>
      </div>
    </div>
  );
}

const MODES: Mode[] = ["tam", "kisa", "simge"];
const BUTTON_CLASS =
  "text-muted-foreground flex h-7 items-center rounded-md px-2 text-[12px] leading-none whitespace-nowrap";

/** Düğmenin içi: tam (CPU/GPU etiketi), kısa (ince ikon) ya da yalnız simge (en kötü sıcaklığın renginde). */
function Content({
  kip: mode,
  son: last,
  cpuTone,
  gpuTone,
  worst,
}: {
  kip: Mode;
  son: SistemOrnegi | undefined;
  cpuTone: Tone;
  gpuTone: Tone;
  worst: Tone;
}) {
  return mode === "simge" ? (
    <Thermometer
      className={cn("size-[15px]", worst !== "normal" && TONE_COLOR[worst])}
      strokeWidth={1.5}
      aria-hidden
    />
  ) : (
    <span className={cn("flex items-center", mode === "tam" ? "gap-2.5" : "gap-2")} aria-hidden>
      <span className="flex items-center gap-0.5">
        {mode === "tam" ? (
          <span className="text-subtle-foreground mr-1 text-[11px] font-medium tracking-[0.04em]">
            {t.cpu}
          </span>
        ) : (
          <Cpu className="text-subtle-foreground mr-0.5 size-3.5" strokeWidth={1.5} />
        )}
        <Value wide="w-[3.8ch]">{percent(last?.cpu)}</Value>
        <Value ton={cpuTone}>{degree(last?.cpuC)}</Value>
      </span>
      {mode === "tam" && <span className="bg-border h-3 w-px" />}
      <span className="flex items-center gap-0.5">
        {mode === "tam" ? (
          <span className="text-subtle-foreground mr-1 text-[11px] font-medium tracking-[0.04em]">
            {t.gpu}
          </span>
        ) : (
          <Gpu className="text-subtle-foreground mr-0.5 size-3.5" strokeWidth={1.5} />
        )}
        <Value wide="w-[3.8ch]">{percent(last?.gpu)}</Value>
        <Value ton={gpuTone}>{degree(last?.gpuC)}</Value>
      </span>
    </span>
  );
}

export function SystemIndicator({ className }: { className?: string }) {
  const visible = useWindowVisible();
  const { examples, son: last } = useSystemFlow(visible);
  const [place, setPlace] = useState<Layout | null>(null);
  const [open, setOpen] = useState(false);
  const [fixed, setFixed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const width = useRef<Partial<Record<Mode, number>>>({});
  const time = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Gizliyken de bir kip çizilir (görünmez): genişliği ölçülsün, yer açılınca hemen dönsün.
  const mode: Mode = place?.kip ?? "simge";

  // Yer seçimi: tercihen pencerenin tam ortası; orası doluysa sol ve sağ öğe grupları arasındaki boşluğun
  // ortası. Sağdaki iç boşluk (pencere düğmeleri payı) yerleşime girmez.
  const measure = useCallback(() => {
    const el = root.current;
    const line = el?.parentElement;
    if (!el || !line) return;
    for (const o of el.querySelectorAll<HTMLElement>("[data-olcu]"))
      if (o.offsetWidth) width.current[o.dataset.olcu as Mode] = o.offsetWidth;
    const r = line.getBoundingClientRect();
    const st = getComputedStyle(line);
    const limit = {
      sol: r.left + parseFloat(st.paddingLeft),
      sag: r.right - parseFloat(st.paddingRight),
    };
    const items = [...line.children]
      .filter((c) => c !== el)
      .map((c) => {
        const b = c.getBoundingClientRect();
        return { sol: b.left, sag: b.right };
      });
    const y = selectLayout(limit, window.innerWidth / 2, items, width.current);
    const newValue = { kip: y.kip, orta: Math.round(y.orta - r.left) };
    setPlace((old) =>
      old && old.kip === newValue.kip && old.orta === newValue.orta ? old : newValue,
    );
  }, []);

  useLayoutEffect(() => {
    const el = root.current;
    const line = el?.parentElement;
    if (!el || !line) return;
    const ro = new ResizeObserver(() => measure());
    const watch = () => {
      ro.disconnect();
      ro.observe(line);
      for (const c of line.children) if (c !== el) ro.observe(c);
      for (const o of el.querySelectorAll("[data-olcu]")) ro.observe(o);
    };
    watch();
    // satıra öğe eklenip çıkınca (güncelleme hapı vb.) yeniden ölç
    const mo = new MutationObserver(() => {
      watch();
      measure();
    });
    mo.observe(line, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [measure]);
  // kip değişince yeni genişlik ölçülür ve yer yeniden hesaplanır (tahmin yerine gerçek ölçü)
  useLayoutEffect(() => {
    measure();
  }, [mode, measure]);

  // Dışarı tıklama ve Escape sabitlenmiş kartı kapatır.
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        setOpen(false);
        setFixed(false);
      }
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setFixed(false);
      }
    };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  useEffect(() => () => clearTimeout(time.current), []);

  const enter = () => {
    clearTimeout(time.current);
    if (!open) time.current = setTimeout(() => setOpen(true), OPENING_MS);
  };
  const exit = () => {
    clearTimeout(time.current);
    if (!fixed) time.current = setTimeout(() => setOpen(false), CLOSING_MS);
  };

  const cpuTone = temperatureTone(last?.cpuC ?? null, last?.esik);
  const gpuTone = temperatureTone(last?.gpuC ?? null, last?.esik);
  const worst: Tone = [cpuTone, gpuTone].includes("tehlike")
    ? "tehlike"
    : [cpuTone, gpuTone].includes("uyari")
      ? "uyari"
      : "normal";
  const aria = `${t.etiket}: ${t.aria(percent(last?.cpu), degreeFull(last?.cpuC), percent(last?.gpu), degreeFull(last?.gpuC))}`;
  const throttle = throttleStatus(last?.nazik, last?.esik, plainTaskName);
  // Grafiğin sağ ucu son örnek (bayat olsa da); örnek yoksa grafik zaten boş.
  const now = examples[examples.length - 1]?.t ?? 0;

  return (
    <div
      ref={root}
      data-sistem-gostergesi
      data-kip={mode}
      data-gizli={place?.kip === null || undefined}
      onPointerEnter={enter}
      onPointerLeave={exit}
      style={{ left: place ? `${place.orta}px` : "50%" }}
      className={cn(
        // transform kendi katmanını açar: kartın sohbet sütununun önünde kalması için kökün z-indisi
        "absolute top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 mobil:hidden",
        (!place || place.kip === null) && "pointer-events-none invisible",
        className,
      )}
    >
      <button
        type="button"
        aria-label={aria}
        aria-expanded={open}
        onClick={() => {
          clearTimeout(time.current);
          if (fixed) {
            setFixed(false);
            setOpen(false);
          } else {
            setFixed(true);
            setOpen(true);
          }
        }}
        className={cn(
          BUTTON_CLASS,
          "basilir transition-soft transition-colors",
          "hover:bg-sidebar-hover hover:text-foreground-soft",
          open && "bg-sidebar-hover text-foreground-soft",
        )}
      >
        <Content kip={mode} son={last} cpuTone={cpuTone} gpuTone={gpuTone} worst={worst} />
      </button>
      {/* Üç kipin görünmez kopyası: genişlikleri her an ölçülür (yazı tipi geç yüklense de doğru kip). */}
      <span
        aria-hidden
        className="pointer-events-none invisible absolute top-0 left-0 flex flex-col"
      >
        {MODES.map((k) => (
          <span key={k} data-olcu={k} className={cn(BUTTON_CLASS, "w-max")}>
            <Content kip={k} son={last} cpuTone={cpuTone} gpuTone={gpuTone} worst={worst} />
          </span>
        ))}
      </span>
      {open && (
        <div
          role="dialog"
          aria-label={t.etiket}
          className="bg-popover border-popover-border shadow-pop animate-buyu absolute top-full left-1/2 z-30 mt-1.5 flex w-[320px] -translate-x-1/2 origin-top flex-col overflow-hidden rounded-xl border [app-region:no-drag]"
        >
          <div className="flex items-center justify-between px-3.5 pt-3 pb-2.5">
            <span className="text-[14px] font-semibold">{last?.makine ?? t.readFailed}</span>
            <span className="text-subtle-foreground flex items-center gap-1.5 text-[12px]">
              <span
                className={cn("size-1.5 rounded-full", last ? "bg-status-done" : "bg-status-idle")}
                aria-hidden
              />
              {t.canli}
            </span>
          </div>
          <div className="bg-popover-border h-px" />
          <Section
            ad={t.cpu}
            alt={last && last.cpuC === null ? t.noTemperature : null}
            percentValue={last?.cpu}
            c={last?.cpuC}
            ton={cpuTone}
            examples={examples}
            anahtar="cpu"
            simdi={now}
          />
          <div className="bg-popover-border mx-3.5 h-px" />
          <Section
            ad={t.gpu}
            alt={last ? (last.gpuAd?.replace(/^NVIDIA\s+(GeForce\s+)?/i, "") ?? t.noGpu) : null}
            percentValue={last?.gpu}
            c={last?.gpuC}
            ton={gpuTone}
            examples={examples}
            anahtar="gpu"
            simdi={now}
          />
          <div className="bg-popover-border h-px" />
          <div className="flex flex-col gap-1 px-3.5 py-3 text-[12px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted-foreground">{t.slot}</span>
              <span className="text-foreground-soft">
                {!last?.nazik
                  ? t.readFailed
                  : last.nazik.sirada
                    ? t.sirada(last.nazik.sirada)
                    : throttle.length
                      ? null
                      : t.slotEmpty}
              </span>
            </div>
            {throttle.map((n, i) => (
              <div key={i} className="flex flex-col gap-0.5">
                <span className="text-foreground truncate">{n.is}</span>
                {n.neden && <span className={cn("text-[12px]", TONE_COLOR[n.ton])}>{n.neden}</span>}
              </div>
            ))}
            {last?.esik.uyari != null && last.esik.tehlike != null && (
              <span className="text-subtle-foreground mt-1 text-[11px]">
                {t.esik(last.esik.uyari, last.esik.tehlike)}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
