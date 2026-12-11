// Klasör taşıma (İngilizceye geçiş, onay #175): eski Türkçe klasör adlarını yenilerine taşır.
// Eşleme tek kaynaktan: packages/shared/src/yerlesim.mjs (KLASORLER). Kod iki düzende de çalışır
// (yerCoz), bu betik yalnız diski değiştirir.
//
//   node scripts/folder-move.mjs                     kuru çalıştırma: tam taşıma listesi (değişiklik yok)
//   node scripts/folder-move.mjs --uygula            gerçek taşıma (Workspace kapalıyken; günlük yazar)
//   node scripts/folder-move.mjs --geri-al <günlük>  taşımayı günlükten geri alır
//   --kok <yol>    Workspace kökü (varsayılan WORKSPACE_ROOT ya da deponun üstü)
//   --rapor <yol>  kuru çalıştırma raporunun klasörü (varsayılan <sistem>\teslim\dil-gecisi\komut-klasor)
//
// Uygulama sırası: ön denetim → bağlantıları kaydet → taşı (önce iç klasörler) → bağlantıları yeni
// hedefe kur → worktree bağlarını onar → .env / kurulum / .gitignore içeriklerini güncelle. Her adım
// günlüğe yazılır; bir adım başarısız olursa yapılanlar ters sırayla geri alınır.
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { FOLDERS as ALL_FOLDERS, movingMappings } from "../packages/shared/src/yerlesim.mjs";

/** İkinci geçişin (language-switch-2.mjs) adları: kök depolar, worktree ve yedek klasörü, proje hafızası. Bu araç onlara dokunmaz. */
const SECOND_PASS = (key) =>
  ["sistem", "projeler", ".calisma", "depo"].includes(key) || key.startsWith("proje:.hafiza");
/** Üçüncü dalga (wave 3: veri dosyası adları) scripts/data-migrate.mjs'in işi; bu araç dokunmaz. */
const FOLDERS = Object.fromEntries(
  Object.entries(ALL_FOLDERS).filter(([a, t]) => !SECOND_PASS(a) && !t.wave),
);

const LOG_PREFIX = "klasor-tasima-";

/** Ertelenen ve sözlükte olmayan (değişmeyen) adlar raporda ayrı listelenir. */
export function postponed() {
  return Object.entries(FOLDERS)
    .filter(([, t]) => t.ertelendi)
    .map(([key, t]) => ({
      eski: key.replace(/^proje:/, "<depo>/"),
      yeni: t.yeni,
      neden: t.ertelendi,
    }));
}

/** Kök altındaki git depoları: sistem + projeler\* (teslim\ → deliverables\ için). @param {string} kok */
export function repos(root) {
  const out = [];
  const system = join(root, "sistem");
  if (existsSync(join(system, ".git"))) out.push(system);
  const pj = join(root, "projeler");
  if (existsSync(pj))
    for (const e of readdirSync(pj, { withFileTypes: true }))
      if (e.isDirectory() && !e.name.startsWith(".") && existsSync(join(pj, e.name, ".git")))
        out.push(join(pj, e.name));
  return out;
}

/**
 * Mutlak eski yolun taşıma sonrası karşılığı (yalnız eşlemeden; diske bakmaz). Kökün dışındaysa aynen.
 * @param {string} yol
 * @param {string} kok
 * @param {string[]} depoKokleri
 */
export function oldToNew(path, root, repoRoots = []) {
  const full = resolve(path);
  const k = resolve(root);
  const repo = repoRoots
    .map((d) => resolve(d))
    .find(
      (d) =>
        full.toLowerCase() === d.toLowerCase() ||
        full.toLowerCase().startsWith(`${d.toLowerCase()}${sep}`),
    );
  const [base, on] = repo ? [repo, "proje:"] : [k, ""];
  if (!(
    full.toLowerCase() === base.toLowerCase() ||
    full.toLowerCase().startsWith(`${base.toLowerCase()}${sep}`)
  ))
    return path;
  const parts = relative(base, full).split(sep).filter(Boolean);
  let key = "";
  const newValue = parts.map((p) => {
    key = key ? `${key}/${p}` : p;
    const t = FOLDERS[`${on}${key}`];
    return t && !t.ertelendi ? t.yeni : p;
  });
  return join(base, ...newValue);
}

/** Git'e izli dosya sayısı (depo içindeki göreli klasör). */
function trackedCount(repo, rel) {
  try {
    const out = execFileSync("git", ["-C", repo, "ls-files", "-z", "--", rel], {
      encoding: "utf8",
      windowsHide: true,
    });
    return out.split("\0").filter(Boolean).length;
  } catch {
    return 0;
  }
}

/** Sembolik bağlantı / junction mı. */
function isLink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

/** `kok` altında (derinlik sınırlı) bağlantılar; `.git` ve node_modules atlanır. */
function findLinks(root, depth = 4) {
  const out = [];
  const gez = (d, n) => {
    let inputs;
    try {
      inputs = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of inputs) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const p = join(d, e.name);
      if (isLink(p)) out.push(p);
      else if (e.isDirectory() && n > 0) gez(p, n - 1);
    }
  };
  gez(root, depth);
  return out;
}

/** Bağlantının hedefi (mutlak). */
const linkTarget = (p) => resolve(dirname(p), readlinkSync(p));

/**
 * Taşıma planı (diske yazmaz).
 * @param {string} kok
 * @param {{ ev?: string }} [o] ev: Claude Code ev klasörü (bağlantı taraması için)
 */
export function movePlan(root, o = {}) {
  const k = resolve(root);
  const repoRoots = repos(k);
  const moves = [];
  for (const e of movingMappings().filter((x) => !SECOND_PASS(x.anahtar) && !x.wave)) {
    const targets = e.proje ? repoRoots : [k];
    for (const base of targets) {
      const old = join(base, ...e.eski);
      const newValue = join(dirname(old), e.yeni);
      const m = { anahtar: e.anahtar, eski: old, yeni: newValue, durum: "tasinacak", neden: "" };
      if (!existsSync(old)) {
        m.durum = existsSync(newValue) ? "zaten-yeni" : "yok";
      } else if (existsSync(newValue)) {
        m.durum = "cakisma";
        m.neden = "eski ve yeni ad ikisi de var; elle birleştirin";
      } else if (e.proje) {
        const tracked = trackedCount(base, e.eski.join("/"));
        if (tracked) {
          m.durum = "atla";
          m.neden = `git'e izli ${tracked} dosya var; git mv ile ayrı commit gerekir`;
        }
      }
      moves.push(m);
    }
  }
  // Taşınacak yollar altındaki ve Claude Code hafızasındaki bağlantılar: hedefi eski yola gidiyorsa
  // taşımadan sonra yeni hedefle yeniden kurulur.
  const data = join(k, "veri");
  const home = o.ev ?? join(homedir(), ".claude", "projects");
  const candidates = existsSync(data) ? findLinks(data) : [];
  if (existsSync(home))
    for (const d of readdirSync(home)) {
      const p = join(home, d, "memory");
      if (isLink(p)) candidates.push(p);
    }
  for (const d of repoRoots) {
    const t = join(d, "teslim");
    if (existsSync(t)) candidates.push(...findLinks(t, 2));
  }
  const links = [];
  for (const path of candidates) {
    const target = linkTarget(path);
    const newPath = oldToNew(path, k, repoRoots);
    const newTarget = oldToNew(target, k, repoRoots);
    if (newPath !== path || newTarget !== target)
      links.push({ yol: path, hedef: target, yeniYol: newPath, yeniHedef: newTarget });
  }
  // veri\worktrees altındaki git worktree'leri: veri taşınınca bağları onarılır.
  const worktrees = [];
  const wt = join(data, "worktrees");
  if (existsSync(wt))
    for (const e of readdirSync(wt, { withFileTypes: true }))
      if (
        e.isDirectory() &&
        existsSync(join(wt, e.name, ".git")) &&
        statSync(join(wt, e.name, ".git")).isFile()
      )
        worktrees.push({
          yol: join(wt, e.name),
          yeniYol: oldToNew(join(wt, e.name), k, repoRoots),
        });
  // İçerik düzenlemeleri (uygulamada okunur; eski içerik günlüğe yazılır).
  const edits = [];
  const env = join(k, "sistem", ".env");
  if (existsSync(env)) {
    const lines = readFileSync(env, "utf8")
      .split(/\r?\n/)
      .filter((s) => /^[A-Z_]+=/.test(s))
      .filter((s) => {
        const v = s.slice(s.indexOf("=") + 1).trim();
        return /^[A-Za-z]:[\\/]/.test(v) && oldToNew(v, k, repoRoots) !== v;
      });
    if (lines.length)
      edits.push({
        dosya: env,
        aciklama: `.env yolları: ${lines.map((s) => s.split("=")[0]).join(", ")}`,
      });
  }
  const setup = join(data, "kurulum.json");
  if (existsSync(setup)) {
    const profile = JSON.parse(readFileSync(setup, "utf8").replace(/^\uFEFF/, ""))?.yollar?.profil;
    const t = profile ? FOLDERS[`veri/${profile}`] : null;
    if (t && !t.ertelendi)
      edits.push({
        dosya: oldToNew(setup, k, repoRoots),
        aciklama: `kurulum yollar.profil: ${profile} → ${t.yeni}`,
      });
  }
  const gi = join(data, "beyin", ".gitignore");
  if (existsSync(gi))
    edits.push({ dosya: oldToNew(gi, k, repoRoots), aciklama: "beyin .gitignore: klasör adları" });
  return {
    kok: k,
    depolar: repoRoots,
    tasimalar: moves,
    baglar: links,
    worktreeler: worktrees,
    duzenlemeler: edits,
    ertelenenler: postponed(),
  };
}

/** Workspace açık mı: terminal sunucusu ya da koordinatör süreci yaşıyorsa. */
export function openProcesses(root) {
  const out = [];
  for (const name of ["ekip", "team"]) {
    const f = join(root, "veri", name, "terminal-sunucusu.json");
    if (!existsSync(f)) continue;
    try {
      const pid = Number(JSON.parse(readFileSync(f, "utf8"))?.pid);
      if (pid > 0) {
        process.kill(pid, 0);
        out.push(`terminal sunucusu (PID ${pid})`);
      }
    } catch {
      /* süreç yok */
    }
  }
  return out;
}

/** .env satırlarındaki mutlak yolları çevirir. */
function convertEnv(text, root, repoRoots) {
  return text.replace(
    /^([A-Z_]+=)([A-Za-z]:[\\/][^\r\n]*)$/gm,
    (_, a, v) => a + oldToNew(v.trim(), root, repoRoots),
  );
}

/** beyin .gitignore satırlarındaki klasör adlarını çevirir. */
function convertGitignore(text) {
  return text.replace(/^(!?\/)([^/\r\n*]+)/gm, (s, on, name) => {
    const t = FOLDERS[`veri/beyin/${name}`];
    return t && !t.ertelendi ? `${on}${t.yeni}` : s;
  });
}

/** Junction (Windows) ya da sembolik bağlantı kurar. */
function createLink(path, target) {
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, process.platform === "win32" ? "junction" : "dir");
}

/** Bağlantıyı kaldırır (hedefe dokunmaz). */
function removeLink(path) {
  try {
    unlinkSync(path);
  } catch {
    rmdirSync(path);
  }
}

function repairWorktree(path) {
  execFileSync("git", ["worktree", "repair"], { cwd: path, stdio: "pipe", windowsHide: true });
}

/**
 * Planı uygular. Günlük her adımda yazılır; hata olursa yapılanlar geri alınır ve hata fırlatılır.
 * @param {ReturnType<typeof movePlan>} plan
 * @param {{ gunluk?: string, log?: (s: string) => void, surecDenetimi?: boolean }} [o]
 */
export function apply(plan, o = {}) {
  const log = o.log ?? (() => {});
  const conflict = plan.tasimalar.filter((t) => t.durum === "cakisma");
  if (conflict.length)
    throw new Error(
      `Çakışma var, taşıma yapılmadı:\n${conflict.map((t) => `  ${t.eski} ↔ ${t.yeni}`).join("\n")}`,
    );
  if (o.surecDenetimi !== false) {
    const open = openProcesses(plan.kok);
    if (open.length) throw new Error(`Mensyn açık (${open.join(", ")}): önce Kapanış ile kapatın.`);
  }
  const logPath =
    o.gunluk ??
    join(plan.kok, `${LOG_PREFIX}${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const g = {
    surum: 1,
    kok: plan.kok,
    depolar: plan.depolar,
    baslangic: new Date().toISOString(),
    adimlar: [],
    bitti: false,
  };
  const write = () => writeFileSync(logPath, JSON.stringify(g, null, 2));
  write();
  try {
    // 1. Bağlantıları kaldır (taşınırken kopmuş hedefe bakmasın; sonra yeni hedefle kurulur)
    for (const b of plan.baglar) {
      removeLink(b.yol);
      g.adimlar.push({ tur: "bag-kaldir", yol: b.yol, hedef: b.hedef });
      write();
    }
    // 2. Taşı (plan derinden sığa sıralı)
    for (const t of plan.tasimalar.filter((x) => x.durum === "tasinacak")) {
      renameSync(t.eski, t.yeni);
      g.adimlar.push({ tur: "tasi", eski: t.eski, yeni: t.yeni });
      write();
      log(`taşındı: ${t.eski} → ${t.yeni}`);
    }
    // 3. Bağlantıları yeni yerinde, yeni hedefle kur
    for (const b of plan.baglar) {
      createLink(b.yeniYol, b.yeniHedef);
      g.adimlar.push({ tur: "bag-kur", yol: b.yeniYol, hedef: b.yeniHedef });
      write();
      log(`bağlantı: ${b.yeniYol} → ${b.yeniHedef}`);
    }
    // 4. Worktree bağları
    for (const w of plan.worktreeler) {
      repairWorktree(w.yeniYol);
      g.adimlar.push({ tur: "worktree", eski: w.yol, yeni: w.yeniYol });
      write();
      log(`worktree onarıldı: ${w.yeniYol}`);
    }
    // 5. İçerikler (eski içerik günlükte)
    for (const d of plan.duzenlemeler) {
      if (!existsSync(d.dosya)) continue;
      const old = readFileSync(d.dosya, "utf8");
      let newValue = old;
      if (basename(d.dosya) === ".env") newValue = convertEnv(old, plan.kok, plan.depolar);
      else if (basename(d.dosya) === ".gitignore") newValue = convertGitignore(old);
      else {
        const j = JSON.parse(old.replace(/^\uFEFF/, ""));
        const t = FOLDERS[`veri/${j?.yollar?.profil}`];
        if (t) j.yollar.profil = t.yeni;
        newValue = `${JSON.stringify(j, null, 2)}\n`;
      }
      if (newValue === old) continue;
      g.adimlar.push({ tur: "icerik", dosya: d.dosya, eski: old });
      write();
      writeFileSync(d.dosya, newValue);
      log(`güncellendi: ${d.dosya}`);
    }
    g.bitti = true;
    g.bitis = new Date().toISOString();
    write();
    return logPath;
  } catch (e) {
    log(`HATA: ${e.message}; yapılanlar geri alınıyor`);
    revertSteps(g.adimlar, log);
    g.geriAlindi = true;
    g.hata = String(e.message);
    write();
    throw e;
  }
}

/** Günlük adımlarını ters sırayla geri alır. */
function revertSteps(steps, log) {
  const errors = [];
  for (const a of [...steps].reverse()) {
    try {
      if (a.tur === "icerik") writeFileSync(a.dosya, a.eski);
      else if (a.tur === "bag-kur") removeLink(a.yol);
      else if (a.tur === "tasi") renameSync(a.yeni, a.eski);
      else if (a.tur === "bag-kaldir") createLink(a.yol, a.hedef);
      else if (a.tur === "worktree") {
        /* taşıma geri alındıktan sonra onarılır (aşağıda) */
      }
      // içerik adımında `eski` dosyanın eski içeriğidir (.env anahtarları); günlüğe yalnız yol yazılır
      log(
        `geri alındı: ${a.tur} ${a.tur === "icerik" ? a.dosya : (a.eski ?? a.yol ?? a.dosya ?? "")}`,
      );
    } catch (e) {
      errors.push(`${a.tur}: ${e.message}`);
    }
  }
  for (const a of steps.filter((x) => x.tur === "worktree")) {
    try {
      repairWorktree(a.eski);
    } catch (e) {
      errors.push(`worktree ${a.eski}: ${e.message}`);
    }
  }
  if (errors.length) throw new Error(`Geri almada hata:\n${errors.join("\n")}`);
}

/** Günlükten taşımayı geri alır. */
export function revert(logPath, o = {}) {
  const log = o.log ?? (() => {});
  const g = JSON.parse(readFileSync(logPath, "utf8"));
  if (g.geriAlindi) throw new Error("Bu günlük zaten geri alınmış.");
  if (o.surecDenetimi !== false) {
    const open = openProcesses(g.kok).concat(newOpenProcesses(g.kok));
    if (open.length) throw new Error(`Mensyn açık (${open.join(", ")}): önce Kapanış ile kapatın.`);
  }
  revertSteps(g.adimlar, log);
  g.geriAlindi = true;
  g.geriAlinma = new Date().toISOString();
  writeFileSync(logPath, JSON.stringify(g, null, 2));
}

/** Taşınmış düzende terminal sunucusu açık mı. */
function newOpenProcesses(root) {
  const f = join(root, "data", "team", "terminal-sunucusu.json");
  if (!existsSync(f)) return [];
  try {
    const pid = Number(JSON.parse(readFileSync(f, "utf8"))?.pid);
    if (pid > 0) {
      process.kill(pid, 0);
      return [`terminal sunucusu (PID ${pid})`];
    }
  } catch {
    /* süreç yok */
  }
  return [];
}

const STATUS_NAME = {
  tasinacak: "taşınacak",
  "zaten-yeni": "zaten yeni adda",
  yok: "diskte yok",
  cakisma: "ÇAKIŞMA",
  atla: "atlanacak",
};

/** Kuru çalıştırma raporu (Markdown). */
export function reportText(plan) {
  const g = (p) => relative(plan.kok, p) || ".";
  const say = (d) => plan.tasimalar.filter((t) => t.durum === d).length;
  const line = [
    "# Klasör taşıma planı (kuru çalıştırma)",
    "",
    `Kök: \`${plan.kok}\` · Oluşturma: ${new Date().toISOString()}`,
    "",
    `Özet: ${say("tasinacak")} taşınacak · ${say("zaten-yeni")} zaten yeni adda · ${say("yok")} diskte yok · ${say("atla")} atlanacak · ${say("cakisma")} çakışma · ${plan.baglar.length} bağlantı · ${plan.worktreeler.length} worktree · ${plan.duzenlemeler.length} içerik düzenlemesi`,
    "",
    "Uygulama: Mensyn kapalıyken `node scripts/folder-move.mjs --uygula`. Geri alma: `node scripts/folder-move.mjs --geri-al <kök>\\klasor-tasima-<zaman>.json`.",
    "",
    "## Taşımalar (önce iç klasörler)",
    "",
    "| # | Eski | Yeni | Durum |",
    "|---|---|---|---|",
    ...plan.tasimalar.map(
      (t, i) =>
        `| ${i + 1} | \`${g(t.eski)}\` | \`${basename(t.yeni)}\` | ${STATUS_NAME[t.durum]}${t.neden ? ` (${t.neden})` : ""} |`,
    ),
    "",
    "## Bağlantılar (junction)",
    "",
    ...(plan.baglar.length
      ? plan.baglar.map(
          (b) => `- \`${b.yol}\` → \`${b.hedef}\` ⇒ \`${b.yeniYol}\` → \`${b.yeniHedef}\``,
        )
      : ["Yeniden kurulacak bağlantı yok."]),
    "",
    "## Worktree onarımı",
    "",
    ...(plan.worktreeler.length
      ? plan.worktreeler.map((w) => `- \`${g(w.yol)}\` → \`${g(w.yeniYol)}\` (git worktree repair)`)
      : ["Onarılacak worktree yok."]),
    "",
    "## İçerik düzenlemeleri",
    "",
    ...(plan.duzenlemeler.length
      ? plan.duzenlemeler.map((d) => `- \`${g(d.dosya)}\`: ${d.aciklama}`)
      : ["Yok."]),
    "",
    "## Ertelenenler (bu taşımada yok)",
    "",
    ...plan.ertelenenler.map((e) => `- \`${e.eski}\` → \`${e.yeni}\`: ${e.neden}`),
    "",
    "## Taşıma sonrası elle bakılacaklar",
    "",
    "- Veritabanında ve kayıtlarda eski mutlak yollar (onay kartı önizlemeleri, teslim kayıtları) kalır; sonuç dosyası çözümü bunları yeni yere yönlendirir (`kayitliYolCoz`). Diğer okuyucular doğrulanmadı.",
    "- Beyin bir git deposu: klasör adları değişince `beyin kaydet` ile kaydedin.",
    "- `~\\.claude\\settings.json` izin listesine yeni komut adları eklenmeli (ayrı dosya: izin-kurallari.md).",
    "",
  ];
  return line.join("\n");
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(argv) {
  const { workspaceRoot } = await import("../packages/nazik/root.mjs");
  const root = resolve(arg(argv, "--kok") ?? workspaceRoot());
  const log = (s) => console.log(s);
  if (argv.includes("--geri-al")) {
    const logPath = arg(argv, "--geri-al");
    if (!logPath) throw new Error("Kullanım: --geri-al <günlük.json>");
    revert(resolve(logPath), { log });
    console.log("Geri alındı.");
    return 0;
  }
  const plan = movePlan(root);
  if (argv.includes("--uygula")) {
    const logPath = apply(plan, { log });
    console.log(`Taşıma tamam. Günlük: ${logPath}`);
    return 0;
  }
  const { projectPlaceResolve: resolveProjectPlace } =
    await import("../packages/shared/src/yerlesim.mjs");
  const report = resolve(
    arg(argv, "--rapor") ??
      join(
        resolveProjectPlace(join(root, "sistem"), "teslim", { kok: root }),
        "dil-gecisi",
        "komut-klasor",
      ),
  );
  mkdirSync(report, { recursive: true });
  writeFileSync(join(report, "tasima-plani.md"), reportText(plan));
  writeFileSync(join(report, "tasima-plani.json"), JSON.stringify(plan, null, 2));
  console.log(reportText(plan));
  console.log(
    `\nKuru çalıştırma: diskte değişiklik yapılmadı. Rapor: ${join(report, "tasima-plani.md")}`,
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
