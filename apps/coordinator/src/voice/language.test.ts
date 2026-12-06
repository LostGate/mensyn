import { describe, expect, it } from "vitest";
import { isLanguageDrift, languageText, measureLanguage } from "./language";

// İngilizce örnekler: cad-projesi koordinatörünün 2026-10-25/26 sesli cevapları (döküm).
const ENGLISH = [
  "CAD Projesi is open on your screen now. It's the current version, including the Strength tab and the gear pair mode.",
  "Nova is now on it: they'll close the open F1/F2 gaps first, then build F3's internal gear, rack and planetary set.",
  "Yes, that was a slip on my part; I'm sending Nova the same instruction again in Turkish.",
  "The app window has closed, so I'm assuming you closed it; if you want it open again, just say so.",
  "The contract is ready, so I'm handing the F3 interface work to the second worker.",
];

const TURKISH = [
  "Tamamdır efendim, oldu.",
  "Nova'nın ilk adımı bitti; strength hesabındaki Lewis Y artık gerçek tooth profile'dan geliyor ve main'e merge edildi.",
  "F3 iki kolda ilerliyor: Nova internal gear, rack ve planetary set geometrisini yapıyor, Luna da UI tarafını.",
  "Commit attım: `Add task state machine for the review flow`, testler 351/351 geçti.",
  'Commit mesajı "Fix the bug in the parser and add the missing test" oldu, main\'e aldım.',
  "Electron uninstall hatası verdi, calisan4'ün klasöründen açıyorum.",
  "Haklısınız efendim, hata bendeydi.",
  "Pull request is ready dedi, ben de kontrol ettim; sorun yok.",
];

describe("dilOlc", () => {
  it.each(ENGLISH)("İngilizce cevabı yakalar: %s", (m) => {
    expect(measureLanguage(m).english).toBe(true);
  });

  it.each(TURKISH)("Türkçe (İngilizce terimli) cevabı geçer: %s", (m) => {
    expect(measureLanguage(m).english).toBe(false);
  });

  it("kısa metinde karar vermez", () => {
    expect(measureLanguage("OK, done.").english).toBe(false);
    expect(measureLanguage("It is done now.").english).toBe(false);
  });

  it("kod, yol ve bağlantıyı dil saymaz", () => {
    const m = languageText(
      "Bak: `git log --oneline -1` ve C:\\Workspace\\projeler\\cad-projesi ile https://example.com/the/page README.md",
    );
    expect(m).not.toMatch(/git log|Workspace|example|README/);
    expect(
      measureLanguage(
        "Şunu çalıştırdım: ```\nthe build is green and all of the tests pass for this one\n``` sonuç temiz.",
      ).english,
    ).toBe(false);
  });

  it("büyük I içeren İngilizceyi Türkçe harf saymaz", () => {
    const d = measureLanguage("It is ready. If you want, I will open it in the app.");
    expect(d.tr).toBe(0);
    expect(d.english).toBe(true);
  });
});

describe("isLanguageDrift", () => {
  const en = measureLanguage(ENGLISH[0]!);
  const tr = measureLanguage(TURKISH[1]!);

  it("Türkçe konuşulurken İngilizce cevap kaymadır", () => {
    expect(isLanguageDrift(en, "tr")).toBe(true);
  });

  it("İngilizce konuşulunca ya da dil belirsizken İngilizce cevap kayma değildir", () => {
    expect(isLanguageDrift(en, "en")).toBe(false);
    expect(isLanguageDrift(en, null)).toBe(false);
  });

  it("Türkçe cevap hiçbir durumda kayma değildir", () => {
    expect(isLanguageDrift(tr, "tr")).toBe(false);
    expect(isLanguageDrift(tr, "en")).toBe(false);
  });
});
