// iPhone açılış ekranı (apple-touch-startup-image): ana ekrandaki simgeye dokununca uygulama
// yüklenene kadar görünen görsel. iOS görseli yalnız cihazın tam piksel boyutuyla eşleşirse kullanır;
// bu yüzden her ekran boyutu ve tema için ayrı bağlantı verilir, görseller /acilis/<ad> rotasında
// istek anında çizilir (depoda onlarca PNG tutulmaz).

/** Dikey iPhone ekranları: CSS genişlik × yükseklik ve piksel oranı. */
export const OPENING_SCREENS = [
  { w: 440, h: 956, oran: 3 }, // 16/17 Pro Max
  { w: 430, h: 932, oran: 3 }, // 14 Pro Max, 15/16 Plus, 15 Pro Max
  { w: 428, h: 926, oran: 3 }, // 12/13 Pro Max, 14 Plus
  { w: 420, h: 912, oran: 3 }, // Air
  { w: 414, h: 896, oran: 3 }, // XS Max, 11 Pro Max
  { w: 414, h: 896, oran: 2 }, // XR, 11
  { w: 402, h: 874, oran: 3 }, // 16 Pro, 17, 17 Pro
  { w: 393, h: 852, oran: 3 }, // 14 Pro, 15, 15 Pro, 16
  { w: 390, h: 844, oran: 3 }, // 12, 13, 14
  { w: 375, h: 812, oran: 3 }, // X, XS, 11 Pro, 12/13 mini
  { w: 375, h: 667, oran: 2 }, // SE
] as const;

export type OpeningTheme = "acik" | "koyu";

/** Zemin, uygulamanın ilk boyamasıyla aynı (globals.css --background): geçişte renk sıçramaz. */
export const OPENING_BACKGROUND: Record<OpeningTheme, string> = {
  acik: "#ffffff",
  koyu: "#191919",
};

export interface OpeningImage {
  /** Piksel boyutu. */
  width: number;
  height: number;
  oran: number;
  theme: OpeningTheme;
}

/** Rota adı: "1170x2532-koyu". */
export function openingName(
  e: { w: number; h: number; oran: number },
  theme: OpeningTheme,
): string {
  return `${e.w * e.oran}x${e.h * e.oran}-${theme}`;
}

/** Rota adını çözer; yalnız listedeki boyutlar kabul edilir (keyfî boyutta görsel çizdirilemez). */
export function resolveOpening(name: string): OpeningImage | null {
  const m = /^(\d{3,4})x(\d{3,4})-(acik|koyu)$/.exec(name);
  if (!m) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  const e = OPENING_SCREENS.find((x) => x.w * x.oran === width && x.h * x.oran === height);
  return e ? { width, height, oran: e.oran, theme: m[3] as OpeningTheme } : null;
}

/** <head> bağlantıları (Next metadata.appleWebApp.startupImage). */
export function openingConnections(version: string): { url: string; media: string }[] {
  return OPENING_SCREENS.flatMap((e) =>
    (["acik", "koyu"] as const).map((theme) => ({
      url: `/acilis/${openingName(e, theme)}?v=${version}`,
      media:
        `(device-width: ${e.w}px) and (device-height: ${e.h}px) and ` +
        `(-webkit-device-pixel-ratio: ${e.oran}) and (orientation: portrait) and ` +
        `(prefers-color-scheme: ${theme === "koyu" ? "dark" : "light"})`,
    })),
  );
}
