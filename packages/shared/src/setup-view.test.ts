import { describe, expect, it } from "vitest";
import { setupResolve, defaultSetup } from "./kurulum";
import { applySetupPatch, setupPatchSchema, setupView } from "./setup-view";

describe("/api/setup görünümü", () => {
  it("kurulumu sözleşme biçimine çevirir", () => {
    const { kurulum: setup } = setupResolve({
      durum: "hazir",
      kullanici: { ad: "Deniz", hitap: "Deniz Bey", unvan: "Mühendis" },
      ekip: { adlar: { calisan1: "Pixel" } },
      usageGoals: ["kod"],
    });
    expect(setupView(setup, "tr")).toEqual({
      ownerName: "Deniz",
      addressAs: "Deniz Bey",
      language: "tr",
      teamNames: {
        calisan1: "Pixel",
        calisan2: "Çalışan 2",
        calisan3: "Çalışan 3",
        calisan4: "Çalışan 4",
        calisan5: "Çalışan 5",
        calisan6: "Çalışan 6",
      },
      usageGoals: ["kod"],
      onboardingDone: true,
      title: "Mühendis",
      workerCount: 6,
      teamModels: {
        calisan1: "opus",
        calisan2: "opus",
        calisan3: "opus",
        calisan4: "opus",
        calisan5: "opus",
        calisan6: "opus",
      },
    });
  });

  it("çalışan sayısı 2–12; artınca 7. ve sonrakiler hazır listeden çakışmayan ad alır", () => {
    expect(setupPatchSchema.safeParse({ workerCount: 1 }).success).toBe(false);
    expect(setupPatchSchema.safeParse({ workerCount: 13 }).success).toBe(false);
    const { kurulum: k } = setupResolve({
      // Kiwi (listenin 7. adı) zaten kullanılıyor: atlanır.
      ekip: { adlar: { calisan1: "Pixel", calisan2: "kiwi" } },
    });
    const r = applySetupPatch(k, setupPatchSchema.parse({ workerCount: 9 }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.kurulum.ekip.calisanSayisi).toBe(9);
    expect(r.kurulum.ekip.adlar).toMatchObject({
      calisan7: "Byte",
      calisan8: "Nova",
      calisan9: "Luna",
    });
    // İlk altının adı verilmediyse varsayılan kalır (hazır liste yalnız 7 ve sonrası için).
    expect(r.kurulum.ekip.adlar.calisan3).toBeUndefined();
    // Azalıp yeniden artınca verilen ad korunur.
    const down = applySetupPatch(r.kurulum, setupPatchSchema.parse({ workerCount: 3 }));
    const up = down.ok && applySetupPatch(down.kurulum, setupPatchSchema.parse({ workerCount: 8 }));
    expect(up && up.ok && up.kurulum.ekip.adlar.calisan7).toBe("Byte");
    expect(k.ekip.calisanSayisi).toBe(6);
  });

  it("model çalışan başına seçilir; varsayılan zor iş çalışanı Fable, diğerleri Opus", () => {
    const { kurulum: k } = setupResolve({ ekip: { zorIsCalisani: "calisan6" } });
    expect(setupView(k, "tr").teamModels).toMatchObject({ calisan1: "opus", calisan6: "fable" });
    const r = applySetupPatch(
      k,
      setupPatchSchema.parse({ teamModels: { calisan2: "haiku", calisan6: "sonnet" } }),
    );
    expect(r.ok && setupView(r.kurulum, "tr").teamModels).toMatchObject({
      calisan1: "opus",
      calisan2: "haiku",
      calisan6: "sonnet",
    });
    expect(setupPatchSchema.safeParse({ teamModels: { calisan1: "gpt" } }).success).toBe(false);
    // Aynı yamada sayı + yeni çalışanın modeli: sayı önce uygulanır.
    const both = applySetupPatch(
      k,
      setupPatchSchema.parse({ workerCount: 8, teamModels: { calisan8: "sonnet" } }),
    );
    expect(both.ok && both.kurulum.ekip.modeller.calisan8).toBe("sonnet");
    expect(
      applySetupPatch(k, setupPatchSchema.parse({ teamModels: { calisan8: "sonnet" } })).ok,
    ).toBe(false);
  });

  it("iki çalışan aynı adı taşıyamaz (büyük/küçük harf ayrımsız)", () => {
    const { kurulum: k } = setupResolve({ ekip: { adlar: { calisan1: "Pixel" } } });
    const r = applySetupPatch(k, setupPatchSchema.parse({ teamNames: { calisan2: "pixel" } }));
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toContain("duplicate team name");
  });

  it("varsayılan adlar arayüz dilinde: İngilizce Agent n, ayardaki ad korunur", () => {
    const { kurulum: setup } = setupResolve({ ekip: { adlar: { calisan1: "Pixel" } } });
    const names = setupView(setup, "en").teamNames;
    expect(names.calisan1).toBe("Pixel");
    expect(names.calisan2).toBe("Agent 2");
    expect(names.calisan6).toBe("Agent 6");
  });

  it("yalnız gönderilen alanlar değişir; girdi kurulum değişmez", () => {
    const k = defaultSetup();
    const patch = setupPatchSchema.parse({
      teamNames: { calisan3: " Nova " },
      onboardingDone: true,
      usageGoals: ["a", "a", "b"],
    });
    const r = applySetupPatch(k, patch);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.kurulum.ekip.adlar.calisan3).toBe("Nova");
    expect(r.kurulum.durum).toBe("hazir");
    expect(r.kurulum.usageGoals).toEqual(["a", "b"]);
    expect(r.kurulum.kullanici.ad).toBe(k.kullanici.ad);
    expect(k.ekip.adlar.calisan3).toBeUndefined();
  });

  it("geçersiz yamayı reddeder", () => {
    expect(setupPatchSchema.safeParse({ ownerName: "" }).success).toBe(false);
    expect(setupPatchSchema.safeParse({ language: "de" }).success).toBe(false);
    expect(setupPatchSchema.safeParse({ extra: 1 }).success).toBe(false);
    expect(setupPatchSchema.safeParse({ teamNames: { koordinator: "X" } }).success).toBe(false);
    const r = applySetupPatch(
      defaultSetup(),
      setupPatchSchema.parse({ teamNames: { calisan9: "X" } }),
    );
    expect(r.ok).toBe(false);
  });
});
