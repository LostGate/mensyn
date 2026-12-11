// Dil geçişi, talimatlar + klasörler tek geçişte (#142). Çevrilmiş talimatlar (sistem ve beyin dalları)
// ile klasör taşıma aynı anda canlıya girer: Workspace kapalıyken (scripts/stop.ps1) çalışır, arada hiçbir ajan açık değildir;
// sonunda eski kök klasörün (`veri`) yerine bir bekçi dosyası konur, eski yola yazma yüksek sesle başarısız olur.
//
//   node scripts/language-switch.mjs                       kuru çalıştırma: ön denetim + plan (değişiklik yok)
//   node scripts/language-switch.mjs --uygula --onayli-sistem <sha> --onayli-beyin <sha>
//   node scripts/language-switch.mjs --geri-al <günlük>    geçişi günlükten geri alır (Workspace kapalıyken)
//   --kok <yol>          Workspace kökü (varsayılan WORKSPACE_ROOT ya da deponun üstü)
//   --rol <rol>          dalların sahibi (varsayılan calisan4); dal adı --dal (varsayılan <rol>/talimat-ceviri)
//   --kontrol-yok        sistem dalının teslimde tam testini atlar (yalnız kopya kökte deneme için)
//   --ev <yol>           Claude Code projeler klasörü (hafıza bağlantıları; deneme için boş klasör)
//
// Sıra: 1 ön denetim → 2 sistem dalını teslim (main üzerine kur, tam test, ff birleştir) → 3 beyin ana
// checkout'u: çeviri dalında bulunan kural düzenlemelerini geri yükle, kalan izli değişiklikleri kaydet →
// 4 beyin dalını teslim → 5 klasör taşıma (folder-move.mjs) → 6 kimlik dosyaları: veri tarafını beyindeki
// İngilizce dosyaya sabit bağlantıyla bağla → 7 beyin klasör adı değişikliklerini commit'le → 8 bekçi dosyası.
// Her adım günlüğe yazılır; bir adım başarısız olursa yapılanlar ters sırayla geri alınır.
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { placeResolve } from "../packages/shared/src/yerlesim.mjs";
import {
  openProcesses,
  revert as revertFolders,
  movePlan,
  apply as applyFolders,
} from "./folder-move.mjs";
import { knowledgeBaseTargets, scanFiles, report } from "./instruction-scan.mjs";

const SYSTEM = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOG_PREFIX = "dil-gecisi-";

/** Eski kök klasörün yerine konan bekçi dosyasının içeriği. */
export const WATCHER_TEXT = `Mensyn moved to English folder names (language switch #142).
This file stands where the old "veri" folder was, so writing to old paths fails loudly.
Use data\\ (temp, references, knowledge …). Roll back: node sistem\\scripts\\language-switch.mjs --geri-al <log>.
`;

/**
 * Kimlik dosyaları: beyin kopyası (git'e izli, çeviri dalında İngilizce) ve veri tarafı (istemlerin okuduğu).
 * `kaynak`: çevirinin yapıldığı Türkçe veri dosyasının SHA-256'sı. Veri tarafı bundan farklıysa (çeviriden
 * sonra profile satır eklendiyse) geçiş durur: yeni satır önce çeviriye taşınmalı.
 */
export const IDENTITY = [
  {
    beyin: ["veri", "beyin", "kimlik", "yonetici-profili.md"],
    veri: ["veri", "yonetici-profili.md"],
    kaynak: "d742520bb1e628c704050a408276d42df43b2a636b1599fc5a4ffef156f5d8b5",
  },
  {
    beyin: ["veri", "beyin", "kimlik", "tasarim-kurallari.md"],
    veri: ["veri", "tasarim-kurallari.md"],
    kaynak: "b664e7fb2c0a2a86817d283e3cf2d49ce691066ec765a5a02035f3a0e275856f",
  },
];

const summary = (b) => createHash("sha256").update(b).digest("hex");

function git(cwd, args, o = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    ...o,
  }).trim();
}
function tryGit(cwd, args) {
  try {
    return { ok: true, out: git(cwd, args) };
  } catch (e) {
    return { ok: false, out: String(e.stderr || e.message) };
  }
}
/**
 * Verilen yollardan .gitignore'un yok saydıkları (izli olmayanlar). `git add -- <yol>` yok sayılan bir yolu
 * açıkça adlandırınca hata verir (veri\beyin\referanslar bağlantısı: `/referanslar` → `/references`).
 */
export function ignoredPaths(repo, paths) {
  if (!paths.length) return [];
  const r = spawnSync("git", ["check-ignore", "--", ...paths], {
    cwd: repo,
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0 && r.status !== 1)
    throw new Error(`git check-ignore başarısız (${repo}): ${String(r.stderr).trim()}`);
  return r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}
/** Beyin kökünün doğrudan çocuklarından taşınacak olanlar (7. adımın commit'e eklediği yollar). */
function brainRootMoves(folder, brainMain) {
  const b = resolve(brainMain).toLowerCase();
  return folder.tasimalar.filter(
    (t) => t.durum === "tasinacak" && resolve(dirname(t.eski)).toLowerCase() === b,
  );
}
/** Aralıktaki commit'lerin patch-id'leri: Map<commit, patch-id> (boş commit'ler kendi hash'iyle). */
function patchIds(cwd, interval) {
  const commits = git(cwd, ["rev-list", interval]).split(/\r?\n/).filter(Boolean);
  const m = new Map(commits.map((c) => [c, `bos:${c}`]));
  if (!commits.length) return m;
  const difference = git(
    cwd,
    ["log", "-p", "--no-color", "--no-ext-diff", "--format=commit %H", interval],
    { maxBuffer: 1 << 28 },
  );
  const output = execFileSync("git", ["patch-id", "--stable"], {
    cwd,
    input: `${difference}\n`,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1 << 28,
  });
  for (const line of output.split(/\r?\n/)) {
    const [id, c] = line.trim().split(/\s+/);
    if (id && c && m.has(c)) m.set(c, id);
  }
  return m;
}
/** Dosyanın bir commit'teki ham içeriği (yoksa null). */
function gosterBuf(cwd, rev, path) {
  try {
    return execFileSync("git", ["show", `${rev}:${path}`], {
      cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

/** Ana checkout'ta dalın açık olduğu worktree (yoksa null). */
function findWorktree(main, branch) {
  const out = git(main, ["worktree", "list", "--porcelain"]);
  let path = null;
  for (const s of out.split(/\r?\n/)) {
    if (s.startsWith("worktree ")) path = s.slice(9);
    else if (s === `branch refs/heads/${branch}`) return resolve(path);
  }
  return null;
}

/** İzli değişiklikler (göreli yol, durum). Ad değişikliği algılanmaz. */
function trackedChanges(repo) {
  // Çıktı kırpılmaz: ilk satırın baştaki boşluğu durum sütununun parçası.
  const out = execFileSync(
    "git",
    ["status", "--porcelain", "--untracked-files=no", "--no-renames"],
    {
      cwd: repo,
      encoding: "utf8",
      windowsHide: true,
    },
  );
  return out
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map((s) => ({ durum: s.slice(0, 2).trim(), yol: s.slice(3).replace(/^"|"$/g, "") }));
}

/**
 * Ön denetim ve plan (diske yazmaz). Hata listesi boşsa uygulanabilir.
 * @param {{ kok: string, rol?: string, dal?: string, onayliSistem?: string, onayliBeyin?: string, ev?: string, kimlik?: typeof IDENTITY }} o
 */
export function transitionPlan(o) {
  const root = resolve(o.kok);
  const role = o.rol ?? "calisan4";
  const branch = o.dal ?? `${role}/talimat-ceviri`;
  const errors = [];
  const warnings = [];
  const systemMain = join(root, "sistem");
  const brainMain = placeResolve(root, "veri", "beyin");
  const repo = (name, main, approved) => {
    const d = {
      ad: name,
      ana: main,
      dal: branch,
      worktree: null,
      uc: null,
      anaUc: null,
      ileride: 0,
    };
    if (!existsSync(join(main, ".git"))) {
      errors.push(`${name}: git deposu yok (${main})`);
      return d;
    }
    const end = tryGit(main, ["rev-parse", "--verify", `refs/heads/${branch}`]);
    if (!end.ok) {
      errors.push(`${name}: ${branch} dalı yok`);
      return d;
    }
    d.uc = end.out;
    d.anaUc = git(main, ["rev-parse", "HEAD"]);
    const mainBranch = git(main, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (mainBranch !== "main" && mainBranch !== "master")
      errors.push(`${name}: ana checkout main'de değil (${mainBranch})`);
    d.ileride = Number(git(main, ["rev-list", "--count", `HEAD..${branch}`]));
    if (!d.ileride)
      warnings.push(
        `${name}: ${branch} dalında main'de olmayan commit yok (zaten birleşmiş olabilir)`,
      );
    d.worktree = findWorktree(main, branch);
    if (!d.worktree) errors.push(`${name}: ${branch} dalı hiçbir worktree'de açık değil`);
    else if (trackedChanges(d.worktree).length)
      errors.push(`${name}: worktree'de commit'lenmemiş değişiklik var (${d.worktree})`);
    if (
      approved &&
      !d.uc.startsWith(approved) &&
      tryGit(main, ["merge-base", "--is-ancestor", `${approved}`, branch]).ok === false
    )
      errors.push(`${name}: onaylı commit ${approved} dalda değil`);
    return d;
  };
  const system = repo("sistem", systemMain, o.onayliSistem);
  const brain = repo("beyin", brainMain, o.onayliBeyin);
  if (system.uc && trackedChanges(systemMain).length)
    errors.push(`sistem: ana checkout temiz değil (${systemMain})`);

  // Beyin ana checkout'undaki izli değişiklikler: kural/kimlik dosyası ise çeviri dalının bir commit'inde
  // birebir bulunmalı (yoksa çeviriden sonra değişmiştir); diğerleri (dersler …) kaydedilir.
  const restore = [];
  const save = [];
  if (brain.uc) {
    const branchCommits = git(brainMain, ["rev-list", `HEAD..${branch}`])
      .split(/\r?\n/)
      .filter(Boolean);
    for (const d of trackedChanges(brainMain)) {
      if (
        /^(kurallar|kimlik|rules|identity)\//.test(d.yol) ||
        /^(BEYIN-NASIL|INDEX)\.md$/.test(d.yol)
      ) {
        const path = join(brainMain, d.yol);
        const content = existsSync(path) ? readFileSync(path) : null;
        const found =
          content && branchCommits.some((c) => gosterBuf(brainMain, c, d.yol)?.equals(content));
        if (found) restore.push(d.yol);
        else
          errors.push(
            `beyin: ${d.yol} çeviriden sonra değişmiş (dalda yok); önce çeviriye taşıyın`,
          );
      } else save.push(d.yol);
    }
  }

  // Kimlik: veri tarafı çevirinin kaynağıyla (ya da zaten İngilizce sürümle) aynı olmalı.
  const identityDefinition = o.kimlik ?? IDENTITY;
  const identity = identityDefinition.map((k) => {
    const data = placeResolve(root, ...k.veri);
    const bey = placeResolve(root, ...k.beyin);
    const rel = relative(brainMain, bey).split("\\").join("/");
    const english = brain.uc ? gosterBuf(brainMain, branch, rel) : null;
    const status = { veri: data, beyin: bey, goreli: rel, kaynak: k.kaynak };
    if (!existsSync(data)) errors.push(`kimlik: ${data} yok`);
    else {
      const o2 = summary(readFileSync(data));
      if (o2 !== k.kaynak && !(english && o2 === summary(english)))
        errors.push(
          `kimlik: ${data} çeviriden sonra değişmiş; yeni satırı ${rel} çevirisine taşıyın, KIMLIK özetini güncelleyin`,
        );
    }
    return status;
  });

  const folder = movePlan(root, o.ev ? { ev: o.ev } : {});
  for (const t of folder.tasimalar.filter((x) => x.durum === "cakisma"))
    errors.push(`klasör çakışması: ${t.eski} ↔ ${t.yeni}`);

  // 7. adımın provası: beyin kökünden taşınan klasörler eski adlarıyla `git add --dry-run` ile denenir.
  // .gitignore satırları ad ad çevrildiği için eski adın yok sayılma durumu yeni adınkiyle aynıdır.
  let brainIgnore = [];
  if (brain.uc) {
    const names = brainRootMoves(folder, brainMain).map((t) => basename(t.eski));
    try {
      brainIgnore = ignoredPaths(brainMain, names);
      const toAdd = names.filter((a) => !brainIgnore.includes(a));
      const r = tryGit(brainMain, ["add", "--dry-run", "-A", "--", ...toAdd]);
      if (toAdd.length && !r.ok)
        errors.push(`beyin: klasör adı commit'i provada düştü: ${r.out.trim()}`);
      const u = tryGit(brainMain, ["add", "--dry-run", "-u"]);
      if (!u.ok) errors.push(`beyin: git add -u provada düştü: ${u.out.trim()}`);
    } catch (e) {
      errors.push(`beyin: commit provası yapılamadı: ${e.message}`);
    }
  }
  const watcher = join(root, "veri");
  const open = openProcesses(root);
  if (open.length)
    errors.push(
      `Mensyn açık (${open.join(", ")}): önce powershell -ExecutionPolicy Bypass -File C:\\Workspace\\sistem\\scripts\\stop.ps1 ile kapatın`,
    );
  return {
    kok: root,
    rol: role,
    dal: branch,
    sistem: system,
    beyin: brain,
    geriYukle: restore,
    kaydet: save,
    kimlik: identity,
    kimlikTanim: identityDefinition,
    klasor: folder,
    beyinYoksay: brainIgnore,
    bekci: watcher,
    hatalar: errors,
    uyarilar: warnings,
  };
}

export function planText(p) {
  const g = (x) => relative(p.kok, x) || ".";
  const move = p.klasor.tasimalar.filter((t) => t.durum === "tasinacak").length;
  return [
    `Kök: ${p.kok} · dal: ${p.dal}`,
    `1. sistem: ${p.sistem.ileride} commit (${p.sistem.uc?.slice(0, 7) ?? "?"}) → main ${p.sistem.anaUc?.slice(0, 7) ?? "?"} · worktree ${p.sistem.worktree ? g(p.sistem.worktree) : "yok"}`,
    `2. beyin: geri yüklenecek ${p.geriYukle.length} kural dosyası (dalda var)${p.geriYukle.length ? `: ${p.geriYukle.join(", ")}` : ""}; kaydedilecek ${p.kaydet.length} izli dosya${p.kaydet.length ? `: ${p.kaydet.join(", ")}` : ""}`,
    `3. beyin: ${p.beyin.ileride} commit (${p.beyin.uc?.slice(0, 7) ?? "?"}) → main ${p.beyin.anaUc?.slice(0, 7) ?? "?"} · worktree ${p.beyin.worktree ? g(p.beyin.worktree) : "yok"}`,
    `4. klasör taşıma: ${move} taşıma, ${p.klasor.baglar.length} bağlantı, ${p.klasor.worktreeler.length} worktree, ${p.klasor.duzenlemeler.length} içerik`,
    `5. kimlik: ${p.kimlik.map((k) => g(k.veri)).join(", ")} → beyindeki İngilizce dosyaya sabit bağlantı`,
    `6. beyin: klasör adı değişiklikleri commit'lenir${p.beyinYoksay?.length ? ` (yok sayılan, commit'e girmez: ${p.beyinYoksay.join(", ")})` : ""}`,
    `7. bekçi dosyası: ${g(p.bekci)}`,
    ...p.uyarilar.map((u) => `UYARI: ${u}`),
    ...(p.hatalar.length
      ? ["", "Geçiş yapılamaz:", ...p.hatalar.map((h) => `  - ${h}`)]
      : ["", "Ön denetim temiz."]),
  ].join("\n");
}

/**
 * Ekip terminallerinin ortamındaki yollar (`<kök>\sistem\.env`: DB_PATH, WORKTREE_DIR, LOG_DIR). Geçiş
 * Workspace kapalıyken düz PowerShell'den koşar; teslim, olağan teslimle (ekip terminali) aynı ortamı görsün.
 * Ortamda zaten varsa ortamdaki kazanır.
 */
export function teamPaths(root) {
  const path = join(root, "sistem", ".env");
  if (!existsSync(path)) return {};
  const env = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*(DB_PATH|WORKTREE_DIR|LOG_DIR)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return env;
}

/** `calisma teslim`i dalın worktree'sinde çalıştırır (bu deponun CLI'sı, verilen kökle). */
function submit(p, d, o) {
  const args = [
    join(SYSTEM, "node_modules", "tsx", "dist", "cli.mjs"),
    join(SYSTEM, "apps", "coordinator", "src", "cli", "work.ts"),
    "teslim",
    "--rol",
    p.rol,
    "--onayli",
    o.onayli ?? d.uc,
    ...(o.kontrolYok ? ["--kontrol-yok"] : []),
  ];
  const r = spawnSync(process.execPath, args, {
    cwd: d.worktree,
    stdio: o.sessiz ? "pipe" : "inherit",
    encoding: "utf8",
    windowsHide: true,
    env: {
      ...teamPaths(p.kok),
      ...process.env,
      WORKSPACE_ROOT: p.kok,
      WORKSPACE_KOK: p.kok,
      WORKSPACE_ROLE: p.rol,
      WORKSPACE_ROL: p.rol,
    },
  });
  if (r.status !== 0)
    throw new Error(
      `${d.ad} teslimi başarısız (çıkış ${r.status})${r.stderr ? `:\n${r.stderr}` : ""}`,
    );
  return git(d.ana, ["rev-parse", "HEAD"]);
}

const COMMIT_EKI = "\n\nLanguage switch #142 (scripts/dil-gecisi.mjs).";

/**
 * Geçişi uygular. Döner: günlük yolu. Hata olursa yapılanları geri alır ve hatayı fırlatır.
 * @param {ReturnType<typeof transitionPlan>} p
 * @param {{ onayliSistem?: string, onayliBeyin?: string, kontrolYok?: boolean, log?: (s: string) => void, sessiz?: boolean, surecDenetimi?: boolean, ev?: string }} [o]
 */
export function apply(p, o = {}) {
  const log = o.log ?? (() => {});
  if (p.hatalar.length) throw new Error(`Ön denetim temiz değil:\n${p.hatalar.join("\n")}`);
  const logPath = join(
    p.kok,
    `${LOG_PREFIX}${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  const g = {
    surum: 1,
    kok: p.kok,
    rol: p.rol,
    dal: p.dal,
    baslangic: new Date().toISOString(),
    adimlar: [],
    bitti: false,
  };
  // Dalların geçiş öncesi uçları: teslim dalı main üzerine yeniden kurar; geri alma dalı da eski ucuna döndürür.
  g.dallar = [p.sistem, p.beyin].map((d) => ({
    ad: d.ad,
    worktree: d.worktree,
    anaOnce: d.anaUc,
    uc: d.uc,
  }));
  const write = () => writeFileSync(logPath, JSON.stringify(g, null, 2));
  write();
  try {
    // 2. sistem dalı
    log("sistem dalı teslim ediliyor (main üzerine kur, kontrol, birleştir)…");
    const s0 = git(p.sistem.ana, ["rev-parse", "HEAD"]);
    const s1 = submit(p, p.sistem, {
      onayli: o.onayliSistem,
      kontrolYok: o.kontrolYok,
      sessiz: o.sessiz,
    });
    g.adimlar.push({ tur: "sistem-teslim", depo: p.sistem.ana, once: s0, sonra: s1 });
    write();

    // 3. beyin ana checkout'u: önce yedek, sonra geri yükle ve kaydet
    const b = p.beyin.ana;
    const h0 = git(b, ["rev-parse", "HEAD"]);
    const backup = {};
    for (const y of [...p.geriYukle, ...p.kaydet]) {
      const full = join(b, y);
      backup[y] = existsSync(full) ? readFileSync(full).toString("base64") : null;
    }
    // İzlenmeyen dosyalar (yeni dersler …) geri almada silinmesin diye listelenir.
    const untracked = git(b, ["ls-files", "--others", "--exclude-standard"])
      .split(/\r?\n/)
      .filter(Boolean);
    g.adimlar.push({
      tur: "beyin-hazirla",
      depo: b,
      once: h0,
      yedek: backup,
      izlenmeyen: untracked,
    });
    write();
    if (p.geriYukle.length) git(b, ["checkout", "HEAD", "--", ...p.geriYukle]);
    if (p.kaydet.length) {
      git(b, ["add", "-A", "--", ...p.kaydet]);
      git(b, ["commit", "-q", "-m", `Save knowledge before language switch${COMMIT_EKI}`]);
    }
    const h1 = git(b, ["rev-parse", "HEAD"]);
    g.adimlar.at(-1).sonra = h1;
    write();

    // 4. beyin dalı
    log("beyin dalı teslim ediliyor…");
    const h2 = submit(p, p.beyin, { onayli: o.onayliBeyin, kontrolYok: true, sessiz: o.sessiz });
    g.adimlar.push({ tur: "beyin-teslim", depo: b, once: h1, sonra: h2 });
    write();

    // 5. klasör taşıma (kendi günlüğü; başarısızsa kendi içinde geri alır)
    log("klasörler taşınıyor…");
    const plan = movePlan(p.kok, o.ev ? { ev: o.ev } : {});
    const folderLog = applyFolders(plan, { log, surecDenetimi: o.surecDenetimi });
    g.adimlar.push({ tur: "klasor", gunluk: folderLog });
    write();

    // 6. kimlik: veri tarafını beyindeki (İngilizce) dosyaya sabit bağlantıyla bağla
    for (const k of p.kimlikTanim) {
      const data = placeResolve(p.kok, ...k.veri);
      const bey = placeResolve(p.kok, ...k.beyin);
      const old = readFileSync(data);
      g.adimlar.push({ tur: "kimlik", veri: data, beyin: bey, yedek: old.toString("base64") });
      write();
      unlinkSync(data);
      linkSync(bey, data);
      log(`kimlik: ${data} ⇔ ${bey}`);
    }

    // 7. beyin klasör adları: izli dosyaların değişikliği (eski adların silinmesi, .gitignore) ve taşınan
    // yolların yeni adları. Taşınmayan yerdeki izlenmeyen dosyalar commit'e girmez.
    const bNew = placeResolve(p.kok, "veri", "beyin");
    git(bNew, ["add", "-u"]);
    // Günlük iç klasörleri üst klasör taşınmadan önce yazar (veri\beyin\kurallar → veri\beyin\rules); beyin
    // kökünün doğrudan çocukları yeterli, alt adlar onların içinde kalır.
    const kg = JSON.parse(readFileSync(folderLog, "utf8"));
    const oldBrain = resolve(b).toLowerCase();
    const newPaths = kg.adimlar
      .filter((a) => a.tur === "tasi" && resolve(dirname(a.eski)).toLowerCase() === oldBrain)
      .map((a) => basename(a.yeni))
      .filter((y) => existsSync(join(bNew, y)));
    const ignore = new Set(ignoredPaths(bNew, newPaths));
    const toAdd = newPaths.filter((y) => !ignore.has(y));
    if (ignore.size) log(`beyin: yok sayılan yollar commit'e girmez: ${[...ignore].join(", ")}`);
    if (toAdd.length) git(bNew, ["add", "-A", "--", ...toAdd]);
    const r0 = git(bNew, ["rev-parse", "HEAD"]);
    if (git(bNew, ["status", "--porcelain"]))
      git(bNew, ["commit", "-q", "-m", `Rename knowledge folders to English${COMMIT_EKI}`]);
    g.adimlar.push({
      tur: "beyin-adlar",
      depo: bNew,
      once: r0,
      sonra: git(bNew, ["rev-parse", "HEAD"]),
    });
    write();

    // 8. bekçi
    if (existsSync(p.bekci)) throw new Error(`${p.bekci} taşımadan sonra hâlâ var`);
    writeFileSync(p.bekci, WATCHER_TEXT);
    g.adimlar.push({ tur: "bekci", yol: p.bekci });
    g.bitti = true;
    g.bitis = new Date().toISOString();
    write();
    return logPath;
  } catch (e) {
    log(`HATA: ${e.message}; yapılanlar geri alınıyor`);
    try {
      revertSteps(g, { log, surecDenetimi: o.surecDenetimi });
      g.geriAlindi = true;
    } catch (e2) {
      g.geriAlmaHatasi = String(e2.message);
      log(`GERİ ALMA HATASI: ${e2.message}`);
    }
    g.hata = String(e.message);
    write();
    throw e;
  }
}

/** Günlük adımlarını ters sırayla geri alır. */
function revertSteps(g, o) {
  const log = o.log ?? (() => {});
  const errors = [];
  const step = (tur) => g.adimlar.find((a) => a.tur === tur);
  const tryRun = (name, f) => {
    try {
      f();
      log(`geri alındı: ${name}`);
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
    }
  };
  // Geri almadan önce: geçişten sonra depolara yeni commit girdiyse dur (başkasının işi kaybolmasın).
  for (const a of g.adimlar.filter((x) => ["sistem-teslim", "beyin-adlar"].includes(x.tur)))
    if (a.sonra && existsSync(a.depo) && git(a.depo, ["rev-parse", "HEAD"]) !== a.sonra)
      throw new Error(
        `${a.depo} geçişten sonra ilerlemiş; geri alma elle yapılmalı (beklenen ${a.sonra.slice(0, 7)})`,
      );
  const watcher = step("bekci");
  if (watcher)
    tryRun(
      "bekçi",
      () => existsSync(watcher.yol) && statSync(watcher.yol).isFile() && rmSync(watcher.yol),
    );
  for (const k of g.adimlar.filter((x) => x.tur === "kimlik").reverse())
    tryRun(`kimlik ${k.veri}`, () => {
      if (existsSync(k.veri)) unlinkSync(k.veri);
      writeFileSync(k.veri, Buffer.from(k.yedek, "base64"));
    });
  const kl = step("klasor");
  if (kl)
    tryRun("klasör taşıma", () =>
      revertFolders(kl.gunluk, { log, surecDenetimi: o.surecDenetimi }),
    );
  // Beyin: HEAD'i geçiş öncesine al, dalın ve kaydın değiştirdiği dosyaları eski hâline, kirli dosyaları yedekten.
  const hz = step("beyin-hazirla");
  if (hz)
    tryRun("beyin", () => {
      const b = hz.depo;
      // HEAD ve izli dosyalar geçiş öncesine; geçişten önce olmayan izlenmeyen dosyalar (dalın eklediği,
      // eski yola geri taşınan İngilizce dosyalar; geçişten sonra yazılmış bir ders) silinmez, yedeğe taşınır.
      git(b, ["reset", "-q", "--mixed", hz.once]);
      git(b, ["checkout", hz.once, "--", "."]);
      const previous = new Set((hz.izlenmeyen ?? []).map((y) => y.toLowerCase()));
      const backupFolder = join(g.kok, `${LOG_PREFIX}geri-al-yedek-${Date.now()}`);
      for (const path of git(b, ["ls-files", "--others", "--exclude-standard"])
        .split(/\r?\n/)
        .filter(Boolean)) {
        if (previous.has(path.toLowerCase())) continue;
        const target = join(backupFolder, path);
        mkdirSync(dirname(target), { recursive: true });
        renameSync(join(b, path), target);
        log(`yedeğe taşındı: ${path}`);
      }
      for (const [path, content] of Object.entries(hz.yedek)) {
        const full = join(b, path);
        if (content === null) rmSync(full, { force: true });
        else {
          mkdirSync(dirname(full), { recursive: true });
          writeFileSync(full, Buffer.from(content, "base64"));
        }
      }
    });
  const st = step("sistem-teslim");
  if (st) tryRun("sistem", () => git(st.depo, ["reset", "-q", "--keep", st.once]));
  const record = step("beyin-hazirla");
  for (const d of g.dallar ?? [])
    tryRun(`dal ${d.ad}`, () => {
      if (!d.worktree || !existsSync(d.worktree)) return;
      if (git(d.worktree, ["rev-parse", "HEAD"]) === d.uc) return;
      // Dalda yalnız geçişin ürettiği commit'ler olmalı: eski dal commit'lerinin yeniden kurulmuşu (aynı
      // patch-id) ya da beyin kaydı ("Save knowledge"). Başka bir iş girdiyse dal elle bakılsın diye kalır.
      const permitted = new Set(patchIds(d.worktree, `${d.anaOnce}..${d.uc}`).values());
      if (d.ad === "beyin" && record?.sonra && record.sonra !== record.once)
        for (const id of patchIds(d.worktree, `${record.once}..${record.sonra}`).values())
          permitted.add(id);
      const now = patchIds(d.worktree, `${d.anaOnce}..HEAD`);
      const foreign = [...now].filter(([, id]) => !permitted.has(id)).map(([c]) => c.slice(0, 7));
      if (foreign.length)
        throw new Error(
          `dalda geçişten sonra yeni commit var (${foreign.join(", ")}); elle bakılmalı`,
        );
      git(d.worktree, ["reset", "-q", "--keep", d.uc]);
    });
  if (errors.length) throw new Error(`Geri almada hata:\n${errors.join("\n")}`);
}

/** Günlükten geçişi geri alır. */
export function revert(logPath, o = {}) {
  const g = JSON.parse(readFileSync(logPath, "utf8"));
  if (g.geriAlindi) throw new Error("Bu günlük zaten geri alınmış.");
  if (o.surecDenetimi !== false) {
    const open = openProcesses(g.kok);
    const f = join(g.kok, "data", "team", "terminal-sunucusu.json");
    if (existsSync(f)) {
      try {
        const pid = Number(JSON.parse(readFileSync(f, "utf8"))?.pid);
        if (pid > 0) {
          process.kill(pid, 0);
          open.push(`terminal sunucusu (PID ${pid})`);
        }
      } catch {
        /* süreç yok */
      }
    }
    if (open.length)
      throw new Error(
        `Mensyn açık (${open.join(", ")}): önce powershell -ExecutionPolicy Bypass -File C:\\Workspace\\sistem\\scripts\\stop.ps1 ile kapatın.`,
      );
  }
  revertSteps(g, o);
  g.geriAlindi = true;
  g.geriAlinma = new Date().toISOString();
  writeFileSync(logPath, JSON.stringify(g, null, 2));
}

/** Geçiş sonrası denetim: yeni düzen, bağlantılar, talimat taraması. Boş dizi = sağlıklı. */
export function lastCheck(root, identityDefinition = IDENTITY) {
  const problem = [];
  if (!existsSync(join(root, "data"))) problem.push("data klasörü yok");
  if (existsSync(join(root, "veri")) && !statSync(join(root, "veri")).isFile())
    problem.push("veri hâlâ klasör");
  for (const k of identityDefinition) {
    const a = placeResolve(root, ...k.veri);
    const b = placeResolve(root, ...k.beyin);
    if (!existsSync(a) || !existsSync(b)) problem.push(`kimlik eksik: ${a} / ${b}`);
    else {
      const sa = statSync(a, { bigint: true });
      const sb = statSync(b, { bigint: true });
      if (sa.ino !== sb.ino || sa.dev !== sb.dev) problem.push(`kimlik bağlı değil: ${a} ⇎ ${b}`);
    }
  }
  const kb = placeResolve(root, "veri", "beyin");
  const scan = scanFiles(knowledgeBaseTargets(kb));
  if (scan.length) problem.push(report(scan, kb));
  return problem;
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
    console.log("Geçiş geri alındı. Mensyn'i başlatabilirsiniz.");
    return 0;
  }
  const o = {
    kok: root,
    rol: arg(argv, "--rol"),
    dal: arg(argv, "--dal"),
    onayliSistem: arg(argv, "--onayli-sistem"),
    onayliBeyin: arg(argv, "--onayli-beyin"),
    ev: arg(argv, "--ev"),
  };
  const p = transitionPlan(o);
  console.log(planText(p));
  if (!argv.includes("--uygula")) {
    console.log("\nKuru çalıştırma: değişiklik yapılmadı. Uygulamak için --uygula ekleyin.");
    return p.hatalar.length ? 1 : 0;
  }
  if (!o.onayliSistem || !o.onayliBeyin)
    throw new Error("--uygula için --onayli-sistem ve --onayli-beyin gerekli.");
  const logPath = apply(p, { ...o, kontrolYok: argv.includes("--kontrol-yok"), log });
  const problem = lastCheck(root);
  console.log(`\nGeçiş tamam. Günlük: ${logPath}`);
  if (problem.length) console.log(`Son denetimde sorun:\n${problem.join("\n")}`);
  else console.log("Son denetim temiz. Mensyn'i başlatın.");
  return problem.length ? 2 : 0;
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
