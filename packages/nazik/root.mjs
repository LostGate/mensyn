// Workspace kökü, veri yolları ve kullanıcının hitabı (düz JS: nazik ve yazıcı TS içe aktaramaz).
// Kök: WORKSPACE_ROOT, yoksa bu dosyanın üstünde `veri` klasörü olan ilk klasör (ana checkout da
// worktree de `<kök>\…\packages\nazik` altında durur). Hitap `<veri>\kurulum.json`'dan
// (şema packages/shared/src/kurulum.ts; burada yalnız ad okunur).
import { dataPlaceResolve, placeResolve } from "../shared/src/yerlesim.mjs";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { caseSuffix } from "../shared/src/tr-ek.mjs";

/** @param {NodeJS.ProcessEnv} [env] */
export function workspaceRoot(env = process.env) {
  if (env.WORKSPACE_ROOT) return resolve(env.WORKSPACE_ROOT);
  let d = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const parent = dirname(d);
    if (parent === d) break;
    d = parent;
    if (existsSync(join(d, "veri")) || existsSync(join(d, "data"))) return d;
  }
  // Veri klasörü hiç yoksa (yeni kurulum): deponun bir üstü.
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
}

/**
 * `<kök>\veri\…`; eski/yeni klasör adı diskte hangisi varsa (veri → data, nazik.json → throttle.json …).
 * @param {...string} part
 */
export const dataPath = (...part) =>
  dataPlaceResolve(placeResolve(workspaceRoot(), "veri"), ...part);

/** @type {{ path: string, mtimeMs: number, ad: string } | null} */
let cache = null;

/**
 * Kullanıcının hitabı (`kurulum.json` → kullanici.hitap || kullanici.ad); `ek` verilirse hâl ekiyle.
 * Dosya yoksa ya da okunamazsa "Kullanıcı".
 * @param {import("../shared/src/tr-ek.mjs").CaseSuffix} [patch]
 */
export function salutation(patch) {
  const explicit = process.env.SETUP_DATA ?? process.env.KURULUM_VERI;
  const data = explicit ? resolve(explicit) : dataPath();
  const path = dataPlaceResolve(data, "kurulum.json");
  let name = "Kullanıcı";
  try {
    const mtimeMs = statSync(path).mtimeMs;
    if (cache?.path === path && cache.mtimeMs === mtimeMs) name = cache.ad;
    else {
      const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
      const k = JSON.parse(text)?.kullanici ?? {};
      const found = [k.hitap, k.ad].find((v) => typeof v === "string" && v.trim());
      name = found ? found.trim() : name;
      cache = { path, mtimeMs, ad: name };
    }
  } catch {
    // Dosya yok ya da bozuk: varsayılan ad.
  }
  return patch ? caseSuffix(name, patch) : name;
}
