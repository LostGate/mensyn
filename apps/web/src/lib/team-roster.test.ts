import { describe, expect, it } from "vitest";
import type { ClientSetupView } from "@workspace/shared";
import { liveRoles } from "./team-roster";

const setup = (ekip: Partial<ClientSetupView["ekip"]>): Pick<ClientSetupView, "ekip"> => ({
  ekip: { calisanSayisi: 6, adlar: {}, zorIsCalisani: null, ...ekip },
});
const server = [
  { id: "calisan1", label: "Pixel", model: "Opus 5.5" },
  { id: "calisan2", label: "Byte", model: "Opus 5.5" },
  { id: "calisan3", label: "Nova", model: "Opus 5.5" },
];

describe("canlı ekip listesi", () => {
  it("kurulum yoksa sunucu listesi olduğu gibi", () => {
    expect(liveRoles(server, null)).toEqual(server);
  });

  it("sayı artınca yeni çalışan adı ve modeliyle eklenir", () => {
    const r = liveRoles(
      server,
      setup({
        calisanSayisi: 4,
        adlar: { calisan1: "Pixel", calisan2: "Byte", calisan3: "Nova", calisan4: "Kiwi" },
        modeller: { calisan1: "opus", calisan2: "opus", calisan3: "opus", calisan4: "sonnet" },
      }),
    );
    expect(r.map((x) => x.id)).toEqual(["calisan1", "calisan2", "calisan3", "calisan4"]);
    expect(r[3]).toEqual({ id: "calisan4", label: "Kiwi", model: "Sonnet 5.5" });
  });

  it("sayı azalınca çıkan çalışan düşer; işi süren (leaving) sonda kalır", () => {
    const k = setup({
      calisanSayisi: 2,
      adlar: { calisan1: "Pixel", calisan2: "Byte", calisan3: "Nova" },
    });
    expect(liveRoles(server, k).map((x) => x.id)).toEqual(["calisan1", "calisan2"]);
    expect(liveRoles(server, k, ["calisan3"]).map((x) => x.label)).toEqual([
      "Pixel",
      "Byte",
      "Nova",
    ]);
  });

  it("sunucu listesinde olmayan çıkan çalışan kayıtlı adını korur", () => {
    const k = setup({ calisanSayisi: 2, adlar: { calisan1: "Pixel", calisan2: "Byte" } });
    const withOld = { ekip: { ...k.ekip, ekipDisiAdlar: { calisan8: "Echo" } } };
    expect(liveRoles(server, withOld, ["calisan8"]).map((x) => x.label)).toEqual([
      "Pixel",
      "Byte",
      "Echo",
    ]);
  });

  it("ad ve model değişikliği yeniden yüklemeden görünür; model taşımayan listeye model eklenmez", () => {
    const k = setup({
      calisanSayisi: 3,
      adlar: { calisan1: "Ada", calisan2: "Byte", calisan3: "Nova" },
      modeller: { calisan1: "fable", calisan2: "opus", calisan3: "haiku" },
    });
    expect(liveRoles(server, k)[0]).toEqual({ id: "calisan1", label: "Ada", model: "Fable 5.2" });
    expect(liveRoles([{ id: "calisan1", label: "Pixel" }], k)[2]).toEqual({
      id: "calisan3",
      label: "Nova",
    });
  });

  it("çalışan olmayan rol (koordinatör) yerinde kalır", () => {
    const r = liveRoles(
      [{ id: "koordinator", label: "Koordinatör" }, ...server],
      setup({ calisanSayisi: 2 }),
    );
    expect(r.map((x) => x.id)).toEqual(["koordinator", "calisan1", "calisan2"]);
  });
});
