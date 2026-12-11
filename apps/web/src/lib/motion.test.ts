import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CURVE, DURATION, paddingCropping } from "./motion";

const root = join(import.meta.dirname, "..");
const css = readFileSync(join(root, "app", "globals.css"), "utf8");
const token = (name: string) => css.match(new RegExp(`--${name}:\s*([^;]+);`))?.[1].trim();

function files(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|css)$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

describe("hareket dili", () => {
  it("JS sabitleri CSS belirteçleriyle aynı", () => {
    expect(token("sure-hizli")).toBe(`${DURATION.fast}ms`);
    expect(token("sure-orta")).toBe(`${DURATION.orta}ms`);
    expect(token("sure-yuzey")).toBe(`${DURATION.surface}ms`);
    expect(token("ease-out")).toBe(CURVE.cikis);
    expect(token("ease-in-out")).toBe(CURVE.transition);
    expect(token("ease-cekmece")).toBe(CURVE.drawer);
  });

  it("eğriler elle yazılmaz: cubic-bezier yalnız belirteç tanımında ve motion.ts'te", () => {
    const permitted = new Set([
      join(root, "lib", "motion.ts"),
      join(root, "components", "face", "frame-clock.ts"),
    ]);
    const manual = files(root)
      .filter((d) => !permitted.has(d))
      .flatMap((d) =>
        readFileSync(d, "utf8")
          .split("\n")
          .map((line, i) => ({ d, i: i + 1, satir: line }))
          .filter(
            ({ satir: line }) => /cubic-bezier\(/.test(line) && !/^\s*--ease-[\w-]+:/.test(line),
          ),
      )
      .map(({ d, i }) => `${d}:${i}`);
    expect(manual).toEqual([]);
  });

  it("dolgu kırpması sınırlarda taşmaz", () => {
    expect(paddingCropping(0)).toBe("inset(0 100% 0 0 round 9999px)");
    expect(paddingCropping(-5)).toBe("inset(0 100% 0 0 round 9999px)");
  });
});
