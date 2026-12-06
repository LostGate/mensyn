/**
 * Hareket dili: CSS'teki `--sure-*` ve `--ease-*` belirteçlerinin JS karşılığı (globals.css).
 * WAAPI (`element.animate`) ve satır içi stil `var()` okuyamadığı yerde bunlar kullanılır;
 * değer değişirse iki yer birlikte değişir (hareket.test.ts eşitliği denetler).
 */
export const DURATION = { fast: 150, orta: 220, surface: 340 } as const;

export const CURVE = {
  /** Giriş ve tepki: güçlü ease-out. */
  cikis: "cubic-bezier(0.165, 0.84, 0.44, 1)",
  /** Ekranda yer değiştirme. */
  transition: "cubic-bezier(0.77, 0, 0.175, 1)",
  /** Çekmece/itme: sayfa, alt sayfa, kart kayması. */
  drawer: "cubic-bezier(0.32, 0.72, 0, 1)",
  /** Karşılama maskotu zıplaması (yalnız onboarding). */
  bounce: "cubic-bezier(0.3, 0.7, 0.4, 1)",
  /** Konfeti savrulması (yalnız onboarding). */
  confetti: "cubic-bezier(0.2, 0.7, 0.3, 1)",
} as const;

/**
 * İlerleme dolgusu: genişlik yerine kırpma ile çizilir (dolgu hep tam genişlikte, sağı kesilir).
 * Genişlik geçişi her karede düzeni yeniden hesaplatır; kırpma yalnız boyar. Uç yuvarlak kalır.
 */
export function paddingCropping(percent: number): string {
  const remaining = Math.min(100, Math.max(0, 100 - percent));
  return `inset(0 ${remaining}% 0 0 round 9999px)`;
}
