// Canlı güncelleme sağlık kontrolü (scripts/team-check.mts) yalnız var olan web yollarını istemeli.
// Bir sayfa kaldırılıp kontrolde unutulursa her güncelleme 404 ile geri alınır (2026-10-19, /ekip).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../../..");
const appDir = join(root, "apps", "web", "src", "app");
const publicDir = join(root, "apps", "web", "public");

/** Yol bir sayfaya, rotaya ya da public dosyasına karşılık geliyor mu ([param] klasörleri dahil)? */
function hasPath(path: string): boolean {
  const parts = path.split("?")[0]!.split("/").filter(Boolean);
  if (parts.length && existsSync(join(publicDir, ...parts))) return true;
  const search = (dir: string, remaining: string[]): boolean => {
    if (!existsSync(dir)) return false;
    if (!remaining.length && ["page.tsx", "route.ts"].some((f) => existsSync(join(dir, f))))
      return true;
    const [first, ...later] = remaining;
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .some((d) => {
        if (first !== undefined && d.name === first) return search(join(dir, d.name), later);
        if (/^\(.+\)$/.test(d.name)) return search(join(dir, d.name), remaining);
        if (!remaining.length) return false;
        if (/^\[\.\.\..+\]$/.test(d.name)) return search(join(dir, d.name), []);
        if (/^\[.+\]$/.test(d.name)) return search(join(dir, d.name), later);
        return false;
      });
  };
  return search(appDir, parts);
}

describe("sağlık kontrolü web yolları", () => {
  const script = readFileSync(join(root, "scripts", "team-check.mts"), "utf8");
  const paths = [...script.matchAll(/checkHttp\(\s*"([^"]+)"/g)].map((m) => m[1]!);

  it("kontrol en az ana ekranı ve ekip verisini istiyor", () => {
    expect(paths).toContain("/");
    expect(paths).toContain("/api/queue");
  });

  it("her yol uygulamada var (kaldırılan sayfa kontrolde kalmaz)", () => {
    expect(paths.filter((y) => !hasPath(y))).toEqual([]);
  });

  it("yol eşleyici kaldırılan adresleri yakalar", () => {
    expect(hasPath("/ekip")).toBe(false);
    expect(hasPath("/api/team/atolye")).toBe(false);
    expect(hasPath("/api/voice/asset/x.wasm")).toBe(true);
  });
});
