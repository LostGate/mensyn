import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { isMainModule } from "./main-module.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("isMainModule", () => {
  it("aynı dosya: doğru, başka dosya ya da argv yok: yanlış", () => {
    const d = mkdtempSync(join(tmpdir(), "mm-"));
    dirs.push(d);
    writeFileSync(join(d, "a.mjs"), "");
    writeFileSync(join(d, "b.mjs"), "");
    const url = pathToFileURL(join(d, "a.mjs")).href;
    expect(isMainModule(url, join(d, "a.mjs"))).toBe(true);
    expect(isMainModule(url, join(d, "b.mjs"))).toBe(false);
    expect(isMainModule(url, undefined)).toBe(false);
  });

  it("bağlantı üzerinden çalıştırılan betik (argv system\\, modül core\\v1\\) ana modül sayılır", () => {
    const d = mkdtempSync(join(tmpdir(), "mm-"));
    dirs.push(d);
    mkdirSync(join(d, "core", "v1"), { recursive: true });
    writeFileSync(join(d, "core", "v1", "a.mjs"), "");
    symlinkSync(join(d, "core", "v1"), join(d, "system"), "junction");
    const realUrl = pathToFileURL(join(d, "core", "v1", "a.mjs")).href;
    expect(isMainModule(realUrl, join(d, "system", "a.mjs"))).toBe(true);
  });
});
