"use client";

// Tema seçimini okuma ve değiştirme (kenar çubuğu düğmesi ve Ayarlar > Tema ortak kullanır).
import { useSyncExternalStore } from "react";
import { THEME_KEY, isThemeSelection, type ThemeSelection } from "./theme";

function readSelection(): ThemeSelection {
  const s = document.documentElement.dataset.temaSecimi;
  return isThemeSelection(s) ? s : "sistem";
}

/** Seçim <html data-tema-secimi> üzerinde durur; değişince (bu ya da başka seçici) yeniden okunur. */
function subscribe(changed: () => void) {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributeFilter: ["data-tema-secimi"] });
  return () => watch.disconnect();
}

export function useThemeSelection(): ThemeSelection {
  return useSyncExternalStore(subscribe, readSelection, () => "koyu" as ThemeSelection);
}

export function selectTheme(t: ThemeSelection) {
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    // gizli pencere: yalnız bu sayfada geçerli
  }
  // Renk geçişi olan yüzlerce öğe tek tek oynamasın: değişim tek karede, titremeden olur.
  const root = document.documentElement;
  root.classList.add("tema-gecisi");
  const apply = (window as { __temaUygula?: () => void }).__temaUygula;
  if (apply) apply();
  else root.dataset.temaSecimi = t;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("tema-gecisi")));
}
