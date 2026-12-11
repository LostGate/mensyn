import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { teamNames, setupResolve, clientSetupView, defaultSetup, defaultRoleName } from "./kurulum";
import { setupView } from "./setup-view";
import { kurulumDosyasi, kurulumOnbellekSifirla, setupLoad } from "./kurulum-yukle";

describe("kurulum şeması", () => {
  it("boş girdi varsayılanlarla dolar", () => {
    const k = defaultSetup();
    expect(k.durum).toBe("kurulmadi");
    expect(k.kullanici.ad).toBe("Kullanıcı");
    expect(k.ekip.calisanSayisi).toBe(6);
    expect(teamNames(k)).toMatchObject({
      koordinator: "Koordinatör",
      calisan1: "Çalışan 1",
      calisan6: "Çalışan 6",
    });
  });

  it("verilen ekip adları rol bazında kullanılır, eksikler varsayılan kalır", () => {
    const { kurulum: setup } = setupResolve({ ekip: { adlar: { calisan2: "Ada" } } });
    const g = clientSetupView(setup);
    expect(g.ekip.adlar.calisan2).toBe("Ada");
    expect(g.ekip.adlar.calisan3).toBe("Çalışan 3");
  });

  it("ekipten çıkarılan rolün kayıtlı adı görünümde ayrı taşınır (çıkmakta olan ajanın kartı)", () => {
    const { kurulum: setup } = setupResolve({
      ekip: { calisanSayisi: 2, adlar: { calisan1: "Ada", calisan2: "Bora", calisan8: "Echo" } },
    });
    const g = clientSetupView(setup);
    expect(Object.keys(g.ekip.adlar)).toEqual(["koordinator", "calisan1", "calisan2"]);
    expect(g.ekip.ekipDisiAdlar).toEqual({ calisan8: "Echo" });
  });

  it("hitap boşsa ad kullanılır", () => {
    const { kurulum: setup } = setupResolve({ kullanici: { ad: "Deniz", unvan: "Mühendis" } });
    expect(clientSetupView(setup).kullanici).toEqual({
      ad: "Deniz",
      hitap: "Deniz",
      unvan: "Mühendis",
    });
  });

  it("ad girilmemişse arayüze yer tutucu ad dilde gider, selamlama adsız olur", () => {
    const setup = defaultSetup();
    expect(clientSetupView(setup, "en").kullanici).toEqual({ ad: "User", hitap: "", unvan: "" });
    expect(clientSetupView(setup, "tr").kullanici).toEqual({
      ad: "Kullanıcı",
      hitap: "",
      unvan: "",
    });
    // İngilizce kaydedilmiş yer tutucu da Türkçe arayüzde çevrilir; hitap verilmişse korunur.
    const { kurulum: k } = setupResolve({ kullanici: { ad: "User", hitap: "Patron" } });
    expect(clientSetupView(k, "tr").kullanici).toMatchObject({ ad: "Kullanıcı", hitap: "Patron" });
    expect(setupView(setup, "en").ownerName).toBe("User");
    expect(setupView(setup, "tr").ownerName).toBe("Kullanıcı");
  });

  it("sesli mod bayrağı varsayılan kapalı, kurulumdan açılır ve görünüme geçer", () => {
    expect(clientSetupView(defaultSetup()).ozellikler.sesliMod).toBe(false);
    const { kurulum: setup } = setupResolve({ ozellikler: { sesliMod: true } });
    expect(clientSetupView(setup).ozellikler).toEqual({ sesliMod: true });
  });

  it("geçersiz değer açılışı durdurmaz: varsayılan + hata", () => {
    const result = setupResolve({ ekip: { calisanSayisi: "çok" } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.hata).toContain("ekip.calisanSayisi");
    expect(result.kurulum.ekip.calisanSayisi).toBe(6);
  });
});

describe("kurulumYukle", () => {
  let data: string;
  const env = () => ({ SETUP_DATA: data });

  beforeEach(() => {
    data = mkdtempSync(join(tmpdir(), "kurulum-"));
    kurulumOnbellekSifirla();
  });
  afterEach(() => {
    rmSync(data, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("dosya yoksa oluşturur; eski profil dosyasından adı alır", () => {
    writeFileSync(join(data, "deniz-profili.md"), "# profil");
    const k = setupLoad({ env: env() });
    expect(k.kullanici.ad).toBe("Deniz");
    const written = JSON.parse(readFileSync(kurulumDosyasi({ env: env() })!, "utf8"));
    expect(written.kullanici.ad).toBe("Deniz");
    expect(written.yollar.profil).toBe("deniz-profili.md");
  });

  it("var olan dosyayı okur, BOM'a dayanıklı", () => {
    writeFileSync(
      join(data, "kurulum.json"),
      "﻿" +
        JSON.stringify({
          kullanici: { ad: "Ece", unvan: "Direktör" },
          ekip: { adlar: { calisan1: "Su" } },
        }),
    );
    const k = setupLoad({ env: env() });
    expect(k.kullanici).toMatchObject({ ad: "Ece", unvan: "Direktör" });
    expect(teamNames(k).calisan1).toBe("Su");
  });

  it("bozuk dosyada uyarır, varsayılanla döner ve dosyayı ezmez", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeFileSync(join(data, "kurulum.json"), "{bozuk");
    expect(setupLoad({ env: env() }).kullanici.ad).toBe("Kullanıcı");
    expect(warning).toHaveBeenCalledOnce();
    expect(readFileSync(join(data, "kurulum.json"), "utf8")).toBe("{bozuk");
  });

  it("veri klasörü bilinmiyorsa dosya yazmadan varsayılan döner", () => {
    expect(setupLoad({ env: {} }).durum).toBe("kurulmadi");
  });
});

describe("varsayılan rol adları (terim sözlüğü: Çalışan → Agent)", () => {
  it("İngilizce arayüzde Agent n ve Coordinator, Türkçede Çalışan n ve Koordinatör", () => {
    expect(defaultRoleName("calisan3", "en")).toBe("Agent 3");
    expect(defaultRoleName("koordinator", "en")).toBe("Coordinator");
    expect(defaultRoleName("calisan3", "tr")).toBe("Çalışan 3");
    expect(defaultRoleName("koordinator")).toBe("Koordinatör");
    expect(defaultRoleName("baska-rol", "en")).toBe("baska-rol");
  });
  it("ayardaki adlar (Pixel, Byte …) dil değişince de aynı kalır", () => {
    const k = setupResolve({ ekip: { adlar: { calisan1: "Pixel", calisan2: "Byte" } } }).kurulum;
    for (const lang of ["en", "tr"] as const) {
      const g = clientSetupView(k, lang);
      expect(g.ekip.adlar.calisan1).toBe("Pixel");
      expect(g.ekip.adlar.calisan2).toBe("Byte");
    }
    expect(clientSetupView(k, "en").ekip.adlar.calisan3).toBe("Agent 3");
    expect(teamNames(k, "tr").calisan3).toBe("Çalışan 3");
  });
});

describe("teamName etkin arayüz dilini izler", () => {
  afterEach(() => {
    delete (globalThis as { __wsDil?: string }).__wsDil;
  });
  it("web sunucusu İngilizceyken Agent n, Türkçeyken Çalışan n; ayardaki ad aynı", async () => {
    const { teamRoleList } = await import("./team");
    const g = globalThis as { __wsDil?: string };
    g.__wsDil = "en";
    expect(defaultRoleName("calisan4")).toBe("Agent 4");
    expect(teamRoleList().find((r) => r.id === "koordinator")?.label).toBe("Coordinator");
    g.__wsDil = "tr";
    expect(defaultRoleName("calisan4")).toBe("Çalışan 4");
    expect(teamRoleList().find((r) => r.id === "koordinator")?.label).toBe("Koordinatör");
  });
  it("dil bilinmiyorsa (koordinatör süreci) Türkçe kalır", () => {
    expect(defaultRoleName("calisan2")).toBe("Çalışan 2");
  });
});
