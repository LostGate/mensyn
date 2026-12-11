import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { keyedMemo, memoFor, readJsonCached } from "./file-cache";

const root = mkdtempSync(join(tmpdir(), "dosya-onbellek-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("memoFor", () => {
  it("süre dolana dek aynı değeri verir, sonra yeniden hesaplar", () => {
    let t = 0;
    let calls = 0;
    const m = memoFor(
      () => ++calls,
      1000,
      () => t,
    );
    expect(m()).toBe(1);
    t = 999;
    expect(m()).toBe(1);
    t = 1000;
    expect(m()).toBe(2);
    t = 500; // saat geri gitti
    expect(m()).toBe(3);
  });

  it("anahtar başına ayrı saklar", () => {
    const seen: string[] = [];
    const m = keyedMemo((k) => (seen.push(k), k.toUpperCase()));
    expect(m("a")).toBe("A");
    expect(m("b")).toBe("B");
    expect(m("a")).toBe("A");
    expect(seen).toEqual(["a", "b"]);
  });
});

describe("readJsonCached", () => {
  it("dosya değişince yeni içeriği okur", () => {
    const f = join(root, "oturumlar.json");
    writeFileSync(f, JSON.stringify({ calisan1: "a" }));
    expect(readJsonCached<Record<string, string>>(f).calisan1).toBe("a");
    writeFileSync(f, JSON.stringify({ calisan1: "bb", calisan2: "c" }));
    expect(readJsonCached<Record<string, string>>(f)).toEqual({ calisan1: "bb", calisan2: "c" });
  });

  it("dosya yoksa ya da bozuksa hata atar", () => {
    expect(() => readJsonCached(join(root, "yok.json"))).toThrow();
    const f = join(root, "bozuk.json");
    writeFileSync(f, "{");
    expect(() => readJsonCached(f)).toThrow();
  });
});
