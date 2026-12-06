// Kabuk ayarı (2026-11-16): kenar çubuğu ve üst şerit ortak yerleşimde (app/(kabuk)/layout.tsx) bir kez
// kurulur; hangi sayfanın vurgulu, hangi projenin seçili olduğu adresten çıkarılır. Eskiden her sayfa
// bunları AppShell'e kendisi veriyordu; buradaki kurallar o sayfaların verdiğiyle birebir aynıdır.
import { isGeneralCoordinator } from "@workspace/shared";
import { referenceText, texts } from "./strings";
import { fileTab } from "./page-urls";

export type ShellPage = "sohbet" | "toplanti" | "yapilacaklar" | "dosyalar" | "beyin" | "none";

export interface ShellSetting {
  /** Hangi gezinme öğesi vurgulu. */
  current: ShellPage;
  /** Proje satırlarının açacağı sayfa. */
  base: string;
  /** Proje filtresi taşıyan sayfa (kenar çubuğunda seçili proje zemini görünür). */
  projectFilter: boolean;
  /** Telefonda üstteki proje çipleri gösterilmesin. */
  noMobileProjectStrip: boolean;
  /** Telefonda üst şeritte geri düğmesi (ayrıntı sayfaları). */
  back?: { href: string; label: string };
  /** Seçili proje (ham slug; projede olup olmadığına kabuk bakar). */
  proje?: string;
}

const TO_MEETING = {
  href: "/toplanti",
  get label() {
    return texts.upper.toplanti;
  },
};

/**
 * Adresten kabuk ayarı. `sohbetSecimi`: "/" sayfasında `?proje=` yoksa gösterilen proje
 * (sunucu son proje çerezine ve geliş yerine göre seçer; sayfa `SohbetProjesiBildir` ile bildirir).
 */
export function shellSetting(
  path: string,
  q: URLSearchParams,
  chatSelection: string | null = null,
): ShellSetting {
  const base = { base: "/", projectFilter: false, noMobileProjectStrip: false };
  const project = q.get("proje") || undefined;
  if (path === "/") {
    const selected = project ?? chatSelection ?? undefined;
    return {
      ...base,
      current: "sohbet",
      ...(selected && !isGeneralCoordinator(selected) ? { proje: selected } : {}),
    };
  }
  if (path === "/dosyalar") {
    const deliveries = fileTab(q.get("sekme") ?? undefined) === "teslimler";
    return {
      current: "dosyalar",
      base: "/dosyalar",
      projectFilter: deliveries,
      noMobileProjectStrip: true,
      ...(deliveries && project ? { proje: project } : {}),
    };
  }
  if (path === "/durum/arsiv") {
    return {
      ...base,
      current: "none",
      base: "/durum/arsiv",
      projectFilter: true,
      back: TO_MEETING,
      ...(project ? { proje: project } : {}),
    };
  }
  if (path === "/toplanti") return { ...base, current: "toplanti" };
  if (path === "/yapilacaklar") return { ...base, current: "yapilacaklar" };
  if (path === "/beyin") return { ...base, current: "beyin", noMobileProjectStrip: true };
  if (path.startsWith("/ekip/terminal/")) return { ...base, current: "sohbet" };
  if (path.startsWith("/gorev/") || path.startsWith("/onay/")) {
    return { ...base, current: "none", back: TO_MEETING };
  }
  if (path.startsWith("/referanslar/")) {
    return {
      ...base,
      current: "dosyalar",
      back: { href: "/dosyalar?sekme=referanslar", label: referenceText.back },
    };
  }
  return { ...base, current: "none" };
}
