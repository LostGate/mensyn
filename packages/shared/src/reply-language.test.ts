import { describe, expect, it } from "vitest";
import { detectLanguage, replyLanguageLine, resolveReplyLanguage } from "./reply-language";

describe("detectLanguage", () => {
  it.each([
    "ni",
    "Olur",
    "eklet birde şu butonu",
    "darboğaz geçtimi şimdi",
    "darbogaz gectimi simdi", // Türkçe harfsiz
    "koordinator neden ingilizce cevap veriyo",
    "tamam bakiyorum",
    "şunu düzelt",
    "rapor ne durumda?",
    "Workspace'i güncelle ve testleri çalıştır",
    "PR'ı merge etme, önce bana göster",
    "bunu `npm test` ile dene",
    "evet",
    "hayir yapma",
    "olmadı tekrar dene",
  ])("Türkçe: %s", (text) => {
    expect(detectLanguage(text)).toBe("tr");
  });

  it.each([
    "fix the login bug",
    "what is the status of the report?",
    "Please add a test for this",
    "yes",
    "ok do it",
    "why did the build fail",
    "can you check `C:\\Workspace\\system` again",
    "Show me the diff",
  ])("English: %s", (text) => {
    expect(detectLanguage(text)).toBe("en");
  });

  it.each([
    "",
    "👍",
    "`npm test`",
    "C:\\Workspace\\data\\temp\\x.png",
    "https://example.com/a",
    "42",
    "Workspace",
  ])("belirsiz: %s", (text) => {
    expect(detectLanguage(text)).toBeNull();
  });

  it("kod bloğu dili etkilemez", () => {
    expect(detectLanguage("şunu çalıştır:\n```\nthe is are what how why\n```")).toBe("tr");
  });
});

describe("resolveReplyLanguage", () => {
  it("mesaj belirsizse önceki mesajın dili, o da yoksa arayüz dili", () => {
    expect(resolveReplyLanguage("👍", "tr", "en")).toEqual({ language: "tr", source: "previous" });
    expect(resolveReplyLanguage("👍", null, "tr")).toEqual({ language: "tr", source: "ui" });
    expect(resolveReplyLanguage("fix it", "tr", "tr")).toEqual({
      language: "en",
      source: "message",
    });
  });
});

describe("replyLanguageLine", () => {
  it("dile göre satır", () => {
    expect(replyLanguageLine("tr", "message", "Yönetici")).toBe(
      "[Sistem · cevap dili: Türkçe — Yönetici Türkçe yazdı; cevabın tamamı Türkçe, yalnız kod/komut/yol olduğu gibi]",
    );
    expect(replyLanguageLine("en", "message", "Yönetici")).toContain("reply language: English");
    expect(replyLanguageLine("tr", "previous", "Yönetici")).toContain("Yönetici Türkçe konuşuyor");
  });
});
