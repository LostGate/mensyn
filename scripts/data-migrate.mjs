// Veri dosyası/klasör adları taşıması (üçüncü dalga, 2026-12-04): veri klasöründe kodun yarattığı Türkçe
// adlar İngilizceye taşınır. Eşleme tek kaynaktan: packages/shared/src/yerlesim.mjs (wave: 3).
// Yalnız SOĞUK BAŞLANGIÇTA (scripts/start.ps1, hiçbir servis çalışmazken) çağrılır; koordinatörden ve
// canlı güncellemeden çağrılmaz. Kod o zamana dek iki adı da okur (çözümleyici).
//
//   node scripts/data-migrate.mjs --data <veri> [--dry-run]     taşı (ya da yalnız planı yaz)
//   node scripts/data-migrate.mjs --data <veri> --down <manifest>  manifestteki taşımayı geri alır
//
// Kurallar: eski var + yeni yok ise taşınır; ikisi de varsa atlanır ve raporlanır (üzerine yazılmaz);
// dosyalar önce `<veri>\backups\data-migrate-<damga>\` altına kopyalanır, klasörler kopyasız taşınır;
// manifest `<veri>\migrations\data-migrate-<damga>.json`. İkinci çalıştırma bir şey yapmaz.
// Kapsam dışı: bilgi deposu (`veri/beyin/**`, git ile taşınır), proje içi (`proje:`) girdiler, kanca
// dosyaları (`*-kancasi.mjs`: eski adlar yönlendirme olarak kalır, FOLDERS'ta yoktur).
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  DATA_MIGRATED_MARKER,
  NAME_PATTERNS,
  dataPlaceResolve,
  movingMappings,
  patternMatch,
} from "../packages/shared/src/yerlesim.mjs";

/** Göç bitti işareti: bundan sonra ikisi de yokken yeni ad yaratılır (yerlesim.mjs dataMigrated). */
export const markerPath = (data) => join(data, ...DATA_MIGRATED_MARKER);
function writeMarker(data, now) {
  mkdirSync(dirname(markerPath(data)), { recursive: true });
  writeFileSync(
    markerPath(data),
    `${now.toISOString()}
`,
  );
}

const MANIFEST_PREFIX = "data-migrate-";

/** Bu dalganın taşınacak girdileri: wave 3, bilgi deposu ve proje içi hariç. */
function entries() {
  return movingMappings().filter(
    (e) =>
      e.wave === 3 &&
      !e.proje &&
      !e.anahtar.startsWith("veri/beyin/") &&
      e.anahtar !== "veri/beyin",
  );
}

/** Anahtar parçalarının (veri/ekip/...) üst klasörünün diskteki yolu. */
const parentFolder = (data, parts) => dataPlaceResolve(data, ...parts.slice(1, -1));

/**
 * Taşıma planı (diske yazmaz). Durum: move | missing | conflict.
 * @param {string} data
 */
export function plan(data) {
  const out = [];
  const add = (parent, oldName, newName, key) => {
    const old = join(parent, oldName);
    const next = join(parent, newName);
    const exists = existsSync(old);
    let status = "missing";
    if (exists) status = existsSync(next) ? "conflict" : "move";
    out.push({
      key,
      old,
      new: next,
      status,
      kind: exists ? (statSync(old).isDirectory() ? "dir" : "file") : null,
    });
  };
  for (const e of entries()) add(parentFolder(data, e.eski), e.eski.at(-1), e.yeni, e.anahtar);
  for (const k of NAME_PATTERNS.filter((x) => x.wave === 3 && !x.parent.startsWith("veri/beyin"))) {
    const parent = dataPlaceResolve(data, ...k.parent.split("/").slice(1));
    if (!existsSync(parent)) continue;
    for (const name of readdirSync(parent)) {
      const m = patternMatch(k.parent, name);
      // Aynı kalıp yalnız kendi eşleşmesi için (başka kalıbın adı bu kalıba uymayabilir)
      if (
        m &&
        m.yeni !== name &&
        name.startsWith(k.oldPrefix ?? "") &&
        name.endsWith(k.oldSuffix ?? "")
      )
        add(parent, name, m.yeni, `${k.parent}/${name}`);
    }
  }
  return out;
}

const stamp = (now) => now.toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");

/**
 * Taşır. `dryRun`: hiçbir şey yazmaz. Hata olursa yapılanlar ters sırayla geri alınır.
 * @returns {{ moves: object[], skipped: object[], manifest: string | null }}
 */
export function migrateUp(data, { dryRun = false, now = new Date(), log = () => {} } = {}) {
  const all = plan(data);
  const todo = all.filter((p) => p.status === "move");
  const skipped = all.filter((p) => p.status === "conflict");
  for (const s of skipped)
    log(
      `SKIP (both names exist, nothing overwritten): ${relative(data, s.old)} / ${relative(data, s.new)}`,
    );
  if (dryRun || !todo.length) {
    for (const t of todo)
      log(
        `${dryRun ? "WOULD MOVE" : "MOVE"} ${t.kind}: ${relative(data, t.old)} -> ${relative(data, t.new)}`,
      );
    if (!dryRun && !existsSync(markerPath(data))) writeMarker(data, now);
    return { moves: todo, skipped, manifest: null };
  }
  const id = stamp(now);
  const backupRoot = join(dataPlaceResolve(data, "yedek"), `${MANIFEST_PREFIX}${id}`);
  const manifestPath = join(dataPlaceResolve(data, "tasima"), `${MANIFEST_PREFIX}${id}.json`);
  mkdirSync(dirname(manifestPath), { recursive: true });
  const done = [];
  const save = () =>
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          version: 1,
          created: now.toISOString(),
          data,
          moves: done,
          skipped: skipped.map((s) => relative(data, s.old)),
        },
        null,
        2,
      ),
    );
  try {
    for (const t of todo) {
      const rel = relative(data, t.old);
      const record = { old: rel, new: relative(data, t.new), kind: t.kind, backup: null };
      if (t.kind === "file") {
        record.backup = join(`${MANIFEST_PREFIX}${id}`, rel);
        const target = join(backupRoot, rel);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(t.old, target);
      }
      renameSync(t.old, t.new);
      done.push(record);
      save();
      log(`MOVED ${t.kind}: ${rel} -> ${record.new}`);
    }
  } catch (e) {
    for (const r of done.reverse()) renameSync(join(data, r.new), join(data, r.old));
    throw e;
  }
  writeMarker(data, now);
  return { moves: todo, skipped, manifest: manifestPath };
}

/** Manifesttaki taşımayı tersine çevirir (yeni → eski). Çakışan ya da eksik girdi atlanır. */
export function migrateDown(data, manifestPath, { log = () => {} } = {}) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const reverted = [];
  const skipped = [];
  for (const r of [...manifest.moves].reverse()) {
    const old = join(data, r.old);
    const next = join(data, r.new);
    if (existsSync(next) && !existsSync(old)) {
      renameSync(next, old);
      reverted.push(r.old);
      log(`REVERTED: ${r.new} -> ${r.old}`);
    } else {
      skipped.push(r.old);
      log(`SKIP (${existsSync(old) ? "old name already exists" : "new name missing"}): ${r.new}`);
    }
  }
  // İşaret kalkar: eski kod geri gelirse yeni kod da ikisi yokken eski adı yaratır.
  rmSync(markerPath(data), { force: true });
  return { reverted, skipped };
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(argv) {
  let data = arg(argv, "--data");
  if (!data) {
    const { workspaceRoot } = await import("../packages/nazik/root.mjs");
    const { placeResolve } = await import("../packages/shared/src/yerlesim.mjs");
    data = placeResolve(workspaceRoot(), "veri");
  }
  data = resolve(data);
  const log = (s) => console.log(s);
  if (argv.includes("--down")) {
    const manifest = arg(argv, "--down");
    if (!manifest) throw new Error("Usage: --down <manifest.json>");
    const r = migrateDown(data, resolve(manifest), { log });
    console.log(`Reverted ${r.reverted.length}, skipped ${r.skipped.length}.`);
    return 0;
  }
  const dryRun = argv.includes("--dry-run");
  const r = migrateUp(data, { dryRun, log });
  const word = dryRun ? "would move" : "moved";
  console.log(
    `${dryRun ? "Dry run (nothing written): " : ""}${word} ${r.moves.length}, skipped ${r.skipped.length}${r.manifest ? `, manifest ${r.manifest}` : ""}.`,
  );
  return 0;
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (k) => process.exit(k),
    (e) => {
      console.error(e.message);
      process.exit(1);
    },
  );
}
