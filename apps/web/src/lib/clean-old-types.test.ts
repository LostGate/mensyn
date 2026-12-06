import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { eskiTipleriTemizle } from "../../scripts/eski-tipleri-temizle.mjs";

describe("derleme öncesi eski tip temizliği", () => {
  it("iki derleme klasörünün types/ ve dev/types/ klasörlerini siler, derleme çıktısına dokunmaz", () => {
    const web = mkdtempSync(join(tmpdir(), "web-tip-"));
    try {
      for (const d of [".next", ".next-b"]) {
        for (const k of ["types", join("dev", "types")]) {
          mkdirSync(join(web, d, k), { recursive: true });
          writeFileSync(
            join(web, d, k, "validator.ts"),
            'import "../../src/app/video-projesi/page.js";',
          );
        }
        writeFileSync(join(web, d, "BUILD_ID"), "x");
      }
      eskiTipleriTemizle(web);
      for (const d of [".next", ".next-b"]) {
        expect(existsSync(join(web, d, "types"))).toBe(false);
        expect(existsSync(join(web, d, "dev", "types"))).toBe(false);
        expect(existsSync(join(web, d, "BUILD_ID"))).toBe(true);
      }
      eskiTipleriTemizle(web); // klasör yoksa da hata yok
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });
});
