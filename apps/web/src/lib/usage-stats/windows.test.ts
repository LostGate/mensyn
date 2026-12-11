import { describe, expect, it } from "vitest";
import { windowStart, resolveWindow, roleName, tableGroups } from "./windows";
import type { WindowSummary, RoleUsage } from "./scan";

const now = Date.parse("2026-11-11T12:00:00Z");
const DAY = 86_400_000;

describe("pencere başlangıcı", () => {
  it("5 saat ve 30 gün kayan pencere", () => {
    expect(windowStart("5s", now, null).baslangic).toBe(now - 5 * 3_600_000);
    expect(windowStart("30g", now, null).baslangic).toBe(now - 30 * DAY);
  });

  it("hafta: sıfırlanma ileride ise haftanın başı, geçmişte ise yeni haftanın başı", () => {
    const forward = new Date(now + 2 * DAY).toISOString();
    expect(windowStart("hafta", now, forward)).toEqual({
      baslangic: now - 5 * DAY,
      kotaHaftasi: true,
    });
    const history = new Date(now - DAY).toISOString();
    expect(windowStart("hafta", now, history)).toEqual({
      baslangic: now - DAY,
      kotaHaftasi: true,
    });
  });

  it("hafta: sıfırlanma bilinmiyorsa ya da çok eskiyse son 7 gün", () => {
    expect(windowStart("hafta", now, null)).toEqual({
      baslangic: now - 7 * DAY,
      kotaHaftasi: false,
    });
    const old = new Date(now - 9 * DAY).toISOString();
    expect(windowStart("hafta", now, old).kotaHaftasi).toBe(false);
  });

  it("bilinmeyen pencere 5 saate düşer", () => {
    expect(resolveWindow("x")).toBe("5s");
    expect(resolveWindow("30g")).toBe("30g");
  });
});

const role = (
  id: string,
  group: RoleUsage["grup"],
  total: number,
  model = "claude-opus-5-5",
): RoleUsage => ({
  id,
  grup: group,
  giris: 0,
  yazma: total,
  okuma: total * 10,
  cikis: 0,
  toplam: total,
  yardimci: 0,
  modeller: [{ model, toplam: total }],
});

describe("tablo grupları", () => {
  it("6 çalışanı her zaman gösterir, boş koordinatör grubunu atar, payı toplamdan hesaplar", () => {
    const summary: WindowSummary = {
      baslangic: 0,
      satirlar: [
        role("calisan6", "calisan", 300, "claude-fable-5-2"),
        role("video-hatti", "arka-plan", 100),
      ],
      toplam: 400,
    };
    const g = tableGroups(summary, 6, () => undefined);
    expect(g.map((x) => x.grup)).toEqual(["calisan", "arka-plan"]);
    expect(g[0]!.satirlar).toHaveLength(6);
    expect(g[0]!.satirlar[0]).toMatchObject({ ad: "Mochi", model: "Fable 5.2", pay: 75 });
    expect(g[0]!.satirlar[1]).toMatchObject({ ad: "Pixel", toplam: 0, model: null });
  });

  it("koordinatör adını projeden alır", () => {
    expect(
      roleName("koordinator-robot-projesi", (s) =>
        s === "robot-projesi" ? "Robot Kolu" : undefined,
      ),
    ).toBe("Robot Kolu");
    expect(roleName("koordinator", () => undefined)).toBe("Genel");
    expect(roleName("koordinator-stake-oyun", () => undefined)).toBe("Stake oyun");
  });
});
