// Teslimde yalnız etkilenen kontroller (2026-12-02): değişen dosyalardan hangi npm workspace
// paketlerinin etkilendiğini bulur. Bir paket değişince onu içe aktaran paketler de (zincirleme)
// etkilenir: package.json bağımlılığı ya da kaynakta `@workspace/<ad>` / `<klasör>/…` yolunu içeren
// import/require satırı. Yorumlarda ve metinde geçen yollar sayılmaz (her paket birbirini anıyor,
// sayılınca her değişiklik bütün paketleri etkiliyordu).
// Testlerin seçimi vitest --changed'dedir; bu modül typecheck ve derleme (build:web) içindir.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";

export interface WorkspacePackage {
  /** Depo köküne göre klasör (ör. "apps/web"). */
  dir: string;
  /** package.json adı (ör. "@workspace/web"). */
  name: string;
  typecheck: boolean;
  /** Bu paketin dayandığı paketlerin klasörleri. */
  dependsOn: string[];
}

const readPackageJson = (d: string) =>
  JSON.parse(readFileSync(join(d, "package.json"), "utf8")) as {
    name?: string;
    workspaces?: string[];
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };

/** Kök package.json'daki workspaces kalıplarından paket klasörleri ("apps/*" ya da düz klasör). */
function workspaceDirs(root: string): string[] {
  if (!existsSync(join(root, "package.json"))) return [];
  const dirs: string[] = [];
  for (const pattern of readPackageJson(root).workspaces ?? []) {
    const parent = pattern.endsWith("/*") ? pattern.slice(0, -2) : null;
    const candidates = parent
      ? existsSync(join(root, parent))
        ? readdirSync(join(root, parent)).map((a) => `${parent}/${a}`)
        : []
      : [pattern];
    for (const a of candidates.sort()) if (existsSync(join(root, a, "package.json"))) dirs.push(a);
  }
  return dirs;
}

const SOURCE_GLOBS = ["*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.mjs", "*.cjs", "*.jsx"];
/** POSIX ERE için düz metin kaçışı. */
const escapeEre = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `target`ı (paket adı ya da `klasör/`) içe aktaran izlenen kaynak dosyalar (git grep); git yoksa boş. */
function importersOf(root: string, target: string): string[] {
  // from "…hedef…" · import("…hedef…") · require("…hedef…") · import "…hedef…"
  const pattern = `(from|import|require)[[:space:]]*[(]?[[:space:]]*["'][^"']*${escapeEre(target)}`;
  const r = spawnSync("git", ["grep", "-l", "-E", "-e", pattern, "--", ...SOURCE_GLOBS], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

/**
 * Göreli import'lar (ör. web testindeki "../../../coordinator/src/daily-summary"): dosyanın
 * klasörüne göre çözülür, başka bir pakete düşenler [içe aktaran dosya, çözülen yol] olarak döner.
 * Klasör adı yol metninde tam geçmediği için `${dir}/` araması bunları kaçırıyordu.
 */
function relativeImports(root: string): [string, string][] {
  const pattern = `(from|import|require)[[:space:]]*[(]?[[:space:]]*["']\\.\\.?/[^"']*["']`;
  const r = spawnSync("git", ["grep", "-z", "-o", "-E", "-e", pattern, "--", ...SOURCE_GLOBS], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) return [];
  const out: [string, string][] = [];
  for (const line of r.stdout.split("\n")) {
    const [file, match] = line.split("\0");
    const spec = match?.match(/["']([^"']+)["']/)?.[1];
    if (!file || !spec) continue;
    out.push([file, posix.normalize(posix.join(posix.dirname(normalize(file)), spec))]);
  }
  return out;
}

export function readPackages(root: string): WorkspacePackage[] {
  const dirs = workspaceDirs(root);
  const packages = dirs.map((dir) => {
    const j = readPackageJson(join(root, dir));
    return {
      dir,
      name: j.name ?? dir,
      typecheck: !!j.scripts?.typecheck,
      deps: Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies }),
    };
  });
  const ownerOf = (file: string) => findPackage(file, dirs);
  const dependsOn = new Map(packages.map((p) => [p.dir, new Set<string>()]));
  for (const p of packages) {
    for (const d of p.deps) {
      const target = packages.find((q) => q.name === d);
      if (target && target.dir !== p.dir) dependsOn.get(p.dir)!.add(target.dir);
    }
    // Adıyla ya da klasör yoluyla içe aktarılması (bağımlılık yazılmamış kullanım).
    for (const target of [p.name, `${p.dir}/`]) {
      for (const f of importersOf(root, target)) {
        const s = ownerOf(f);
        if (s && s !== p.dir) dependsOn.get(s)!.add(p.dir);
      }
    }
  }
  for (const [file, target] of relativeImports(root)) {
    const s = ownerOf(file);
    const t = ownerOf(target);
    if (s && t && s !== t) dependsOn.get(s)!.add(t);
  }
  return packages.map(({ dir, name, typecheck }) => ({
    dir,
    name,
    typecheck,
    dependsOn: [...dependsOn.get(dir)!].sort(),
  }));
}

const normalize = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/** Dosyanın ait olduğu paket klasörü (en uzun eşleşme); paket dışıysa null. */
export function findPackage(file: string, dirs: readonly string[]): string | null {
  const f = normalize(file);
  let best: string | null = null;
  for (const d of dirs) if (f.startsWith(`${d}/`) && (!best || d.length > best.length)) best = d;
  return best;
}

export interface AffectedPackages {
  /** Değişen dosyaları içeren paketler ve onlara (zincirleme) dayananlar, sıralı. */
  packages: string[];
  /** Etkilenenlerden typecheck betiği olanlar. */
  typecheckable: string[];
  /** Hiçbir pakete ait olmayan değişen dosyalar (kök betikleri, belgeler, notlar). */
  outsidePackages: string[];
}

export function affectedPackages(
  changed: readonly string[],
  packages: readonly WorkspacePackage[],
): AffectedPackages {
  const dirs = packages.map((p) => p.dir);
  const affected = new Set<string>();
  const outsidePackages: string[] = [];
  for (const f of changed) {
    const p = findPackage(f, dirs);
    if (p) affected.add(p);
    else outsidePackages.push(normalize(f));
  }
  // Ters bağımlılık kapanışı: kümedeki pakete dayanan her paket de etkilenir.
  for (let grew = true; grew;) {
    grew = false;
    for (const p of packages) {
      if (!affected.has(p.dir) && p.dependsOn.some((d) => affected.has(d))) {
        affected.add(p.dir);
        grew = true;
      }
    }
  }
  const sorted = [...affected].sort();
  const typecheckable = sorted.filter((d) => packages.find((p) => p.dir === d)?.typecheck);
  return { packages: sorted, typecheckable: typecheckable, outsidePackages: outsidePackages };
}
