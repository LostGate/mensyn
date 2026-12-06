import { describe, expect, it } from "vitest";
import { newLines } from "./terminal-stream";

const LINE = "─".repeat(40);
const reader = (lines: string[]) => ({ satir: (i: number) => lines[i] ?? "" });

describe("yeniSatirlar", () => {
  // 0-9 çıktı, 10 çizgi, 11 giriş, 12 çizgi, 13 durum satırı; imleç 11'de.
  const screen = [
    ...Array.from({ length: 10 }, (_, i) => `satır ${i}`),
    LINE,
    "› ",
    LINE,
    "auto mode",
  ];

  it("imleç 2 satır indiyse giriş kutusunun hemen üstündeki 2 satır", () => {
    expect(
      newLines(reader(screen), {
        beforeCursor: 9,
        afterCursor: 11,
        viewportY: 0,
        baseY: 0,
        rows: 30,
      }),
    ).toEqual({ first: 8, son: 10 });
  });

  it("yerinde güncelleme (imleç aynı yerde) efekt vermez", () => {
    expect(
      newLines(reader(screen), {
        beforeCursor: 11,
        afterCursor: 11,
        viewportY: 0,
        baseY: 0,
        rows: 30,
      }),
    ).toBeNull();
  });

  it("yukarı kaydırılmışken ya da büyük sıçramada efekt yok", () => {
    const o = { beforeCursor: 9, afterCursor: 11, viewportY: 0, baseY: 5, rows: 30 };
    expect(newLines(reader(screen), o)).toBeNull();
    expect(
      newLines(reader(screen), {
        beforeCursor: 0,
        afterCursor: 20,
        viewportY: 0,
        baseY: 0,
        rows: 30,
      }),
    ).toBeNull();
  });

  it("çizgi yoksa imlecin üstü; görünüm kaydıysa görünüm satırına çevrilir", () => {
    const plain = Array.from({ length: 50 }, (_, i) => `s${i}`);
    expect(
      newLines(reader(plain), {
        beforeCursor: 47,
        afterCursor: 49,
        viewportY: 20,
        baseY: 20,
        rows: 30,
      }),
    ).toEqual({ first: 27, son: 29 });
  });
});
