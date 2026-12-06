import { describe, expect, it } from "vitest";
import { shellSetting } from "./shell-settings";

const q = (s = "") => new URLSearchParams(s);

describe("kabuk ayarı adresten", () => {
  it("sohbet: ?proje= önce gelir, yoksa son seçim", () => {
    expect(shellSetting("/", q("proje=robot-projesi"), "video-projesi")).toMatchObject({
      current: "sohbet",
      base: "/",
      proje: "robot-projesi",
    });
    expect(shellSetting("/", q(), "video-projesi").proje).toBe("video-projesi");
    expect(shellSetting("/", q(), null).proje).toBeUndefined();
  });

  it("Dosyalar: proje filtresi yalnız Teslimler sekmesinde", () => {
    expect(shellSetting("/dosyalar", q("proje=x"))).toMatchObject({
      current: "dosyalar",
      base: "/dosyalar",
      projectFilter: true,
      noMobileProjectStrip: true,
      proje: "x",
    });
    const ref = shellSetting("/dosyalar", q("sekme=referanslar&proje=x"));
    expect(ref.projectFilter).toBe(false);
    expect(ref.proje).toBeUndefined();
  });

  it("ayrıntı sayfaları telefonda geri düğmesi taşır", () => {
    for (const path of ["/onay/12", "/gorev/abc", "/durum/arsiv"]) {
      expect(shellSetting(path, q()).back?.href).toBe("/toplanti");
    }
    expect(shellSetting("/referanslar/arayuz/x", q())).toMatchObject({
      current: "dosyalar",
      back: { href: "/dosyalar?sekme=referanslar" },
    });
  });

  it("sekme sayfaları ve terminal", () => {
    expect(shellSetting("/toplanti", q()).current).toBe("toplanti");
    expect(shellSetting("/yapilacaklar", q()).current).toBe("yapilacaklar");
    expect(shellSetting("/beyin", q("dosya=lessons/a.md"))).toMatchObject({
      current: "beyin",
      noMobileProjectStrip: true,
    });
    expect(shellSetting("/ekip/terminal/calisan1", q()).current).toBe("sohbet");
    expect(shellSetting("/kullanim", q()).current).toBe("none");
  });
});
