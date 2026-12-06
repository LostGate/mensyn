"use strict";
// Çerçevesiz başlık (2026-12-03, Claude masaüstü uygulaması gibi): Windows'un ayrı başlık şeridi yok;
// kenar çubuğu ve sayfanın üst satırı pencerenin en üstüne çıkar, küçült/büyüt/kapat sağ üstte
// uygulama zemininin renginde durur (titleBarOverlay). Sürükleme bölgesi web tarafında
// (globals.css, data-pencere="cercevesiz"); yükseklik kenar çubuğunun üst satırıyla (h-9) aynı.

/** Pencere düğmeleri şeridinin yüksekliği (px); web'deki --baslik-h ile aynı olmalı. */
const TITLE_HEIGHT = 36;

/**
 * Ek temalar (web lib/theme.ts): zemin --background, simge --foreground-soft (globals.css paletleri).
 * Açık/koyu ve Sistem için tabandaki değerler kullanılır.
 */
const PALETTES = {
  oled: { color: "#000000", symbolColor: "#d6d6d6" },
  gece: { color: "#0f1420", symbolColor: "#d0d7e2" },
  kagit: { color: "#f7f4ee", symbolColor: "#433d35" },
  kontrast: { color: "#000000", symbolColor: "#f2f2f2" },
};

/** Tema seçimi → taban (açık/koyu tema kaynağı); ek temalar bir tabana oturur. */
const THEME_SOURCE = {
  sistem: "system",
  acik: "light",
  koyu: "dark",
  oled: "dark",
  gece: "dark",
  kagit: "light",
  kontrast: "dark",
};

/**
 * Tema renkleri globals.css paletinden: zemin --background, simge --foreground-soft.
 * @param {boolean} dark
 * @param {string} [theme] tema seçimi; ek temada onun paleti
 */
function titleOverlay(dark, theme) {
  const p = Object.hasOwn(PALETTES, theme ?? "") ? PALETTES[theme] : null;
  return {
    color: p ? p.color : dark ? "#191919" : "#ffffff",
    symbolColor: p ? p.symbolColor : dark ? "#dcdcdc" : "#3d3d3d",
    height: TITLE_HEIGHT,
  };
}

/**
 * BrowserWindow seçenekleri. macOS'ta yerel trafik ışıkları kalır (overlay yalnız Windows/Linux).
 * @param {{ platform: string, dark: boolean, theme?: string }} p
 */
function windowFrame({ platform, dark, theme }) {
  if (platform === "darwin") return { titleBarStyle: "hidden" };
  return { titleBarStyle: "hidden", titleBarOverlay: titleOverlay(dark, theme) };
}

module.exports = { TITLE_HEIGHT, THEME_SOURCE, titleOverlay, windowFrame };
