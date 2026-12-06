"use client";

// Sesli mod uygulama düzeyinde yaşar (kök düzen): sayfa geçişlerinde (Ekip, Teslimler…) oturum, mikrofon
// ve oynatma kesilmez. Telefonda açıkken tüm ekranı yalnız görselleştirici kaplar (sesli-mod-perdesi);
// masaüstünde sohbet sütununda kart, diğer sayfalarda köşede küçük gösterge çıkar. Masaüstü
// uygulamasında durum ve ses düzeyi ana sürece iletilir; pencere odakta değilken mini görselleştirici
// gösterilir, oradan kapatılabilir.
// Giriş yolları (düğme, kısayollar, PageUp) kurulumdaki `ozellikler.sesliMod` bayrağıyla açılır;
// kapalıyken (varsayılan) sohbet kutusunda yerine dikte vardır (components/dictation).
import { AudioLines, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { useVisibleSetup } from "@/components/first-setup";
import { voiceText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { BAND, bandLevels } from "./live-light";
import { useMobileView } from "./mobile-view";
import { VoiceModeOverlay } from "./voice-mode-overlay";
import { useSpeechMode, type SpeechMode } from "./use-speech-mode";

const VoiceModeContext = createContext<SpeechMode | null>(null);
const VoiceFeatureContext = createContext<{ sesliMod: boolean; port: number }>({
  sesliMod: false,
  port: 0,
});

/** Sesli mod girişleri açık mı ve ses ws portu (dikte de aynı portu kullanır). */
export function useVoiceFeatures(): { sesliMod: boolean; port: number } {
  return useContext(VoiceFeatureContext);
}

/** Kurulumdaki `ozellikler.sesliMod` (eski önbellekte alan yoksa kapalı). */
function useVoiceModeFlag(): boolean {
  return useVisibleSetup()?.ozellikler?.sesliMod === true;
}

export function useVoiceMode(): SpeechMode {
  const voice = useContext(VoiceModeContext);
  if (!voice) throw new Error("SesliModSaglayici eksik");
  return voice;
}

/** Electron ön yükleyicisinin (apps/desktop/preload.cjs) verdiği köprü; tarayıcıda yok. */
interface DesktopBridge {
  sesDurumu: (d: { acik: boolean; durum: string; seviye: number; bands: number[] }) => void;
  onSesKapat: (fn: () => void) => () => void;
  /** Eski masaüstü sürümünde yok. */
  onSesAc?: (fn: () => void) => () => void;
  /** PageUp/PageDown sistem kısayolunu kaydet/bırak (yalnız sesli mod açıkken tutulur); eski sürümde yok. */
  sesliKisayol?: (open: boolean) => void;
}

function level(an: AnalyserNode | null, buf: Uint8Array<ArrayBuffer>): number {
  if (!an) return 0;
  an.getByteTimeDomainData(buf);
  let t = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i]! - 128) / 128;
    t += v * v;
  }
  return Math.min(1, Math.sqrt(t / buf.length) * 4);
}

/** Mini küre konuşurken kuşak kuşak açılsın diye frekans bantları da gider (canli-isik ile aynı hesap). */
function bands(an: AnalyserNode | null, target: Float32Array): number[] {
  if (!an) return Array.from({ length: BAND }, () => 0);
  const buf = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
  an.getByteFrequencyData(buf);
  bandLevels(buf, target);
  return Array.from(target, (v) => Math.round(v * 1000) / 1000);
}

/** Masaüstü köprüsü: sesli mod açıkken durum, ses düzeyi ve bantları ~15 Hz iletir (kapalıyken tek "kapalı" mesajı);
 *  mini pencereden ve sistem kısayolundan (PageUp aç, PageDown kapat) gelen istekleri uygular. */
function useDesktopBridge(voice: SpeechMode, active: boolean) {
  const voiceRef = useRef(voice);
  useEffect(() => {
    voiceRef.current = voice;
  });
  const open = voice.durum !== "kapali";
  useEffect(() => {
    const bridge = (window as { workspaceMasaustu?: DesktopBridge }).workspaceMasaustu;
    if (!bridge) return;
    // Sesli mod girişleri kapalıyken PageUp/PageDown başka uygulamalardan çalınmaz.
    bridge.sesliKisayol?.(active);
    if (!active) return;
    const unsubscribeClose = bridge.onSesKapat(() => {
      if (voiceRef.current.durum !== "kapali") voiceRef.current.kapat();
    });
    const unsubscribeOpen = bridge.onSesAc?.(() => {
      if (voiceRef.current.durum === "kapali") voiceRef.current.ac();
    });
    return () => {
      unsubscribeClose();
      unsubscribeOpen?.();
    };
  }, [active]);
  useEffect(() => {
    const bridge = (window as { workspaceMasaustu?: DesktopBridge }).workspaceMasaustu;
    if (!bridge) return;
    if (!open) {
      bridge.sesDurumu({
        acik: false,
        durum: "kapali",
        seviye: 0,
        bands: bands(null, new Float32Array(BAND)),
      });
      return;
    }
    const buf = new Uint8Array(new ArrayBuffer(256));
    const band = new Float32Array(BAND);
    const send = () => {
      const s = voiceRef.current;
      const an =
        s.durum === "konusuyor" ? s.exitAnalysis : s.durum === "dinliyor" ? s.entryAnalysis : null;
      bridge.sesDurumu({
        acik: s.durum !== "kapali",
        durum: s.durum,
        seviye: level(an, buf),
        bands: bands(an, band),
      });
    };
    send();
    const timer = window.setInterval(send, 66);
    return () => window.clearInterval(timer);
  }, [open]);
}

/** Sohbet dışındaki sayfalarda: sesli mod sürüyor göstergesi (sohbete dön, kapat). */
function PageIndicator({ ses: voice }: { ses: SpeechMode }) {
  const path = usePathname();
  if (voice.durum === "kapali" || path === "/") return null;
  const speaking = voice.durum === "konusuyor";
  return (
    <div className="bg-card shadow-card fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-full border py-1.5 pr-1.5 pl-3 text-[13px]">
      <Link href="/" className="flex items-center gap-2" title={voiceText.backToChat}>
        <span className="relative flex size-3 items-center justify-center" aria-hidden>
          <span
            className={cn(
              "bg-brand-strong absolute inset-0 rounded-full opacity-40",
              (speaking || voice.durum === "dinliyor") && "animate-ping",
            )}
          />
          <span className="bg-brand-strong relative size-2.5 rounded-full" />
        </span>
        <AudioLines className="text-muted-foreground size-4" aria-hidden />
        <span>{voiceText.durum[voice.durum] ?? ""}</span>
      </Link>
      <button
        type="button"
        onClick={voice.kapat}
        className="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex size-7 items-center justify-center rounded-full"
        aria-label={voiceText.closeSpeechMode}
        title={voiceText.closeSpeechMode}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

export function VoiceModeProvider({ port, children }: { port: number; children: React.ReactNode }) {
  const voiceMode = useVoiceModeFlag();
  const voice = useSpeechMode(port, voiceMode);
  useDesktopBridge(voice, voiceMode);
  const mobile = useMobileView();
  const feature = useMemo(() => ({ sesliMod: voiceMode, port }), [voiceMode, port]);
  return (
    <VoiceFeatureContext.Provider value={feature}>
      <VoiceModeContext.Provider value={voice}>
        {children}
        {/* Telefonda tüm ekran yalnız görselleştirici; masaüstünde köşe göstergesi (sohbette kart). */}
        {mobile ? <VoiceModeOverlay ses={voice} /> : <PageIndicator ses={voice} />}
      </VoiceModeContext.Provider>
    </VoiceFeatureContext.Provider>
  );
}
