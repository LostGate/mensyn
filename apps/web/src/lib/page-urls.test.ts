import { describe, expect, it } from "vitest";
import {
  fileTab,
  filesAddress,
  oldAddress,
  meetingAddress,
  agendaView,
  meetingTab,
} from "./page-urls";

describe("sadeleştirilmiş gezinme adresleri", () => {
  it("bilinmeyen sekme varsayılana düşer", () => {
    expect(fileTab(undefined)).toBe("teslimler");
    expect(fileTab("xyz")).toBe("teslimler");
    expect(fileTab("referanslar")).toBe("referanslar");
    expect(meetingTab(undefined)).toBe("bekleyenler");
    expect(meetingTab("kararlar")).toBe("kararlar");
    expect(meetingTab("ozet")).toBe("ozet");
    expect(meetingTab("guncellemeler")).toBe("guncellemeler");
    expect(meetingTab("kapananlar")).toBe("kapananlar");
    // Gündem: eski dört sekmenin adresi yeni iki görünüme düşer (bildirim bağlantıları bozulmaz).
    expect(agendaView(meetingTab(undefined))).toEqual({ gorunum: "bugun" });
    expect(agendaView(meetingTab("ozet"))).toEqual({ gorunum: "bugun" });
    expect(agendaView(meetingTab("kararlar"))).toEqual({
      gorunum: "gecmis",
      tur: "kararlar",
    });
    expect(agendaView(meetingTab("guncellemeler"))).toEqual({
      gorunum: "gecmis",
      tur: "guncellemeler",
    });
    expect(agendaView(meetingTab("ozetler"))).toEqual({
      gorunum: "gecmis",
      tur: "ozetler",
    });
    expect(meetingAddress({ sekme: "ozet" })).toBe("/toplanti?sekme=ozet");
  });

  it("varsayılan sekme adrese yazılmaz", () => {
    expect(filesAddress("teslimler")).toBe("/dosyalar");
    expect(filesAddress("referanslar", { alan: "render" })).toBe(
      "/dosyalar?sekme=referanslar&alan=render",
    );
    expect(meetingAddress()).toBe("/toplanti");
    expect(meetingAddress({ sekme: "kararlar" })).toBe("/toplanti?sekme=kararlar");
    expect(meetingAddress({ kart: 42 })).toBe("/toplanti?kart=42");
  });

  it("eski Onaylar adresi kartı Toplantı'da açar", () => {
    expect(oldAddress.onaylar({ kart: "97" })).toBe("/toplanti?kart=97");
    expect(oldAddress.onaylar({})).toBe("/toplanti?sekme=kararlar");
  });

  it("eski Teslimler adresi dosya ve proje seçimini taşır", () => {
    expect(oldAddress.teslimler({ dosya: "robot-projesi:a b.pdf", proje: "robot-projesi" })).toBe(
      "/dosyalar?dosya=robot-projesi%3Aa+b.pdf&proje=robot-projesi",
    );
    expect(oldAddress.teslimler({})).toBe("/dosyalar");
  });

  it("eski Referanslar ve Durum adresleri yeni yerine gider", () => {
    expect(oldAddress.referanslar({ alan: ["arayuz", "x"] })).toBe(
      "/dosyalar?sekme=referanslar&alan=arayuz",
    );
    expect(oldAddress.durum({ proje: "video-projesi" })).toBe("/?proje=video-projesi");
    expect(oldAddress.durum({})).toBe("/");
  });
});
