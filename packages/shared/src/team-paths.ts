// Ekip istemlerinin ve araçların kullandığı ortak yollar — TEK kaynak (2026-10-08).
// İstemlerde `{{profil}}`, `{{gecici}}` ve `{{referanslar}}` yer tutucuları bu fonksiyonla doldurulur;
// yol değişirse yalnız burası değişir. Kök `.env` WORKSPACE_ROOT'tan gelir.
// node:path kullanılmaz: modül web paketine de girer (Windows yolu, ters bölü).

import { placeResolve } from "./yerlesim.mjs";
import { activeSetup } from "./kurulum";

/** Kurulumda profil adı verilmemişse kullanıcının zevk/standart profil dosyası. */
export const DEFAULT_PROFILE_FILE = "kullanici-profili.md";

/**
 * Kullanıcının zevk/standart profili (veri klasöründe): her çalışan işe başlarken okur, retler
 * buraya eklenir. Adı kurulumdan (`yollar.profil`); eski kurulumda geçiş eski adı yazar.
 */
export function profileFile(): string {
  return activeSetup().yollar.profil ?? DEFAULT_PROFILE_FILE;
}

export interface TeamPaths {
  /** `<kök>\veri\<profil>` (kurulum `yollar.profil`) */
  profile: string;
  /** `<kök>\veri\gecici` — taslak, ekran görüntüsü, plan (teslim\ değil). */
  scratch: string;
  /** `<kök>\veri\referanslar` — kullanıcının verdiği örnekler, tarifleriyle (taslak temizliği dokunmaz). */
  references: string;
  /** `<kök>\Raporlar` — büro sürümünde son çıktıların klasörü (Belgeler'de kısayolu olur). */
  reports: string;
  /** `<kök>\veri\beyin` — taşınabilir beyin: kimlik, kurallar, dersler, projeler (BEYIN-NASIL.md). */
  brain: string;
}

export function teamPaths(workspaceRoot: string): TeamPaths {
  const root = workspaceRoot.replace(/[\\/]+$/, "");
  // Eski/yeni klasör adı diskte hangisi varsa (yerlesim.mjs; taşıma öncesi ve sonrası düzen).
  return {
    profile: placeResolve(root, "veri", profileFile()),
    scratch: placeResolve(root, "veri", "gecici"),
    references: placeResolve(root, "veri", "referanslar"),
    reports: `${root}\\Raporlar`,
    brain: placeResolve(root, "veri", "beyin"),
  };
}

/** İstem yer tutucuları (renderPrompt değerleri). */
export function teamPromptValues(workspaceRoot: string): {
  profil: string;
  gecici: string;
  referanslar: string;
  raporlar: string;
} {
  const p = teamPaths(workspaceRoot);
  return { profil: p.profile, gecici: p.scratch, referanslar: p.references, raporlar: p.reports };
}
