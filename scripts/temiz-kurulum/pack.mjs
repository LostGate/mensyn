// Temiz kurulum ve güncelleme paketlerini üretir (kişisel veri olmadan, git geçmişi olmadan).
//
// Kullanım (sistem deposunda):  npm run paket
//   node scripts/temiz-kurulum/pack.mjs [--ref main] [--cikti <klasör>] [--surum <ad>] [--tur buro]
//
// --tur buro: Excel/rapor ağırlıklı büro sürümü (koordinatör + 2 asistan, büro istemleri, Raporlar klasörü,
// rapor şablonları dizini; dönüşüm buro/convert.mjs, kılavuz buro/KILAVUZ.md). Zip adları "workspace-buro-…".
//
// Çıktı (varsayılan <kök>\veri\ciktilar\temiz-kurulum):
//   workspace-kurulum-<sürüm>.zip     → yeni bilgisayar: KUR.cmd
//   workspace-guncelleme-<sürüm>.zip  → kurulu bilgisayar: GUNCELLE.cmd (yalnız sistem kodu)
//   KILAVUZ.md, tarama-raporu.md
// Tarama bir iz bulursa zip üretilmez (çıkış kodu 1); rapor yine yazılır.
import { placeResolve } from "../../packages/shared/src/yerlesim.mjs";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyOffice } from "./buro/convert.mjs";
import { cleanText, excludedSummary, isExcluded, loadTerms, scan } from "./clean.mjs";

const TAR =
  process.platform === "win32"
    ? join(process.env.SystemRoot || "C:/Windows", "System32", "tar.exe")
    : "tar";
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

function arg(name, defaultValue) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : defaultValue;
}

const git = (...a) =>
  execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", windowsHide: true }).trim();
// Ana checkout'un üstü kök (worktree'den çalışsa da C:\Workspace).
const mainRepo = resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"), "..");
const root = resolve(mainRepo, "..");
// Kişiye özel terimler depo dışında (yoksa yalnız genel kurallar: e-posta, yol, anahtar, tailnet, telefon).
const termsFile = resolve(
  arg("terimler", join(placeResolve(root, "veri"), "private", "publish-terms.json")),
);
if (!loadTerms(termsFile))
  console.warn(`Terim dosyası yok (${termsFile}); yalnız genel kurallarla taranıyor.`);
const ref = arg("ref", "main");
const commit = git("rev-parse", "--short", ref);
const date = new Date().toISOString().slice(0, 10);
const version = arg("surum", `${date}-${commit}`);
const output = resolve(arg("cikti", join(placeResolve(root, "veri", "ciktilar"), "temiz-kurulum")));
const tur = arg("tur", "tam");
if (!["tam", "buro"].includes(tur)) throw new Error(`Bilinmeyen sürüm türü: ${tur} (tam | buro)`);
const prefix = tur === "buro" ? "workspace-buro" : "workspace";
const office = join(here, "buro");

const tmp = mkdtempSync(join(tmpdir(), "ws-paket-"));
const raw = join(tmp, "ham");
const system = join(tmp, "sistem");
mkdirSync(raw);
mkdirSync(system);

// 1) Yalnız izlenen dosyalar, geçmişsiz (git archive).
const tar = join(tmp, "kaynak.tar");
execFileSync("git", ["-C", repo, "archive", "--format=tar", "-o", tar, ref], { windowsHide: true });
execFileSync(TAR, ["-xf", tar, "-C", raw], { windowsHide: true });

function files(rootDirectory, alt = "") {
  const result = [];
  for (const name of readdirSync(join(rootDirectory, alt))) {
    const path = alt ? `${alt}/${name}` : name;
    if (statSync(join(rootDirectory, path)).isDirectory())
      result.push(...files(rootDirectory, path));
    else result.push(path);
  }
  return result;
}

// 2) Hariç tut + metinleri temizle (ikili dosya: NUL içerir, olduğu gibi kopyalanır).
const findings = [];
let number = 0;
function write(targetRoot, path, content) {
  const target = join(targetRoot, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
function copyClean(targetRoot, sourceRoot, sourcePath, label, targetPath = sourcePath) {
  const buffer = readFileSync(join(sourceRoot, sourcePath));
  // Dosya adı da temizlenir; içerikte geçen ad (ör. drizzle _journal.json etiketi) ile aynı kalsın.
  const path = cleanText(targetPath);
  for (const b of scan(path)) findings.push({ dosya: `${label}${path}`, ...b, satir: 0 });
  if (buffer.includes(0)) {
    write(targetRoot, path, buffer);
    return;
  }
  const text = cleanText(buffer.toString("utf8"));
  for (const b of scan(text, path)) findings.push({ dosya: `${label}${path}`, ...b });
  write(targetRoot, path, text);
  number++;
}
const excluded = [];
for (const path of files(raw)) {
  if (isExcluded(path)) excluded.push(path);
  else copyClean(system, raw, path, "sistem/");
}

// 3) Boş şablonlar (çıkarılan dosyaların yerine) ve sürüm.
const template = join(here, "paket", "sablonlar");
for (const path of files(join(template, "sistem")))
  copyClean(system, join(template, "sistem"), path, "sistem/");
writeFileSync(join(system, "SURUM.txt"), `${version}\n`);
// Temizlik sonrası göç günlüğündeki her etiketin dosyası olmalı (ad değişimi ikisini ayırmasın).
const migrations = join(system, "packages", "db", "drizzle");
for (const { tag } of JSON.parse(readFileSync(join(migrations, "meta", "_journal.json"), "utf8"))
  .entries)
  if (!existsSync(join(migrations, `${tag}.sql`))) throw new Error(`Göç dosyası eksik: ${tag}.sql`);
// Temiz kurulumda örnek (kişisel) proje eklenmez.
const exampleEnv = join(system, ".env.example");
writeFileSync(
  exampleEnv,
  readFileSync(exampleEnv, "utf8").replace(
    /\s*$/,
    "\n\n# Temiz kurulum: örnek proje eklenmez.\nWORKSPACE_SAMPLE_PROJECT=0\n",
  ),
);

// 3b) Büro sürümü: ekip, istemler ve iş türleri büro işine göre (kaynak istemler de taramadan geçer).
if (tur === "buro")
  applyOffice(system, (target, source) =>
    copyClean(system, dirname(source), relative(dirname(source), source), "buro/", target),
  );

// 4) Paket klasörleri.
const paket = join(here, "paket");
const setup = join(tmp, "Workspace-Kurulum");
const update = join(tmp, "Workspace-Guncelleme");
const manual = tur === "buro" ? office : paket;
for (const name of ["KUR.cmd", "install.ps1", "GUNCELLE.cmd", "update.ps1"])
  copyClean(setup, paket, name, "paket/");
copyClean(setup, manual, "KILAVUZ.md", "kilavuz/");
// Kullanıcı şablonları sistem kodunda (scripts/setup-templates, depodan kurulum da kullanır); temizlenmiş kopyadan.
cpSync(join(system, "scripts", "setup-templates"), join(setup, "sablonlar"), { recursive: true });
if (tur === "buro")
  for (const path of files(join(office, "kullanici")))
    copyClean(join(setup, "sablonlar"), join(office, "kullanici"), path, "buro/sablonlar/");
for (const name of ["GUNCELLE.cmd", "update.ps1"]) copyClean(update, paket, name, "paket/");
copyClean(update, manual, "KILAVUZ.md", "kilavuz/");
for (const k of [setup, update]) {
  writeFileSync(join(k, "SURUM.txt"), `${version}\n`);
  writeFileSync(join(k, "TUR.txt"), `${tur}\n`);
}
cpSync(system, join(setup, "sistem"), { recursive: true });
// Güncelleme sistemin kendi hafızasına (.memory; eski adı .hafiza) dokunmaz.
cpSync(system, join(update, "sistem"), {
  recursive: true,
  filter: (k) => !/^\.(?:memory|hafiza)(?:[\\/]|$)/.test(relative(system, k)),
});

// 5) Rapor.
mkdirSync(output, { recursive: true });
const report = [
  `# Temiz kurulum taraması — ${version}${tur === "buro" ? " (büro sürümü)" : ""}`,
  "",
  `Kaynak: sistem deposu \`${ref}\` (${commit}), git geçmişi yok. Taranan metin dosyası: ${number}.`,
  `Taranan: ad, e-posta, kullanıcı klasörü yolu, API anahtarı/token, tailnet/makine adı, telefon, kişisel proje adları.`,
  "",
  `## Sonuç: ${findings.length === 0 ? "temiz (0 bulgu)" : `${findings.length} bulgu — paket üretilmedi`}`,
  "",
  ...findings.map((b) => `- \`${b.dosya}:${b.satir}\` [${b.kural}] ${b.metin}`),
  "",
  "## Pakete girmeyenler",
  "",
  "- Hafıza, profil, projeler, `veri\\` (veritabanı, onay/kuyruk geçmişi, sohbetler, sırlar, anahtarlar), `.env`, oturumlar (`~\\.claude`) — bunlar depo dışında, hiç okunmadı.",
  `- Depodan çıkarılan ${excluded.length} dosya (plan, yol haritası, araştırma notları, teslim dosyaları, sistemin kendi hafızası, bu paketleme aracı): ${excludedSummary(excluded) || "yok"}. Tam liste: \`haric-dosyalar${tur === "buro" ? "-buro" : ""}-${version}.txt\`.`,
  "",
  "## Genelleştirilenler",
  "",
  '- Kişi adı → "Yönetici" (istemler, arayüz metinleri, yorumlar, testler); profil dosyası `data\\owner-profile.md`.',
  "- Test verisindeki e-posta, tailnet ve makine adları sahte değerlerle; kişisel proje adları genel adlarla değişti.",
  "- Veritabanı ilk açılışta örnek proje eklemez (`WORKSPACE_SAMPLE_PROJECT=0`).",
  "",
].join("\n");
const ek = tur === "buro" ? "-buro" : "";
writeFileSync(join(output, `tarama-raporu${ek}.md`), report);
writeFileSync(join(output, `haric-dosyalar${ek}-${version}.txt`), excluded.join("\n") + "\n");

if (findings.length > 0) {
  console.error(
    `Tarama ${findings.length} iz buldu; paket üretilmedi. Rapor: ${join(output, `tarama-raporu${ek}.md`)}`,
  );
  if (!process.argv.includes("--birak")) rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}

// 6) Zip (Windows tar.exe -a zip yazar).
function zip(folder, name) {
  const target = join(output, name);
  if (existsSync(target)) rmSync(target);
  execFileSync(
    TAR,
    ["-a", "-cf", target, "-C", dirname(folder), relative(dirname(folder), folder)],
    {
      windowsHide: true,
    },
  );
  return target;
}
const z1 = zip(setup, `${prefix}-kurulum-${version}.zip`);
const z2 = zip(update, `${prefix}-guncelleme-${version}.zip`);
cpSync(join(manual, "KILAVUZ.md"), join(output, `KILAVUZ${ek}.md`));
if (process.argv.includes("--birak")) console.log(`Ara klasör: ${tmp}`);
else rmSync(tmp, { recursive: true, force: true });
console.log(`Tarama temiz (${number} dosya).\n${z1}\n${z2}`);
