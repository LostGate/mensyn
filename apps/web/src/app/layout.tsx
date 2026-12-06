import type { Metadata, Viewport } from "next";
import { Geist_Mono, Hanken_Grotesk, Source_Serif_4 } from "next/font/google";
import "./globals.css";
import { clientSetupView, terminalPort, type ClientSetupView } from "@workspace/shared";
import { setupLoad } from "@workspace/shared/kurulum-yukle";
import { SetupFirstProvider } from "@/components/first-setup";
import { MobileView } from "@/components/mobile-view";
import { PwaRecord } from "@/components/pwa-register";
import { panelScript } from "@/components/panel-size";
import { VoiceModeProvider } from "@/components/voice/voice-mode-provider";
import { AnswerNotification } from "@/components/answer-notification";
import { ResultNotification } from "@/components/result-notification";
import { VersionRefresher } from "@/components/version-refresher";
import { WorkGate } from "./work-gate";
import { FirstScriptGuarantee } from "./first-script-guard";
import { openingConnections } from "@/lib/splash-screen";
import { texts } from "@/lib/strings";
import { loadServerLanguage } from "@/lib/language-server";
import { languageScript } from "@/lib/language";
import { ICON_VERSION, icon } from "@/lib/icon";
import { windowScript } from "@/lib/window";
import { themeScript } from "@/lib/theme";

// Arayüz yazısı (2026-12-01, Claude görünümü): Hanken Grotesk, başlıklar Source Serif 4; ikisi de
// SIL OFL 1.1, değişken ağırlık (Claude'un 435/520 gibi ara ağırlıkları için). next/font derlemede
// indirip uygulamayla paketler; çalışırken dış istek yok.
const hanken = Hanken_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-hanken" });
const sourceSerif = Source_Serif_4({
  subsets: ["latin", "latin-ext"],
  variable: "--font-source-serif",
});
// Ekip terminalleri (2026-10-10 terminal tasarımı A): Geist Mono, sayfayla önceden yüklenir.
const geistMono = Geist_Mono({ subsets: ["latin", "latin-ext"], variable: "--font-geist-mono" });

// Arayüz dili sunucu ayarıdır (lib/dil.ts): sayfalar her istekte o anki dille çizilir, derlemede
// tek dile donmuş sayfa kalmaz (bulunamadı sayfası dahil).
export const dynamic = "force-dynamic";

export const generateMetadata = (): Metadata => ({
  title: texts.appName,
  description: texts.aciklama,
  // iPhone'da "Ana Ekrana Ekle" ile tam ekran uygulama gibi açılır. Durum çubuğu "default": zemin
  // tema rengini alır, saat ve pil yazısı açık temada koyu, koyu temada açık kalır (black-translucent
  // açık temada beyaz yazıyı okunmaz bırakır). Açılış ekranı her iPhone boyutu ve tema için ayrı.
  appleWebApp: {
    capable: true,
    title: texts.appName,
    statusBarStyle: "default",
    startupImage: openingConnections(ICON_VERSION),
  },
  // ?v: logo değişince tarayıcı ve Electron önbelleğindeki eski simge kullanılmasın (lib/simge.ts).
  icons: { icon: icon("/ikon-192.png"), apple: icon("/apple-touch-icon.png") },
});

// Telefon: cihaz genişliği, çentik/alt çubuk alanı (viewport-fit=cover, boşluklar env(safe-area-*)).
// Kullanıcı yakınlaştırması bilerek kısıtlanmaz (maximumScale/userScalable yok).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android: yazılım klavyesi düzen alanını küçültür (iOS'ta mobile-view.tsx --app-h ile yapar).
  interactiveWidget: "resizes-content",
  // Tarayıcı çubuğu rengi tema seçimine göre <head>'deki #tema-rengi ile (lib/tema.ts) ayarlanır.
};

// Kenar çubuğu daraltma tercihi ve panel genişlikleri ilk boyamadan önce uygulanır
// (sidebar-controls.tsx, panel-size.ts).
const sidebarScript = `try{if(localStorage.getItem("ws-sidebar")==="kapali")document.documentElement.dataset.sidebar="kapali"}catch(e){}`;

const firstScript =
  themeScript + ";" + windowScript + ";" + sidebarScript + ";" + panelScript + ";" + languageScript;

// Ad, unvan ve ekip adları ilk karede doğru çizilsin diye sunucuda okunup gömülür (first-setup.tsx).
// Varsayılan ekip adları arayüz dilinde ("Agent 1" / "Çalışan 1").
function firstSetup(language: "en" | "tr"): ClientSetupView | null {
  try {
    return clientSetupView(setupLoad(), language);
  } catch {
    return null;
  }
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Dil <html lang>'da: istemci metinleri buradan okur (lib/dil.ts aktifDil).
  const language = loadServerLanguage();
  const setup = firstSetup(language);
  return (
    <html
      lang={language}
      className={`${geistMono.variable} ${hanken.variable} ${sourceSerif.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="theme-color" id="tema-rengi" content="#ffffff" />
        {/* Next yalnız mobile-web-app-capable yazar; eski iOS sürümleri ve açılış ekranı bunu ister. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <script dangerouslySetInnerHTML={{ __html: firstScript }} />
      </head>
      <body className="min-h-dvh">
        <FirstScriptGuarantee script={firstScript} />
        {/* Çerçevesiz Electron penceresinde üst sürükleme bandı (globals.css); başka yerde gizli. */}
        <div data-pencere-surukle aria-hidden />
        <MobileView />
        <PwaRecord />
        {/* Arayüz görünürken ekibin işe başlamasına izin verir (açılışta bekleme). */}
        <WorkGate />
        <SetupFirstProvider deger={setup}>
          {/* Sesli mod sayfa geçişlerinde kesilmesin diye uygulama düzeyinde. */}
          <VoiceModeProvider port={terminalPort(Number(process.env.WEB_PORT ?? 4100))}>
            {children}
            <VersionRefresher />
            <ResultNotification />
            <AnswerNotification />
          </VoiceModeProvider>
        </SetupFirstProvider>
      </body>
    </html>
  );
}
