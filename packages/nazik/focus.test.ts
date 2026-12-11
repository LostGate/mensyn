import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü
import {
  openFocus,
  isFocusOn,
  focusMinutes,
  closeFocus,
  focusText,
  readFocus,
  durationText,
} from "./focus.mjs";

const path = () => join(mkdtempSync(join(tmpdir(), "nazik-odak-")), "odak.json");
const T0 = Date.parse("2026-11-02T10:00:00Z");

describe("odak modu kaydı", () => {
  it("dosya yok ya da bozuksa kapalı", () => {
    const f = path();
    expect(readFocus(f)).toEqual({ acik: false });
    writeFileSync(f, "{bozuk");
    expect(readFocus(f)).toEqual({ acik: false });
    writeFileSync(f, JSON.stringify({ bitis: "tarih değil" }));
    expect(isFocusOn(f)).toBe(false);
  });

  it("varsayılan 30 dk açılır; 30. dakikada kendiliğinden kapalı sayılır (süresi doldu)", () => {
    const f = path();
    const o = openFocus(undefined, { acan: "koordinator", path: f, now: T0 });
    expect(o).toMatchObject({ acik: true, kalanMs: 30 * 60_000, acan: "koordinator" });
    expect(JSON.parse(readFileSync(f, "utf8")).bitis).toBe("2026-11-02T10:30:00.000Z");
    expect(isFocusOn(f, T0 + 30 * 60_000 - 1)).toBe(true);
    expect(readFocus(f, T0 + 30 * 60_000)).toMatchObject({ acik: false, doldu: true });
    expect(isFocusOn(f, T0 + 31 * 60_000)).toBe(false);
  });

  it("yeniden açmak süreyi yeniler; kapat açık mıydı döner", () => {
    const f = path();
    openFocus(10, { path: f, now: T0 });
    expect(readFocus(f, T0 + 9 * 60_000).kalanMs).toBe(60_000);
    openFocus(10, { path: f, now: T0 + 9 * 60_000 });
    expect(readFocus(f, T0 + 9 * 60_000).kalanMs).toBe(10 * 60_000);
    expect(closeFocus({ path: f, now: T0 + 9 * 60_000 })).toBe(true);
    expect(isFocusOn(f)).toBe(false);
    expect(closeFocus({ path: f })).toBe(false);
  });

  it("süre 1–240 dk; boş varsayılan; dışı hata", () => {
    expect(focusMinutes(undefined)).toBe(30);
    expect(focusMinutes("")).toBe(30);
    expect(focusMinutes("45")).toBe(45);
    for (const v of [0, -5, 241, "abc"]) expect(() => focusMinutes(v)).toThrow(/1–240/);
  });

  it("metinler", () => {
    expect(durationText(45_000)).toBe("45 sn");
    expect(durationText(22 * 60_000)).toBe("22 dk");
    expect(durationText(95 * 60_000)).toBe("1 sa 35 dk");
    expect(focusText({ acik: false })).toBe("kapalı");
    const f = path();
    expect(focusText(openFocus(30, { path: f, now: Date.now() }))).toMatch(
      /^açık · 30 dk kaldı · bitiş \d\d:\d\d$/,
    );
  });
});
