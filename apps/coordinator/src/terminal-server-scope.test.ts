// Terminal sunucusu canlı güncellemede yeniden başlamaz; kodu eskidiyse günlük yenilemede yeniden açılır.
// "Eskidi mi" kararı elle tutulan TERMINAL_SUNUCUSU_YOLLARI listesine bakar. 2026-11-16: listede
// is-sahibi.ts yoktu, sunucu kanca betiğini eski koduyla diske yazmaya devam etti. Bu test,
// terminaller.ts'in yerel import kapsamındaki her dosyanın listede olduğunu denetler.
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TERMINAL_SERVER_PATHS } from "./live-update";
import { repoRoot } from "./env";

// `import type` çalışma anında yüklenmez: sayılmaz.
const IMPORT =
  /(?:import|export)\s(?!type\s)[^'"]*?from\s+["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/g;

function localScope(entry: string): string[] {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(IMPORT)) {
      const r = m[1] ?? m[2]!;
      const base = resolve(dirname(f), r);
      const candidate = [
        `${base}.ts`,
        base.replace(/\.js$/, ".ts"),
        base,
        resolve(base, "index.ts"),
      ].find((p) => p.endsWith(".ts") && existsSync(p));
      if (candidate) stack.push(candidate);
    }
  }
  return [...seen].map((f) => relative(repoRoot, f).replace(/\\/g, "/")).sort();
}

// 2026-12-04: @workspace/prompts listede yoktu (yalnız göreli importlar sayılıyordu); prompts/ekip →
// team olunca eski sunucu ENOENT verdi ve canlı güncelleme bunu görmedi.
const PACKAGE_IMPORT = /(?:import|export)\s(?!type\s)[^'"]*?from\s+["']@workspace\/([a-z0-9-]+)/g;

describe("terminal sunucusu yol listesi", () => {
  it("terminals.ts kapsamının yüklediği her @workspace paketini kapsar", () => {
    const scope = localScope(resolve(repoRoot, "apps/coordinator/src/terminals.ts"));
    const pkgs = new Set<string>();
    for (const f of scope)
      for (const m of readFileSync(resolve(repoRoot, f), "utf8").matchAll(PACKAGE_IMPORT))
        pkgs.add(`packages/${m[1]}/`);
    expect(pkgs.has("packages/prompts/")).toBe(true);
    expect([...pkgs].filter((p) => !TERMINAL_SERVER_PATHS.includes(p))).toEqual([]);
  });

  it("terminals.ts'in import ettiği her yerel dosyayı kapsar", () => {
    const scope = localScope(resolve(repoRoot, "apps/coordinator/src/terminals.ts"));
    expect(scope.length).toBeGreaterThan(5);
    const missing = scope.filter(
      (d) => !TERMINAL_SERVER_PATHS.some((y) => (y.endsWith("/") ? d.startsWith(y) : d === y)),
    );
    expect(missing).toEqual([]);
  });
});
