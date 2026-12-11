// Açık kaynak dışa aktarım: sistem deposundan geçmişsiz, tek commit'lik temiz bir depo üretir.
//
// Kullanım (sistem deposunda):
//   node scripts/temiz-kurulum/export.mjs [--ref main] [--cikti <klasör>] [--zip <dosya.zip>]
//     [--terimler <dosya>] [--terimsiz]
// Kişiye özel terimler (ad, makine, proje adları) depoda değil: varsayılan <kök>\data\private\publish-terms.json
// (biçim clean.mjs parseTerms). Dosya yoksa betik durur; --terimsiz yalnız genel kurallarla çalıştırır.
//
// Çıktı (varsayılan <kök>\data\temp\mensyn-disa-aktarim):
//   system\           temiz depo (.git: tek commit, yazar "Mensyn <workspace@localhost>")
//   iz-taramasi.md    paketin her dosyasının (yol + metin) kişisel iz taraması
//   haric-dosyalar.txt
// --zip verilirse system\ (.git dahil, node_modules hariç) zip'lenir, yanına KURULUM.txt konur.
// Tarama bir iz bulursa commit ve zip üretilmez (çıkış kodu 1); rapor yine yazılır.
// Bu betik hiçbir şeyi uzağa göndermez (push yok).
import { placeResolve } from "../../packages/shared/src/yerlesim.mjs";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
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
import {
  cleanText,
  excludedSummary,
  isOpenExcluded,
  loadTerms,
  scan,
  stripSeedInserts,
} from "./clean.mjs";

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
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", windowsHide: true, ...opts }).trim();
const git = (...a) => run("git", ["-C", repo, ...a]);

const mainRepo = resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"), "..");
const root = resolve(mainRepo, "..");
const termsFile = resolve(
  arg("terimler", join(placeResolve(root, "veri"), "private", "publish-terms.json")),
);
if (!loadTerms(termsFile) && !process.argv.includes("--terimsiz")) {
  console.error(
    `Terim dosyası yok: ${termsFile}. Kişiye özel terimler olmadan dışa aktarım yapılmaz (--terimsiz ile zorlanır).`,
  );
  process.exit(1);
}
const ref = arg("ref", "main");
const commit = git("rev-parse", "--short", ref);
const output = resolve(
  arg("cikti", join(placeResolve(root, "veri", "gecici"), "mensyn-disa-aktarim")),
);
const zipPath = arg("zip", "");
const system = join(output, "system");

// Yalnız bu betiğin kendi çıktı klasörü yeniden kurulur.
if (existsSync(system)) rmSync(system, { recursive: true, force: true });
mkdirSync(system, { recursive: true });

// 1) İzlenen dosyalar, geçmişsiz.
const tmp = mkdtempSync(join(tmpdir(), "ws-acik-"));
const raw = join(tmp, "ham");
mkdirSync(raw);
const tar = join(tmp, "kaynak.tar");
execFileSync("git", ["-C", repo, "archive", "--format=tar", "-o", tar, ref], { windowsHide: true });
execFileSync(TAR, ["-xf", tar, "-C", raw], { windowsHide: true });

function files(base, alt = "") {
  const result = [];
  for (const name of readdirSync(join(base, alt))) {
    const path = alt ? `${alt}/${name}` : name;
    if (statSync(join(base, path)).isDirectory()) result.push(...files(base, path));
    else result.push(path);
  }
  return result;
}

// 2) Hariç tut, temizle, yaz.
const excluded = [];
function write(path, content) {
  const target = join(system, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
function copyClean(sourceRoot, sourcePath) {
  const buffer = readFileSync(join(sourceRoot, sourcePath));
  // Dosya adı da temizlenir (ör. drizzle _journal.json etiketi içerikle aynı kalsın).
  const path = cleanText(sourcePath);
  if (buffer.includes(0)) return write(path, buffer);
  let text = cleanText(buffer.toString("utf8"));
  if (/^packages\/db\/drizzle\/\d{4}_[^/]+\.sql$/.test(path)) text = stripSeedInserts(text);
  write(path, text);
}
for (const path of files(raw)) {
  if (isOpenExcluded(path)) excluded.push(path);
  else copyClean(raw, path);
}
rmSync(tmp, { recursive: true, force: true });

// 3) Genel şablonlar (sahibe özel CLAUDE.md yerine) ve temiz kurulum ayarı.
const templates = join(here, "paket", "acik");
for (const path of files(templates).filter((p) => p !== "KURULUM.txt")) copyClean(templates, path);
const exampleEnv = join(system, ".env.example");
writeFileSync(
  exampleEnv,
  readFileSync(exampleEnv, "utf8").replace(
    /\s*$/,
    "\n\n# Temiz kurulum: örnek proje eklenmez.\nWORKSPACE_SAMPLE_PROJECT=0\n",
  ),
);
const migrations = join(system, "packages", "db", "drizzle");
for (const { tag } of JSON.parse(readFileSync(join(migrations, "meta", "_journal.json"), "utf8"))
  .entries)
  if (!existsSync(join(migrations, `${tag}.sql`))) throw new Error(`Göç dosyası eksik: ${tag}.sql`);

// 4) Tarama: paketteki her dosyanın yolu ve (ikili değilse) metni.
const findings = [];
const shipped = files(system);
let textCount = 0;
for (const path of shipped) {
  for (const b of scan(path)) findings.push({ dosya: path, ...b, satir: 0 });
  const buffer = readFileSync(join(system, path));
  if (buffer.includes(0)) {
    // İkili dosyada da düz metin olarak geçen ad/e-posta/makine izi aranır (üst veri).
    const latin = buffer.toString("latin1");
    for (const b of scan(latin, path).filter((x) => x.kural !== "eposta" && x.kural !== "telefon"))
      findings.push({ dosya: path, ...b, metin: `(ikili) ${b.kural}` });
    continue;
  }
  textCount++;
  for (const b of scan(buffer.toString("utf8"), path)) findings.push({ dosya: path, ...b });
}

mkdirSync(output, { recursive: true });
const report = [
  `# Açık kaynak dışa aktarım: iz taraması`,
  "",
  `Kaynak: sistem deposu \`${ref}\` (${commit}), git geçmişi yok. Paketteki dosya: ${shipped.length} (metin: ${textCount}).`,
  `Kurallar: genel (e-posta, kullanıcı klasörü yolu, API anahtarı/token, tailnet adı, Tailscale IP, telefon; \`clean.mjs\` RULES) ve depo dışındaki terim dosyası (ad, makine ve proje adları): ${existsSync(termsFile) ? "okundu" : "YOK (--terimsiz)"}. İkili dosyalarda e-posta ve telefon dışındaki kurallar.`,
  "",
  `## Sonuç: ${findings.length === 0 ? "0 eşleşme (temiz)" : `${findings.length} eşleşme: commit ve zip üretilmedi`}`,
  "",
  ...findings.map((b) => `- \`${b.dosya}:${b.satir}\` [${b.kural}] ${b.metin}`),
  "",
  "## Pakete girmeyenler",
  "",
  `${excluded.length} dosya: ${excludedSummary(excluded) || "yok"}. Tam liste: \`haric-dosyalar.txt\`.`,
  "",
  "## Pakette değiştirilenler",
  "",
  "- `CLAUDE.md`: sahibe özel kurallar yerine genel metin (`scripts/temiz-kurulum/paket/acik/CLAUDE.md`); `docs/decisions.md` boş şablon.",
  "- Kişi, e-posta, makine ve proje adları genel karşılıklarla (terim dosyasındaki `degisimler`).",
  "- Göçlerdeki tohum satırları (INSERT) çıkarıldı; tablolar aynı. `.env.example`: `WORKSPACE_SAMPLE_PROJECT=0`.",
  "",
].join("\n");
writeFileSync(join(output, "iz-taramasi.md"), report);
writeFileSync(join(output, "haric-dosyalar.txt"), excluded.join("\n") + "\n");
if (findings.length > 0) {
  console.error(
    `Tarama ${findings.length} iz buldu; commit ve zip yok. Rapor: ${join(output, "iz-taramasi.md")}`,
  );
  process.exit(1);
}

// 5) Tek commitlik yeni depo. Yazar kimliği sahibin git ayarından gelmez.
const g = (...a) =>
  run("git", [
    "-C",
    system,
    "-c",
    "user.name=Mensyn",
    "-c",
    "user.email=workspace@localhost",
    ...a,
  ]);
run("git", ["init", "-q", "-b", "main", system]);
g("add", "-A");
g("commit", "-q", "-m", "Initial commit");
const newCommit = g("rev-parse", "--short", "HEAD");

// 6) İsteğe bağlı zip: system\ (.git dahil). node_modules henüz yok; varsa dışarıda kalır.
if (zipPath) {
  const target = resolve(zipPath);
  mkdirSync(dirname(target), { recursive: true });
  if (existsSync(target)) rmSync(target);
  execFileSync(TAR, ["-a", "-cf", target, "--exclude=node_modules", "-C", output, "system"], {
    windowsHide: true,
  });
  copyFileSync(join(templates, "KURULUM.txt"), join(dirname(target), "KURULUM.txt"));
  console.log(`Zip: ${target}`);
}
console.log(
  `Tarama temiz (${shipped.length} dosya). Depo: ${system} (${newCommit}). Rapor: ${relative(root, join(output, "iz-taramasi.md"))}`,
);
