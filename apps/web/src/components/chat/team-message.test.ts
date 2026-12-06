// Ekip mesajı ayrıştırma iki dilde (dil geçişi #142): İngilizce istem Done/Files/Progress/Question yazar,
// eski Türkçe biçim (Bitti/Dosyalar/Ara sonuç/Soru) de tanınmaya devam eder.
import { describe, expect, it } from "vitest";
import { teamMessage } from "./team-message";

describe("teamMessage iki dil", () => {
  it("İngilizce teslim bloğu teslim olarak ayrışır; özet Files'tan önce kesilir", () => {
    const m = teamMessage(
      "[workspace] [#142] Done: rules translated · Files: a.md\nEvidence: npm test → 52 passed\nSelf-score: 5/5 · Gaps: none",
    );
    expect(m.tur).toBe("teslim");
    expect(m.ozet).toBe("rules translated");
  });

  it("Türkçe teslim bloğu aynen ayrışır", () => {
    const m = teamMessage("[workspace] [#1] Bitti: kurallar çevrildi · Dosyalar: a.md\nKanıt: x");
    expect(m.tur).toBe("teslim");
    expect(m.ozet).toBe("kurallar çevrildi");
  });

  it("Progress ve Question başlıkları ara sonuç ve soru olur", () => {
    expect(teamMessage("[workspace] [#2] Progress: step 1 done").tur).toBe("ara");
    expect(teamMessage("[workspace] [#2] Question: which branch?").tur).toBe("soru");
  });
});
