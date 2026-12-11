import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGACY_API_PATHS } from "./legacy-api-paths";

const api = join(__dirname, "..", "app", "api");
/** "/api/a/:b/:c*" -> app/api/a/[b]/[...c]/route.ts(x) var mı */
const routeExists = (path: string): boolean => {
  const parts = path
    .replace(/^\/api\//, "")
    .split("/")
    .map((p) =>
      p.endsWith("*") ? `[...${p.slice(1, -1)}]` : p.startsWith(":") ? `[${p.slice(1)}]` : p,
    );
  return ["route.ts", "route.tsx"].some((f) => existsSync(join(api, ...parts, f)));
};

describe("eski API yolları", () => {
  it("her eski yol var olan bir uca gider; eski adla klasör kalmamıştır", () => {
    expect(LEGACY_API_PATHS.length).toBeGreaterThan(50);
    expect(LEGACY_API_PATHS.filter(([, to]) => !routeExists(to))).toEqual([]);
    expect(LEGACY_API_PATHS.filter(([from]) => routeExists(from))).toEqual([]);
  });

  it("kaynak ve hedef aynı parametreleri taşır", () => {
    const params = (p: string) => (p.match(/:[a-z]+\*?/g) ?? []).sort().join(",");
    expect(LEGACY_API_PATHS.filter(([from, to]) => params(from) !== params(to))).toEqual([]);
  });
});
