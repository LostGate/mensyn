// `npm run typecheck`: her paketin typecheck'i aynı anda çalışır (npm --workspaces sırayla çalıştırıyordu;
// teslimde ~4-8 dk sürüyordu, 2026-10-20 birleştirme hızı ölçümü). Denetim aynı: typecheck betiği olan her
// paket çalışır, biri bile hata verirse çıkış kodu 1. Çıktı paket paket, bitiş sırasıyla yazılır.
// `npm run typecheck -- apps/web packages/db`: yalnız bu paketler (teslimde etkilenenler, 2026-12-02).
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { workerThreadLimit } from "../packages/shared/src/makine.mjs";

// TYPECHECK_ROOT: testlerde başka bir depo kökü.
const root =
  (process.env.TYPECHECK_ROOT ?? process.env.TYPECHECK_KOK) || resolve(import.meta.dirname, "..");
const readJson = (d) => JSON.parse(readFileSync(join(d, "package.json"), "utf8"));

/** Kök package.json'daki "apps/*" gibi kalıplardan typecheck betiği olan paket klasörleri. */
export function typecheckPaketleri(directory = root) {
  const packages = [];
  for (const pattern of readJson(directory).workspaces ?? []) {
    const parent = pattern.endsWith("/*") ? pattern.slice(0, -2) : null;
    const candidates = parent
      ? existsSync(join(directory, parent))
        ? readdirSync(join(directory, parent)).map((a) => join(parent, a))
        : []
      : [pattern];
    for (const a of candidates.sort()) {
      const d = join(directory, a);
      if (!existsSync(join(d, "package.json"))) continue;
      if (readJson(d).scripts?.typecheck) packages.push(a.replaceAll("\\", "/"));
    }
  }
  return packages;
}

/**
 * Paketin typecheck komutu. Betik düz `tsc …` ise tsc doğrudan node ile çalışır (kabuk ve iç npm yok):
 * paket başına cmd → npm → cmd zinciri kalkar; her süreç açılışı yoğun makinede saniyeler sürüyordu ve
 * npm script'i başlatmadan bekleyen süreçler askı gibi görünüyordu (2026-12-04). Diğer betikler (ör.
 * `next typegen && tsc`) eskisi gibi `npm run typecheck`. stdin kapalı: alt süreç girdi beklemesin.
 */
export function typecheckCommand(paket, directory = root) {
  const script = String(readJson(join(directory, paket)).scripts?.typecheck ?? "").trim();
  const tsc = join(directory, "node_modules", "typescript", "bin", "tsc");
  const m = /^tsc(\s+[\w\s./=-]*)?$/.exec(script);
  if (m && existsSync(tsc))
    return {
      cmd: process.execPath,
      args: [tsc, ...(m[1] ?? "").trim().split(/\s+/).filter(Boolean)],
      shell: false,
    };
  return { cmd: "npm run typecheck", args: [], shell: true };
}

function run(paket) {
  const bas = Date.now();
  return new Promise((done) => {
    let output = "";
    const k = typecheckCommand(paket);
    const p = spawn(k.cmd, k.args, {
      cwd: join(root, paket),
      shell: k.shell,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const add = (b) => (output += b.toString("utf8"));
    p.stdout.on("data", add);
    p.stderr.on("data", add);
    p.on("error", (e) => done({ paket, ok: false, cikti: String(e), sure: Date.now() - bas }));
    p.on("close", (code) => done({ paket, ok: code === 0, cikti: output, sure: Date.now() - bas }));
  });
}

/** Argümanla verilen klasörlere süzer (ters bölü ve sondaki / önemsiz); bilinmeyen klasör hatadır. */
export function filter(packages, requested) {
  if (!requested.length) return packages;
  const norm = (p) => p.replaceAll("\\", "/").replace(/\/+$/, "");
  const selected = requested.map(norm);
  const unknown = selected.filter((p) => !packages.includes(p));
  if (unknown.length) throw new Error(`typecheck betiği olmayan paket: ${unknown.join(", ")}`);
  return packages.filter((p) => selected.includes(p));
}

async function main() {
  const packages = filter(typecheckPaketleri(), process.argv.slice(2));
  const concurrency = Math.max(1, Math.min(packages.length, workerThreadLimit()));
  const order = [...packages];
  const results = [];
  const worker = async () => {
    for (let p = order.shift(); p; p = order.shift()) {
      const r = await run(p);
      results.push(r);
      const seconds = (r.sure / 1000).toFixed(0);
      console.log(`${r.ok ? "✓" : "✗"} ${r.paket} typecheck (${seconds} sn)`);
      if (!r.ok) console.log(r.cikti.trim());
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main();
