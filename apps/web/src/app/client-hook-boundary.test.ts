// Sunucu bileşeni istemci kancası çağıramaz: "use client" modülünden gelen `useX()` sunucuda çağrılırsa
// Next çizimde "Attempted to call useX() from the server" diye çöker (2026-12-01, kart ayrıntısı #161:
// decisions.tsx içinde useRolAdi). Bu test `src` altındaki "use client" olmayan her modülü tarar; bir
// istemci modülünden içe aktarılan `use*` adı orada çağrılıyorsa düşer. Ayrıca React'in durum
// kancalarını (useState, useEffect…) sunucu modülünde çağırmayı da yakalar.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "..");

function files(root: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(root)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(root, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith(".d.ts"))
      out.push(path);
  }
  return out;
}

const isClient = (source: string) =>
  /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/.test(source);

function resolveRef(sender: string, token: string): string | null {
  let base: string;
  if (token.startsWith("@/")) base = join(SRC, token.slice(2));
  else if (token.startsWith(".")) base = resolve(dirname(sender), token);
  else return null;
  for (const uz of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
    const y = base + uz;
    if (existsSync(y) && statSync(y).isFile()) return y;
  }
  return null;
}

const REACT_CLIENT = new Set([
  "useState",
  "useEffect",
  "useLayoutEffect",
  "useReducer",
  "useRef",
  "useContext",
  "useSyncExternalStore",
  "useTransition",
  "useOptimistic",
  "useActionState",
]);

/** "use client" olmayan modüldeki, istemci kancası çağrıları: `dosya: kanca` listesi. */
function violations(): string[] {
  const all = files(SRC);
  const client = new Set(all.filter((d) => isClient(readFileSync(d, "utf8"))));
  const found: string[] = [];
  const importPattern = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g;
  for (const d of all) {
    if (client.has(d)) continue;
    const source = readFileSync(d, "utf8");
    const body = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    for (const m of body.matchAll(importPattern)) {
      const [, names, token] = m;
      const target = resolveRef(d, token!);
      const isReact = token === "react";
      if (!isReact && !(target && client.has(target))) continue;
      for (const part of names!.split(",")) {
        const p = part.trim().replace(/^type\s+/, "");
        if (!p || part.trim().startsWith("type ")) continue;
        const local = p
          .split(/\s+as\s+/)
          .pop()!
          .trim();
        const real = p.split(/\s+as\s+/)[0]!.trim();
        if (!/^use[A-Z]/.test(real)) continue;
        if (isReact && !REACT_CLIENT.has(real)) continue;
        if (new RegExp(`\\b${local}\\s*\\(`).test(body.replace(m[0], ""))) {
          found.push(`${d.slice(SRC.length + 1).replace(/\\/g, "/")}: ${real}`);
        }
      }
    }
  }
  return found;
}

describe("sunucu/istemci sınırı", () => {
  it("sunucu modülü istemci kancası çağırmıyor", () => {
    expect(violations()).toEqual([]);
  });

  it("kart ayrıntısı rol adını istemci bileşeniyle çizer", () => {
    // Ayrıntı bileşeni ?kart=N sayfasında sunucuda da çizilir (decisions.tsx → card-detail-view.tsx).
    const k = readFileSync(join(SRC, "components/approvals/card-detail-view.tsx"), "utf8");
    expect(isClient(k)).toBe(false);
    expect(k).not.toMatch(/useRoleName/);
    expect(k).toMatch(/<OpenerRole rol=\{card\.role\} \/>/);
    expect(isClient(readFileSync(join(SRC, "components/meeting/opening-role.tsx"), "utf8"))).toBe(
      true,
    );
  });
});
