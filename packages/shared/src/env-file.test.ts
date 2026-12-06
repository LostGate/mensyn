import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadEnvFile } from "./env-file";

describe("loadEnvFile", () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-env-"));
  afterEach(() => {
    delete process.env.WS_TEST_A;
    delete process.env.WS_TEST_B;
  });

  it("BOM'lu dosyada ilk anahtarı da okur, satır içi yorumu atar", () => {
    const path = join(dir, "bom.env");
    writeFileSync(
      path,
      String.fromCharCode(0xfeff) + "WS_TEST_A=bir\nWS_TEST_B=iki   # açıklama\n",
      "utf8",
    );
    expect(loadEnvFile(path)).toBe(true);
    expect(process.env.WS_TEST_A).toBe("bir");
    expect(process.env.WS_TEST_B).toBe("iki");
  });

  it("var olan ortam değişkenini ezmez; dosya yoksa false", () => {
    process.env.WS_TEST_A = "önceden";
    const path = join(dir, "a.env");
    writeFileSync(path, "WS_TEST_A=yeni\n");
    loadEnvFile(path);
    expect(process.env.WS_TEST_A).toBe("önceden");
    expect(loadEnvFile(join(dir, "yok.env"))).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});
