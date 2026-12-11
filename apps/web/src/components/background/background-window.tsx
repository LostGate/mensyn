"use client";
// "Arkada ne var" penceresi (2026-12-03): kenar çubuğundaki haptan büyüyen ortalı büyük pencere. Solda
// arkadaki işler (nazik ağır işleri ve çalışanların arka plan komutları: ad, gerçek sahibi, proje,
// durum ve nedeni, geçen süre, geçmişten kalan süre; tahmin uydurulmaz), sırada bekleyenler ve son
// bitenler (geçti/düştü). Sağda seçili işin komutu, PID'i, başlangıcı ve canlı çıktısı; Kopyala, Aç,
// Durdur (onay ister, yalnız o işin süreç ağacını kapatır). Esc ve dışarı tıklama kapatır. Veri
// yalnız pencere açıkken akar (/api/background 2 sn'de bir, çıktı SSE).
import { Check, Copy, ExternalLink, Square, X } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  type BackgroundFinished,
  type BackgroundJob,
  type BackgroundData,
  progressRatio,
  remainingText,
  counter,
  durationText,
  estimateSource,
} from "@/lib/background";
import { lazy, local } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { OutputFlow, sourceQuery } from "./output-stream";

const t = lazy(() => texts.background);
const POLL_MS = 2_000;
const EXIT_MS = 200;

type JobSelection = { tur: "is"; is: BackgroundJob } | { tur: "biten"; is: BackgroundFinished };

const hour = (ms: number) =>
  new Date(ms).toLocaleTimeString(local(), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

/** Durum noktasının rengi (terminal paleti; iki temada da aynı). */
function statusColor(d: BackgroundJob["durum"]): string {
  if (d === "calisiyor") return "bg-status-running";
  if (d === "duraklatildi" || d === "birakti") return "bg-status-waiting";
  if (d === "sessiz") return "bg-status-idle";
  return "bg-transparent ring-1 ring-inset ring-status-idle";
}

const resultColor = (s: BackgroundFinished["sonuc"]) =>
  s === "gecti"
    ? "text-status-done"
    : s === "bitti"
      ? "text-muted-foreground"
      : "text-status-error";

function ownerLine(g: { sahip: BackgroundJob["sahip"]; proje?: string }) {
  return [g.sahip.ad, g.proje].filter(Boolean).join(" · ");
}

/** Sol listede bir satır: nokta, ad, sahip · proje; sağda süre ve altında kalan/neden. */
function TaskLine({
  g,
  now,
  selected,
  onSelect,
}: {
  g: BackgroundJob;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const remaining = remainingText(g, now);
  const ratio = progressRatio(g, now);
  const right =
    g.durum === "sirada" || g.basladi === undefined
      ? undefined
      : counter(Math.max(0, now - g.basladi));
  const sub =
    g.durum === "calisiyor"
      ? (remaining?.metin ?? t.tahminYok)
      : g.durum === "sirada"
        ? g.neden
        : (g.neden ?? t.durum[g.durum]);
  return (
    <button
      type="button"
      data-arkada-satir={g.anahtar}
      aria-current={selected || undefined}
      onClick={onSelect}
      className={cn(
        "group relative flex w-full items-start gap-3 rounded-lg py-2 pr-3 pl-3 text-left transition-colors duration-(--sure-hizli) ease-out outline-none focus-visible:ring-1 focus-visible:ring-ring",
        selected ? "bg-sidebar-hover" : "hover:bg-sidebar-hover/60",
      )}
    >
      {selected && (
        <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-foreground/70" />
      )}
      <span className="flex h-[18px] w-2 shrink-0 items-center">
        <span
          className={cn(
            "size-2 rounded-full",
            statusColor(g.durum),
            g.durum === "calisiyor" && "motion-safe:animate-pulse",
          )}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[13px] leading-[18px] font-medium text-foreground">
          {g.ad}
        </span>
        <span className="truncate text-[12px] leading-4 text-muted-foreground">{ownerLine(g)}</span>
        {ratio !== undefined && (
          <span className="mt-1 h-[3px] overflow-hidden rounded-full bg-muted" aria-hidden>
            <span
              className={cn(
                "block h-full rounded-full transition-[width] duration-(--sure-orta) ease-out",
                g.durum === "duraklatildi" ? "bg-status-waiting" : "bg-status-running",
              )}
              style={{ width: `${Math.max(3, ratio * 100)}%` }}
            />
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 text-right tabular-nums">
        {right && <span className="text-[12px] leading-[18px] text-foreground/80">{right}</span>}
        {sub && (
          <span
            className={cn(
              "max-w-[128px] truncate text-[12px] leading-4",
              remaining?.asti || g.durum === "duraklatildi"
                ? "text-status-waiting"
                : "text-muted-foreground",
            )}
            title={sub}
          >
            {sub}
          </span>
        )}
      </span>
    </button>
  );
}

function FinishedLine({
  g,
  now,
  selected,
  onSelect,
}: {
  g: BackgroundFinished;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-arkada-biten={g.anahtar}
      aria-current={selected || undefined}
      onClick={onSelect}
      className={cn(
        "relative flex w-full items-start gap-3 rounded-lg py-2 pr-3 pl-3 text-left transition-colors duration-(--sure-hizli) ease-out outline-none focus-visible:ring-1 focus-visible:ring-ring",
        selected ? "bg-sidebar-hover" : "hover:bg-sidebar-hover/60",
      )}
    >
      {selected && (
        <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-foreground/70" />
      )}
      <span
        className={cn(
          "flex h-[18px] w-3.5 shrink-0 items-center justify-center",
          resultColor(g.sonuc),
        )}
      >
        {g.sonuc === "gecti" || g.sonuc === "bitti" ? (
          <Check className="size-3.5" strokeWidth={2.5} />
        ) : (
          <X className="size-3.5" strokeWidth={2.5} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] leading-[18px] text-foreground/85">{g.ad}</span>
        <span className="truncate text-[12px] leading-4 text-muted-foreground">{ownerLine(g)}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end text-right text-[12px] leading-[18px] tabular-nums">
        <span
          className={
            g.sonuc === "dustu" || g.sonuc === "hata"
              ? "text-status-error"
              : "text-muted-foreground"
          }
        >
          {t.sonuc[g.sonuc]}
        </span>
        <span className="text-[12px] leading-4 text-muted-foreground">
          {durationText(g.sureMs)} · {t.once(durationText(Math.max(0, now - g.bitti)))}
        </span>
      </span>
    </button>
  );
}

function Section({
  baslik: title,
  sayi: number,
  children,
}: {
  baslik: string;
  sayi?: number;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="flex items-center gap-2 px-3 pt-3 pb-1 text-[12px] font-medium text-muted-foreground">
        {title}
        {number !== undefined && <span className="font-normal tabular-nums">{number}</span>}
      </h3>
      {children}
    </section>
  );
}

/** Sağ panelin üst kısmı: durum, ad, tam komut, PID, başlangıç; Kopyala, Aç, Durdur. */
function Title({
  secim: selection,
  now,
  onStop,
}: {
  secim: JobSelection;
  now: number;
  onStop: (key: string) => Promise<string | null>;
}) {
  const g = selection.is;
  const running = selection.tur === "is";
  const is = running ? (selection.is as BackgroundJob) : null;
  const finished = !running ? (selection.is as BackgroundFinished) : null;
  const [copied, setCopied] = useState(false);
  const [question, setQuestion] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Arka plan komutunun PID'i ve gerçek başlangıcı: seçilince bir kez sorulur (başlık iş başına
  // yeniden kurulur: key).
  const command = is?.cikti?.tur === "komut" ? is.cikti : null;
  const [pid, setPid] = useState<{ pid?: number; baslangic?: number; searching: boolean }>(() => ({
    searching: !!command,
  }));
  useEffect(() => {
    if (!command) return;
    // Süreç araması birkaç saniye sürer (süreç listesi): çıktı akışı bağlantıyı önce alsın diye
    // biraz gecikir; iş değişince istek iptal edilir (tarayıcının sunucu başına bağlantı sınırı).
    const cancel = new AbortController();
    const time = window.setTimeout(() => {
      fetch(`/api/background/process?${sourceQuery(command)}`, {
        cache: "no-store",
        signal: cancel.signal,
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ pid: number; baslangic: number }>) : null))
        .then((j) => setPid({ pid: j?.pid, baslangic: j?.baslangic, searching: false }))
        .catch(() => !cancel.signal.aborted && setPid({ searching: false }));
    }, 800);
    return () => {
      window.clearTimeout(time);
      cancel.abort();
    };
  }, [g.anahtar, command?.rol, command?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const visiblePid = is?.pid ?? pid.pid;
  const started = is
    ? (pid.baslangic ?? is.basladi)
    : finished
      ? finished.bitti - finished.sureMs
      : undefined;
  const remaining = is ? remainingText(is, now) : undefined;
  const source = estimateSource(is ?? {});
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(g.komut);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // pano izni yoksa sessiz
    }
  };
  const stop = async () => {
    setStopping(true);
    const h = await onStop(g.anahtar);
    setStopping(false);
    setQuestion(false);
    setError(h);
  };
  const button =
    "basilir flex h-8 items-center gap-2 rounded-md px-3 text-[12px] text-terminal-soft transition-colors duration-(--sure-hizli) ease-out outline-none hover:bg-white/[0.08] hover:text-terminal-fg focus-visible:ring-1 focus-visible:ring-white/25 disabled:pointer-events-none disabled:opacity-40";
  const statusText = is ? t.durum[is.durum] : t.sonuc[finished!.sonuc];
  return (
    <div className="flex shrink-0 flex-col gap-2 px-4 pt-4 pb-3">
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            "inline-flex h-5 items-center rounded-full px-2 text-[12px] leading-none font-medium",
            is?.durum === "calisiyor" && "bg-terminal-calisiyor/10 text-terminal-calisiyor",
            (is?.durum === "duraklatildi" || is?.durum === "birakti") &&
              "bg-terminal-onay/15 text-terminal-onay",
            (is?.durum === "sirada" || is?.durum === "sessiz") &&
              "bg-white/[0.07] text-terminal-soft",
            finished?.sonuc === "gecti" && "bg-terminal-bitti/15 text-terminal-bitti",
            finished?.sonuc === "bitti" && "bg-white/[0.07] text-terminal-soft",
            (finished?.sonuc === "dustu" || finished?.sonuc === "hata") &&
              "bg-terminal-hata/15 text-terminal-hata",
          )}
        >
          {statusText}
        </span>
        <span className="min-w-0 truncate text-[14px] font-medium text-terminal-fg">{g.ad}</span>
        <span className="min-w-0 truncate text-[12px] text-terminal-muted">· {ownerLine(g)}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <button type="button" onClick={copy} title={t.copyHint} className={button}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? t.copied : t.copy}
          </button>
          <a
            href={g.cikti ? `/api/background/output?${sourceQuery(g.cikti)}&raw=1` : undefined}
            target="_blank"
            rel="noreferrer"
            title={t.openHint}
            aria-disabled={!g.cikti}
            className={cn(button, !g.cikti && "pointer-events-none opacity-40")}
          >
            <ExternalLink className="size-3.5" />
            {t.ac}
          </a>
          {is && (
            <span className="relative">
              <button
                type="button"
                data-arkada-durdur
                onClick={() => setQuestion((s) => !s)}
                disabled={stopping}
                className={cn(
                  button,
                  "hover:bg-terminal-hata/15 hover:text-terminal-hata",
                  question && "bg-terminal-hata/15 text-terminal-hata",
                )}
              >
                <Square className="size-3 fill-current" />
                {stopping ? t.stopping : t.durdur}
              </button>
              {question && (
                <div
                  role="alertdialog"
                  data-durdur-soru
                  className="animate-buyu absolute top-full right-0 z-10 mt-2 flex w-[300px] origin-top-right flex-col gap-2 rounded-lg bg-terminal-raised p-3 text-[13px] leading-[18px] text-terminal-fg shadow-[0_12px_32px_rgb(0_0_0/0.45)] ring-1 ring-white/[0.08] ring-inset"
                >
                  <p className="font-medium">{t.stopQuestion}</p>
                  <p className="text-terminal-muted">
                    {t.stopDetail(
                      g.sahip.ad,
                      is.basladi !== undefined && is.durum !== "sirada"
                        ? durationText(now - is.basladi)
                        : "",
                      visiblePid,
                    )}
                  </p>
                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setQuestion(false)} className={button}>
                      {t.giveUp}
                    </button>
                    <button
                      type="button"
                      data-durdur-onay
                      onClick={() => void stop()}
                      className="basilir h-8 rounded-md bg-terminal-hata/85 px-3 text-[12px] font-medium text-white transition-colors duration-(--sure-hizli) hover:bg-terminal-hata"
                    >
                      {t.stopApproval}
                    </button>
                  </div>
                </div>
              )}
            </span>
          )}
        </span>
      </div>
      <code
        title={g.komut}
        className="line-clamp-2 font-(family-name:--font-geist-mono) text-[12px] leading-[18px] break-all text-terminal-soft select-all"
      >
        {g.komut}
      </code>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-terminal-muted tabular-nums">
        <span>
          {t.pid}{" "}
          <span className="text-terminal-soft">
            {visiblePid ??
              (pid.searching ? t.pidSearching : is?.durum === "sirada" ? "—" : t.noPid)}
          </span>
        </span>
        {started !== undefined && (
          <span>
            {t.basladi} <span className="text-terminal-soft">{hour(started)}</span>
          </span>
        )}
        {is && is.basladi !== undefined && is.durum !== "sirada" && (
          <span>
            {t.elapsed} <span className="text-terminal-soft">{counter(now - is.basladi)}</span>
          </span>
        )}
        {is && (is.durum === "calisiyor" || is.durum === "duraklatildi") && (
          <span className={remaining?.asti ? "text-terminal-onay" : undefined}>
            {remaining ? remaining.metin : t.tahminYok}
            {remaining && source ? ` · ${source}` : ""}
          </span>
        )}
        {finished && finished.kod !== null && finished.kod !== 0 && (
          <span>{t.kod(finished.kod)}</span>
        )}
        {error && <span className="text-terminal-hata">{`${t.stopFailed}: ${error}`}</span>}
      </div>
    </div>
  );
}

/** "Ben test ediyorum" anahtarı: render'lar duraklar, yeni ağır iş başlamaz (30 dk). */
function FocusKey({
  odak: focus,
  onChange,
}: {
  odak: BackgroundData["odak"];
  onChange: (openUp: boolean) => void;
}) {
  const end = focus.bitis
    ? new Date(focus.bitis).toLocaleTimeString(local(), { hour: "2-digit", minute: "2-digit" })
    : "";
  const description = focus.acik
    ? t.focusOpen(durationText(focus.kalanMs ?? 0), end)
    : t.focusClosed;
  return (
    <label
      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[13px]"
      title={description}
    >
      <span className={focus.acik ? "text-status-waiting" : "text-muted-foreground"}>
        {focus.acik ? `${t.odak} · ${durationText(focus.kalanMs ?? 0)}` : t.odak}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={focus.acik}
        aria-label={t.odak}
        onClick={() => onChange(!focus.acik)}
        className={cn(
          "basilir relative h-5 w-9 shrink-0 rounded-full transition-colors duration-(--sure-orta)",
          focus.acik ? "bg-ring" : "bg-status-idle",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-(--sure-orta) ease-out",
            focus.acik && "translate-x-4",
          )}
        />
      </button>
    </label>
  );
}

/** Pencerenin haptan büyüme değişkenleri (saf): CSS boyu min(1200, w-48) × min(760, h-48), ortada. */
export function pillOrigin(
  pill: { left: number; top: number; width: number; height: number } | null,
  w: number,
  h: number,
): CSSProperties {
  if (!pill) return {};
  const pw = Math.min(1200, w - 48);
  const ph = Math.min(760, h - 48);
  return {
    "--hap-x": `${Math.round(pill.left + pill.width / 2 - w / 2)}px`,
    "--hap-y": `${Math.round(pill.top + pill.height / 2 - h / 2)}px`,
    "--hap-sx": String(Math.max(0.05, +(pill.width / pw).toFixed(3))),
    "--hap-sy": String(Math.max(0.03, +(pill.height / ph).toFixed(3))),
  } as CSSProperties;
}

export function BackgroundWindow({
  pill,
  onClose,
}: {
  /** Hapın ekrandaki yeri (pencere ondan büyür, kapanırken ona döner). */
  pill: DOMRect | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<BackgroundData | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [selected, setSelected] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  // Haptan büyüme: pencere ekranın ortasında, boyu CSS'tekiyle aynı formülle; merkezinden hapın
  // merkezine kayma ve hapın boyuna küçülme (açılışta bir kez).
  const [origin] = useState<CSSProperties>(() =>
    pillOrigin(pill, window.innerWidth, window.innerHeight),
  );

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/background", { cache: "no-store" });
      if (r.ok) setData((await r.json()) as BackgroundData);
    } catch {
      // sunucu yeniden başlıyor olabilir
    }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const id = window.setInterval(() => void load(), POLL_MS);
    const seconds = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      window.clearInterval(seconds);
    };
  }, [load]);

  const close = useCallback(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return onClose();
    setClosing(true);
    window.setTimeout(onClose, EXIT_MS);
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [close]);

  // Durdurulan iş listeden hemen düşer (kayıt bir sonraki ekip turunda kendiliğinden düşer).
  const [stopped, setStopped] = useState<ReadonlySet<string>>(new Set());
  const stop = useCallback(
    async (key: string) => {
      try {
        const r = await fetch("/api/background/stop", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key }),
        });
        const j = (await r.json()) as { error?: string };
        if (r.ok) setStopped((d) => new Set(d).add(key));
        await load();
        return r.ok ? null : (j.error ?? String(r.status));
      } catch (e) {
        return (e as Error).message;
      }
    },
    [load],
  );

  const focusChange = async (openUp: boolean) => {
    try {
      await fetch("/api/throttle/focus", { method: openUp ? "POST" : "DELETE" });
    } finally {
      await load();
    }
  };

  const tasks = (data?.isler ?? []).filter((g) => !stopped.has(g.anahtar));
  const running = tasks.filter((g) => g.durum !== "sirada");
  const queued = tasks.filter((g) => g.durum === "sirada");
  const finished = data?.biten ?? [];
  const selection: JobSelection | null = (() => {
    const i = tasks.find((g) => g.anahtar === selected);
    if (i) return { tur: "is", is: i };
    const b = finished.find((g) => g.anahtar === selected);
    if (b) return { tur: "biten", is: b };
    return running[0]
      ? { tur: "is", is: running[0] }
      : queued[0]
        ? { tur: "is", is: queued[0] }
        : finished[0]
          ? { tur: "biten", is: finished[0] }
          : null;
  })();
  // Seçili iş listeden düşerse (bitti, kaydı dönmedi) ilk işe geçilir.
  const selectedKey = selection?.is.anahtar ?? null;

  const worker = tasks.filter((g) => g.durum === "calisiyor").length;
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-6" data-arkada-penceresi>
      <div
        aria-hidden
        onPointerDown={close}
        data-kapaniyor={closing ? "" : undefined}
        className="kart-perde animate-ortu absolute inset-0 bg-black/40"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.baslik}
        data-kapaniyor={closing ? "" : undefined}
        style={origin}
        className="hap-buyu relative flex h-[min(760px,calc(100vh-48px))] w-[min(1200px,calc(100vw-48px))] flex-col overflow-hidden rounded-xl bg-popover shadow-pop ring-1 ring-popover-border"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-popover-border py-3 pr-3 pl-4">
          <h2 className="text-[15px] font-semibold">{t.baslik}</h2>
          <span className="text-[12px] text-muted-foreground tabular-nums">
            {data ? t.ozet(worker, queued.length) : ""}
            {data ? ` · ${t.slot(data.slot)}` : ""}
          </span>
          {data && (
            <span className="ml-auto">
              <FocusKey odak={data.odak} onChange={(openUp) => void focusChange(openUp)} />
            </span>
          )}
          <button
            type="button"
            onClick={close}
            aria-label={t.kapat}
            title={t.kapat}
            className="basilir ml-1 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--sure-hizli) ease-out hover:bg-sidebar-hover hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>
        <div className="flex min-h-0 flex-1">
          <nav className="flex w-[340px] shrink-0 flex-col overflow-y-auto overscroll-contain border-r border-popover-border px-2 pb-3">
            {running.length + queued.length === 0 && data && (
              <div className="flex flex-col gap-1 px-3 pt-5 pb-2">
                <span className="text-[14px] font-medium">{t.bos}</span>
                <span className="text-[13px] leading-[18px] text-muted-foreground">
                  {t.emptyDescription}
                </span>
              </div>
            )}
            {running.length > 0 && (
              <Section baslik={t.section.simdi} sayi={running.length}>
                {running.map((g) => (
                  <TaskLine
                    key={g.anahtar}
                    g={g}
                    now={now}
                    selected={g.anahtar === selectedKey}
                    onSelect={() => setSelected(g.anahtar)}
                  />
                ))}
              </Section>
            )}
            {queued.length > 0 && (
              <Section baslik={t.section.sirada} sayi={queued.length}>
                {queued.map((g) => (
                  <TaskLine
                    key={g.anahtar}
                    g={g}
                    now={now}
                    selected={g.anahtar === selectedKey}
                    onSelect={() => setSelected(g.anahtar)}
                  />
                ))}
              </Section>
            )}
            {finished.length > 0 && (
              <Section baslik={t.section.biten}>
                {finished.map((g) => (
                  <FinishedLine
                    key={g.anahtar}
                    g={g}
                    now={now}
                    selected={g.anahtar === selectedKey}
                    onSelect={() => setSelected(g.anahtar)}
                  />
                ))}
              </Section>
            )}
          </nav>
          <div className="flex min-w-0 flex-1 p-3">
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-terminal-bg shadow-(--terminal-golge) ring-1 ring-white/[0.06] ring-inset">
              {selection ? (
                <>
                  <Title
                    key={`b:${selection.is.anahtar}`}
                    secim={selection}
                    now={now}
                    onStop={stop}
                  />
                  <div className="h-px shrink-0 bg-white/[0.06]" />
                  <OutputFlow
                    key={`c:${selection.is.anahtar}`}
                    kaynak={selection.is.cikti}
                    canli={selection.tur === "is" && selection.is.durum === "calisiyor"}
                    bos={
                      selection.tur === "is" && selection.is.durum === "sirada"
                        ? t.queuedOutput
                        : selection.is.cikti
                          ? t.outputWaiting
                          : t.noOutput
                    }
                  />
                </>
              ) : (
                <div className="grid flex-1 place-items-center px-6 text-center text-[13px] text-terminal-muted">
                  {data ? t.emptyRight : ""}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
