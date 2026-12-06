// Makineye bağlı ayarlar tek yerde (düz JS: nazik, cad, eda ve betikler TS içe aktaramaz).
// - İş parçacığı sınırı: test, derleme ve render'ın kullanacağı en çok iş parçacığı. Dizüstü sunucuda
//   (16 mantıksal çekirdek) ısınıp kapanmasın diye 6; WORKSPACE_IS_PARCACIGI ile değişir.
// - Sürümlü kurulum: Blender/KiCad gibi programlar sürüm klasörüne kurulur ("Blender 5.3", "KiCad\10.0");
//   sabit sürüm yolu başka makinede tutmaz, en yeni sürüm aranır. Kullanıcıya kurulum (%LOCALAPPDATA%)
//   ve makineye kurulum (%ProgramFiles%) ikisi de denenir.
import { existsSync, readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";

/** Varsayılan üst sınır (dizüstü sunucu kararı, veri/makineler/laptop-cyborg15.md). */
export const WORKER_THREAD_CEILING = 6;

/**
 * Test/derleme/render iş parçacığı sınırı: WORKSPACE_IS_PARCACIGI (≥1) ya da min(çekirdek, 6).
 * @param {NodeJS.ProcessEnv} [env]
 * @param {number} [cekirdek]
 */
export function workerThreadLimit(env = process.env, core = availableParallelism()) {
  const n = Math.floor(Number(env.WORKSPACE_IS_PARCACIGI));
  if (Number.isFinite(n) && n >= 1) return n;
  return Math.max(1, Math.min(core, WORKER_THREAD_CEILING));
}

/** "5.10" > "5.9": sürüm parçalarını sayı olarak karşılaştırır (azalan sıralama için). */
export function versionCompare(a, b) {
  const pa = String(a).match(/\d+/g)?.map(Number) ?? [];
  const pb = String(b).match(/\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] ?? -1) - (pa[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

/**
 * Sürüm klasörlerinden en yenisinde `dosya` olan yol. `tabanlar`: sürüm klasörlerini içeren klasörler;
 * `kalip`: sürüm klasörü adı (ör. /^Blender \d/); `dosya`: sürüm klasörüne göre yol (ör. "blender.exe").
 * @param {string[]} tabanlar
 * @param {RegExp} kalip
 * @param {string} dosya
 * @param {{ var?: (p: string) => boolean, listele?: (d: string) => string[] }} [fs]
 * @returns {string | null}
 */
export function versionedSetup(bases, pattern, file, fs = {}) {
  const exists = fs.var ?? existsSync;
  const list =
    fs.listele ??
    ((d) => {
      try {
        return readdirSync(d);
      } catch {
        return [];
      }
    });
  const candidates = [];
  for (const base of bases) {
    if (!base || !exists(base)) continue;
    for (const name of list(base)) {
      if (!pattern.test(name)) continue;
      const path = join(base, name, file);
      if (exists(path)) candidates.push({ ad: name, yol: path });
    }
  }
  candidates.sort((x, y) => versionCompare(x.ad, y.ad));
  return candidates[0]?.yol ?? null;
}

/** Program kurulum kökleri: makineye (%ProgramFiles%) ve kullanıcıya (%LOCALAPPDATA%\Programs). */
export function programRoots(env = process.env) {
  return [
    env.ProgramFiles || "C:/Program Files",
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Programs") : null,
  ].filter(Boolean);
}

/**
 * Blender: BLENDER_PATH, yoksa en yeni "Blender Foundation\Blender x.y\blender.exe".
 * @param {NodeJS.ProcessEnv} [env]
 * @param {Parameters<typeof versionedSetup>[3]} [fs]
 */
export function blenderPath(env = process.env, fs = {}) {
  const exists = fs.var ?? existsSync;
  if (env.BLENDER_PATH && exists(env.BLENDER_PATH)) return env.BLENDER_PATH;
  const bases = programRoots(env).map((k) => join(k, "Blender Foundation"));
  return versionedSetup(bases, /^Blender \d/i, "blender.exe", fs);
}

/**
 * KiCad bin klasörü: KICAD_BIN, yoksa en yeni "KiCad\<sürüm>\bin" (kicad-cli.exe olan).
 * @param {NodeJS.ProcessEnv} [env]
 * @param {Parameters<typeof versionedSetup>[3]} [fs]
 */
export function kicadBinPath(env = process.env, fs = {}) {
  const exists = fs.var ?? existsSync;
  if (env.KICAD_BIN && exists(join(env.KICAD_BIN, "kicad-cli.exe"))) return env.KICAD_BIN;
  const bases = programRoots(env).map((k) => join(k, "KiCad"));
  const cli = versionedSetup(bases, /^\d/, join("bin", "kicad-cli.exe"), fs);
  return cli ? join(cli, "..") : null;
}
