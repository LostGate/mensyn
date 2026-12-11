"use client";

// Konuşma modu kartı (masaüstü): sohbet sütununda, giriş kutusunun hemen üstünde kompakt kart (noktalı
// küre, durum, son söz ve akan cevap, kredi). Telefonda bunun yerine tam ekran perde açılır
// (voice-mode-overlay.tsx; kullanıcı kararı 2026-10-18). Sayfa, sohbet ve terminaller açıkken tamamen kullanılabilir kalır;
// isteğe bağlı "büyüt" düğmesi sohbet sütununu kaplayan büyük görünümü açar.
// Dinlerken mikrofon, konuşurken çalan ses frekanslarına göre hareket eder; düşünürken nabız atar.
import { AudioLines, Captions, CaptionsOff, Maximize2, Mic, Minimize2, X } from "lucide-react";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { number } from "@/lib/language";
import { voiceText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import type { CardPhase } from "../coordinator/card-transition";
import { startLight } from "./live-light";
import { useMobileView } from "./mobile-view";
import type { SpeechStatus, SpeechMode } from "./use-speech-mode";

const label = (d: SpeechStatus): string => (d === "kapali" ? "" : voiceText.durum[d]);

const DOT: Record<SpeechStatus, string> = {
  kapali: "bg-status-idle",
  hazirlaniyor: "bg-status-idle",
  dinliyor: "bg-status-done",
  yaziya: "bg-status-waiting",
  dusunuyor: "bg-accent-purple",
  konusuyor: "bg-brand",
};

const SUBTITLE_KEY = "workspace.ses.altyazi";

const readColor = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "#888888";

/**
 * Noktalı küre (live-light.ts; telefondaki tam ekran perdeyle aynı çizim). Konuşma kartında ve
 * sohbetin sonundaki küçük durum göstergesinde (az noktayla) kullanılır.
 */
export function Visualizer({
  durum: status,
  giris: entry,
  cikis: exit,
  className,
  dot,
  run = true,
}: {
  durum: SpeechStatus;
  giris: AnalyserNode | null;
  cikis: AnalyserNode | null;
  className: string;
  dot?: number;
  /** false iken çizim durur (son kare kalır); kart kayarken tuval her karede yeniden çizilmesin. */
  run?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef({ durum: status, giris: entry, cikis: exit });
  useEffect(() => {
    source.current = { durum: status, giris: entry, cikis: exit };
  }, [status, entry, exit]);
  useEffect(() => {
    if (!canvas.current || !run) return;
    return startLight(canvas.current, {
      durum: () => source.current.durum,
      analysis: () => {
        const k = source.current;
        return k.durum === "konusuyor" ? k.cikis : k.durum === "dinliyor" ? k.giris : null;
      },
      renk: readColor,
      dot,
    });
  }, [dot, run]);
  return <canvas ref={canvas} className={cn("shrink-0", className)} aria-hidden />;
}

/** Masaüstü uygulamasında mı: PageUp/PageDown sistem kısayolu yalnız orada var (apps/desktop/voice-shortcut.cjs). */
const emptySubscriber = () => () => {};
function useSystemShortcut(): boolean {
  return useSyncExternalStore(
    emptySubscriber,
    () =>
      Boolean((window as { workspaceMasaustu?: { onSesAc?: unknown } }).workspaceMasaustu?.onSesAc),
    () => false,
  );
}

export function SpeechLayer({
  ses: live,
  phase,
  cardRef,
}: {
  ses: SpeechMode;
  /** Yazma kutusundaki geçiş (koordinator/card-transition.ts); kapanırken kart son hâliyle içeri kayar. */
  phase: CardPhase;
  cardRef?: RefObject<HTMLDivElement | null>;
}) {
  const mobile = useMobileView();
  const systemShortcut = useSystemShortcut();
  // Son açık hâl (kapanırken gösterilir); render sırasında güncellenir, aynı nesnede durur.
  const [last, setLast] = useState(live);
  if (live.durum !== "kapali" && last !== live) setLast(live);
  const voice = live.durum === "kapali" && phase !== "kapali" ? last : live;
  const closing = phase === "kapaniyor" || live.closing;
  const [subtitle, setSubtitle] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(SUBTITLE_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [large, setLarge] = useState(false);
  // Büyük görünümün yeri: kart yazma kutusunun (relative) içinde durduğu için absolute inset-0 orada
  // kutunun kendisini kaplardı; görünüm sohbet sütununa (data-sohbet-sutunu) taşınır.
  const [column, setColumn] = useState<HTMLElement | null>(null);
  const findColumn = (el: HTMLElement | null) => {
    const target = el ? (el.closest<HTMLElement>("[data-sohbet-sutunu]") ?? document.body) : null;
    if (target !== column) setColumn(target);
  };
  const changeSubtitle = () => {
    setSubtitle((v) => {
      try {
        window.localStorage.setItem(SUBTITLE_KEY, v ? "0" : "1");
      } catch {
        // depolama kapalı
      }
      return !v;
    });
  };

  if (voice.durum === "kapali" || phase === "kapali") {
    if (!live.hata) return null;
    return (
      <div
        role="alert"
        className="bg-card text-foreground shadow-card mb-2 flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm"
      >
        <Mic className="text-status-error size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{live.hata}</span>
        <button
          type="button"
          onClick={live.closeError}
          className="text-muted-foreground hover:text-foreground"
          aria-label={voiceText.kapat}
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  // Telefonda görünüm tam ekran perdede (sesli-mod-saglayici); kart yalnız masaüstünde.
  if (mobile) return null;

  const credit = voice.kredi;
  const remaining = credit ? Math.max(0, credit.limit - credit.kullanilan) : null;
  const lowCredit = !!credit && remaining !== null && remaining < credit.limit * 0.1;
  const button =
    "text-muted-foreground hover:text-foreground hover:bg-card basilir inline-flex size-7 items-center justify-center rounded-md";
  // Altyazı / büyüt (/ kapat): tek parça, sessiz bir düğme grubu. Kartta kapatma yazma kutusundaki
  // ses düğmesinde (ve Esc'te); ayrı bir X yalnız yazma kutusunu örten büyük görünümde durur.
  const buttons = (close: boolean) => (
    <div className="bg-muted/60 flex shrink-0 items-center gap-0.5 rounded-lg p-0.5">
      <button
        type="button"
        onClick={changeSubtitle}
        className={button}
        aria-label={subtitle ? voiceText.closeSubtitle : voiceText.openSubtitle}
        title={subtitle ? voiceText.closeSubtitle : voiceText.openSubtitle}
      >
        {subtitle ? <Captions className="size-3.5" /> : <CaptionsOff className="size-3.5" />}
      </button>
      <button
        type="button"
        onClick={() => setLarge((v) => !v)}
        className={button}
        aria-label={large ? voiceText.shrink : voiceText.buyut}
        title={large ? voiceText.shrink : voiceText.buyut}
      >
        {large ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
      </button>
      {close && (
        <button
          type="button"
          onClick={voice.kapat}
          className={button}
          aria-label={voiceText.closeSpeechMode}
          title={voiceText.closeEsc}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
  // Durum: renkli nokta (dinlerken dışa halka atar) + etiket; düşünürken etiket parıldar.
  const statusLabel = (size: string) => (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-[-0.015em]", size)}>
      <span className="relative inline-flex size-2 shrink-0" aria-hidden>
        {voice.durum === "dinliyor" && (
          <span className="bg-status-done absolute inset-0 animate-ping rounded-full opacity-60" />
        )}
        <span
          className={cn(
            "relative size-2 rounded-full transition-colors duration-(--sure-yuzey)",
            DOT[voice.durum],
          )}
        />
      </span>
      <span
        key={voice.durum}
        className={cn(
          "animate-rozet",
          voice.durum === "dusunuyor" || voice.durum === "yaziya"
            ? "text-shimmer"
            : "text-foreground",
        )}
      >
        {label(voice.durum)}
      </span>
    </span>
  );
  const kbd =
    "bg-muted/70 text-muted-foreground inline-flex h-[18px] items-center rounded px-1.5 font-sans text-[10.5px] font-medium";
  const detail = [
    remaining !== null && voiceText.creditDetail(number(remaining), number(credit!.limit)),
    voice.delay !== null && voiceText.firstVoice(voice.delay),
  ]
    .filter(Boolean)
    .join(" · ");
  const sub = (
    <div
      className="text-subtle-foreground flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px]"
      title={detail || undefined}
    >
      <span className="inline-flex items-center gap-1.5 [@media(pointer:coarse)]:hidden">
        <kbd className={kbd}>Esc</kbd>
        <span>{voiceText.closeKbd}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 [@media(pointer:coarse)]:hidden">
        <kbd className={kbd}>{voiceText.kbdGap}</kbd>
        <span>{voiceText.toggleKbd}</span>
      </span>
      {systemShortcut && (
        <span
          className="inline-flex items-center gap-1.5 [@media(pointer:coarse)]:hidden"
          title={voiceText.whileBehind}
        >
          <kbd className={kbd}>PgUp</kbd>
          <span>{voiceText.openKbd}</span>
          <span aria-hidden>·</span>
          <kbd className={kbd}>PgDn</kbd>
          <span>{voiceText.closeKbd}</span>
        </span>
      )}
      {lowCredit && (
        <span className="text-status-waiting tabular-nums">
          {voiceText.creditDecreased(number(remaining!))}
        </span>
      )}
    </div>
  );

  if (large) {
    // İsteğe bağlı büyük görünüm: yalnızca sohbet sütununu kaplar; terminaller ve menü kullanılabilir.
    const view = (
      <div
        className={cn(
          "bg-background animate-buyu absolute inset-0 z-30 flex flex-col items-center gap-4 overflow-hidden px-6 pt-12 pb-4",
          "transition-[opacity,transform] duration-700 ease-out",
          closing && "scale-[0.97] opacity-0",
        )}
        role="region"
        aria-label={voiceText.speechMode}
      >
        <div className="absolute top-3 right-3">{buttons(true)}</div>
        {/* Küre, durum ve altyazı kalan alanda ortalanır (küre bu alanın yüksekliğine göre küçülür); ipuçları
            akışta en altta durur, üst üste binmez. */}
        <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-[clamp(12px,3cqh,24px)] [container-type:size]">
          <Visualizer
            durum={voice.durum}
            giris={voice.entryAnalysis}
            cikis={voice.exitAnalysis}
            className="size-[min(360px,48cqh,80cqw)]"
          />
          {statusLabel("text-[20px]")}
          {subtitle && (
            <div className="flex min-h-[4.5rem] w-full max-w-xl flex-col items-center gap-2.5 text-center">
              {voice.soz && (
                <p className="text-muted-foreground line-clamp-2 text-[14px] leading-snug">
                  “{voice.soz}”
                </p>
              )}
              {voice.cevap && (
                <p className="text-foreground line-clamp-4 text-[16.5px] leading-[1.6] tracking-[-0.01em] text-pretty">
                  {voice.cevap}
                </p>
              )}
            </div>
          )}
        </div>
        <div className="flex w-full shrink-0 justify-center">{sub}</div>
      </div>
    );
    return (
      <>
        <span ref={findColumn} hidden />
        {column && createPortal(view, column)}
      </>
    );
  }

  // Yazma kutusunun içinde, en üstte: büyük görünümün küçük ölçekli eşi (küre ortada, altında durum,
  // altyazı ve ipuçları). Kart yerini bir kerede alır (sabit kırpma kutusu), içerik kutunun kayan üst
  // kenarıyla birlikte alttan çıkar (--kart-kay); küre kayma bitince çizmeye başlar.
  return (
    <div ref={cardRef} className="overflow-hidden">
      <div
        className={cn(
          "border-border/70 relative mx-1 mb-1.5 flex flex-col items-center gap-2.5 border-b px-4 pt-2.5 pb-3",
          "[translate:0_var(--kart-kay,0px)] [opacity:var(--kart-op,1)]",
          "transition-[translate,opacity] duration-(--sure-yuzey) ease-cekmece [[data-anlik]_&]:transition-none",
        )}
        role="region"
        aria-label={voiceText.speechMode}
        aria-live="polite"
      >
        <div className="absolute top-1 right-1">{buttons(false)}</div>
        <Visualizer
          durum={voice.durum}
          giris={voice.entryAnalysis}
          cikis={voice.exitAnalysis}
          className="size-[112px] max-sm:size-[88px]"
          run={phase === "acik"}
        />
        {statusLabel("text-[15px]")}
        {subtitle && (
          <div className="flex min-h-[3.25rem] w-full max-w-xl flex-col items-center gap-1.5 text-center">
            {voice.soz && (
              <p className="text-muted-foreground line-clamp-1 text-[12.5px] leading-snug">
                “{voice.soz}”
              </p>
            )}
            {voice.cevap && (
              <p className="text-foreground line-clamp-3 text-[14px] leading-[1.55] tracking-[-0.005em] text-pretty">
                {voice.cevap}
              </p>
            )}
          </div>
        )}
        <div className="flex w-full justify-center">{sub}</div>
      </div>
    </div>
  );
}

export function SpeechButton({ ses: voice, className }: { ses: SpeechMode; className?: string }) {
  const open = voice.durum !== "kapali";
  return (
    <button
      type="button"
      onClick={voice.change}
      aria-pressed={open}
      aria-label={open ? voiceText.closeSpeechMode : voiceText.speechMode}
      title={open ? voiceText.closeSpeechModeEsc : voiceText.speechModeShortcut}
      className={cn(
        "basilir inline-flex size-8 items-center justify-center rounded-lg active:scale-[0.92]",
        open
          ? "bg-brand-strong hover:bg-brand text-white"
          : "text-muted-foreground hover:text-foreground hover:bg-muted",
        voice.durum === "dinliyor" && "ses-nabiz",
        className,
      )}
    >
      <AudioLines className="size-[18px]" />
    </button>
  );
}
