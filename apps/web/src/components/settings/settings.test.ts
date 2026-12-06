// Ayarlar sayfası uçtan uca bağlantı: her kategori kenar listesinde bir kez, iki dilde adı ve başlığı var;
// adresteki bilinmeyen kategori Profil'e düşer.
import { afterEach, describe, expect, it } from "vitest";
import { activeLanguage, setLanguage } from "@/lib/language";
import { settingsText } from "@/lib/strings-settings";
import { SECTION_IDS, sectionFrom, settingsHref } from "./section-ids";
import { NAV } from "./settings-view";

describe("ayarlar kategorileri", () => {
  const onceki = activeLanguage();
  afterEach(() => setLanguage(onceki));

  it("her kategori kenar listesinde tam bir kez", () => {
    const listede = NAV.flatMap((g) => g.items.map((i) => i.id));
    expect([...listede].sort()).toEqual([...SECTION_IDS].sort());
    expect(new Set(listede).size).toBe(listede.length);
  });

  it("her kategorinin iki dilde adı, başlığı ve açıklaması var", () => {
    for (const dil of ["tr", "en"] as const) {
      setLanguage(dil);
      for (const id of SECTION_IDS) {
        const s = settingsText.sections[id];
        expect(s.nav && s.title && s.lead, `${dil}:${id}`).toBeTruthy();
      }
      for (const g of NAV) expect(settingsText.groups[g.group]).toBeTruthy();
    }
  });

  it("adres kategorisi çözülür", () => {
    expect(sectionFrom("team")).toBe("team");
    expect(sectionFrom("yok")).toBe("profile");
    expect(sectionFrom(undefined)).toBe("profile");
    expect(settingsHref("remote")).toBe("/settings?section=remote");
  });
});
