// Tema seçimi — sunucu ve istemci ortak; seçiciler components/theme-button.tsx ve Ayarlar > Tema.
// Her tema bir tabana (açık/koyu) oturur: <html data-tema> tabanı, ek temalarda <html data-palet>
// yüzey tonlarını taşır (globals.css). Böylece tabana yazılmış bütün kurallar ek temalarda da geçerli.
export const THEME_KEY = "ws-tema";

export const THEME_IDS = ["sistem", "acik", "koyu", "oled", "gece", "kagit", "kontrast"] as const;
export type ThemeSelection = (typeof THEME_IDS)[number];

/** Tema → taban ve tarayıcı/pencere çubuğu rengi (globals.css --background ile aynı). */
export const THEMES: Record<
  Exclude<ThemeSelection, "sistem">,
  { base: "acik" | "koyu"; bar: string }
> = {
  acik: { base: "acik", bar: "#ffffff" },
  koyu: { base: "koyu", bar: "#191919" },
  oled: { base: "koyu", bar: "#000000" },
  gece: { base: "koyu", bar: "#0f1420" },
  kagit: { base: "acik", bar: "#f7f4ee" },
  kontrast: { base: "koyu", bar: "#000000" },
};

export function isThemeSelection(v: unknown): v is ThemeSelection {
  return typeof v === "string" && (THEME_IDS as readonly string[]).includes(v);
}

/** İlk boyamadan önce çalışır (layout.tsx <head>); window.__temaUygula ile yeniden çağrılır. */
export const themeScript = `(function(){var r=document.documentElement,m=matchMedia("(prefers-color-scheme: dark)"),T=${JSON.stringify(THEMES)};function u(){var t;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}if(t==null)t="koyu";else if(t!=="sistem"&&!T[t])t="sistem";var d=T[t==="sistem"?(m.matches?"koyu":"acik"):t];r.dataset.tema=d.base;if(t!=="sistem"&&t!==d.base)r.dataset.palet=t;else delete r.dataset.palet;r.dataset.temaSecimi=t;var c=document.getElementById("tema-rengi");if(c)c.setAttribute("content",d.bar);try{window.workspaceMasaustu&&window.workspaceMasaustu.temaAyarla&&window.workspaceMasaustu.temaAyarla(t)}catch(e){}}u();m.addEventListener("change",u);window.__temaUygula=u})()`;
