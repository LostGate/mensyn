// Ayarlar sayfasının kategori kimlikleri (adres: `/settings?section=<id>`). Sunucu sayfası da okur.
export const SECTION_IDS = [
  "profile",
  "identity",
  "language",
  "theme",
  "notifications",
  "shortcuts",
  "team",
  "daily",
  "voice",
  "remote",
  "version",
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export function sectionFrom(value: unknown): SectionId {
  return SECTION_IDS.includes(value as SectionId) ? (value as SectionId) : "profile";
}

/** Ayarlar sayfasının adresi; kısa yollar belli bir kategoriyi açabilir. */
export const settingsHref = (section?: SectionId) =>
  section ? `/settings?section=${section}` : "/settings";
