import { describe, expect, it } from "vitest";
import {
  orderBetween,
  isThisWeek,
  labelName,
  delayed,
  dayValid,
  weekInterval,
  projectLabelResolve,
  columnResolve,
  doneSplit,
} from "./yapilacak";

// 2026-11-14 cumartesi
const now = new Date(2026, 10, 14, 15, 0);

describe("yapilacak yardımcıları", () => {
  it("sütun adları Türkçe harfle ve büyük harfle de tanınır", () => {
    expect(columnResolve("Sürüyor")).toBe("suruyor");
    expect(columnResolve("yapıldı")).toBe("yapildi");
    expect(columnResolve("YAPILACAK")).toBe("yapilacak");
    expect(columnResolve("bitti")).toBeNull();
  });

  it("proje etiketi slug'a döner", () => {
    expect(projectLabelResolve("Kişisel")).toBe("kisisel");
    expect(projectLabelResolve("Ev Atölyesi")).toBe("ev-atolyesi");
    expect(projectLabelResolve("  ")).toBeNull();
    expect(labelName("kisisel")).toBe("Kişisel");
  });

  it("hafta pazartesiden pazara", () => {
    expect(weekInterval(now)).toEqual({ bas: "2026-11-09", son: "2026-11-15" });
    expect(weekInterval(new Date(2026, 10, 16))).toEqual({ bas: "2026-11-16", son: "2026-11-22" });
  });

  it("Bu hafta: tarihi bu hafta ya da geçmiş açık kart, bu hafta biten kart", () => {
    const open = (date: string | null) => ({
      column: "yapilacak" as const,
      date: date,
      doneAt: null,
    });
    expect(isThisWeek(open("2026-11-15"), now)).toBe(true);
    expect(isThisWeek(open("2026-11-01"), now)).toBe(true);
    expect(isThisWeek(open("2026-11-16"), now)).toBe(false);
    expect(isThisWeek(open(null), now)).toBe(false);
    const finished = (done: string) => ({ column: "yapildi" as const, date: null, doneAt: done });
    expect(isThisWeek(finished(new Date(2026, 10, 10).toISOString()), now)).toBe(true);
    expect(isThisWeek(finished(new Date(2026, 10, 7).toISOString()), now)).toBe(false);
    expect(delayed(open("2026-11-13"), now)).toBe(true);
    expect(delayed(open("2026-11-14"), now)).toBe(false);
  });

  it("Yapıldı: son 7 gün açık, eskiler ayrılır", () => {
    const k = (day: number) => ({ doneAt: new Date(2026, 10, day, 12).toISOString(), gun: day });
    const { yeni: newValue, eski: old } = doneSplit([k(14), k(8), k(1)], now);
    expect(newValue.map((x) => x.gun)).toEqual([14, 8]);
    expect(old.map((x) => x.gun)).toEqual([1]);
  });

  it("gün ve sıra", () => {
    expect(dayValid("2026-02-29")).toBe(false);
    expect(dayValid("2028-02-29")).toBe(true);
    expect(orderBetween(null, null)).toBe(1000);
    expect(orderBetween(null, 1000)).toBe(0);
    expect(orderBetween(1000, null)).toBe(2000);
    expect(orderBetween(1000, 2000)).toBe(1500);
  });
});
