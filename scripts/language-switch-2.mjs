// İkinci dil geçişi (#144): kök klasörler ve proje hafızası İngilizce adlara, tek geçişte.
//   sistem → system, projeler → projects, .calisma → .worktrees (içinde sistem → system), depo → backup,
//   boş merkez silinir, her depoda .hafiza → .memory (dosyalar İngilizce adlarla, git mv + commit).
// Workspace kapalıyken (scripts/stop.ps1) çalışır; ilk geçişin (language-switch.mjs) düzeni: ön denetim → dalları
// teslim → taşı → bağları onar → kayıtları güncelle → bekçi → son denetim. Her adım günlüğe yazılır; bir adım
// başarısız olursa yapılanlar ters sırayla geri alınır.
//
//   node scripts/language-switch-2.mjs                         kuru çalıştırma (ön denetim + plan)
//   node scripts/language-switch-2.mjs --apply --approved-system <sha> --approved-knowledge <sha>
//   node scripts/language-switch-2.mjs --rollback <günlük.json>
//   --root <yol>            Workspace kökü (varsayılan WORKSPACE_ROOT ya da deponun üstü)
//   --holders               taşınacak klasörleri tutan süreçler (JSON; own: Workspace'in kendi süreci)
//   --role <rol> --branch <dal>   teslim edilecek dalların sahibi/adı (varsayılan calisan4, calisan4/dil-kalan)
//   --skip-checks           sistem dalının teslimde tam testini atlar (yalnız kopya kökte prova için)
//   --claude-home <yol>     Claude Code projects klasörü (prova için boş klasör)
//   --no-registry           zamanlayıcı görevine ve kısayola dokunma (prova)
//   --task-name <ad>        zamanlayıcı görevi (varsayılan \Workspace); --shortcut <yol> Başlat menüsü kısayolu
//
// Worktree onarımı (ilk geçişteki boşluk): bütün depoların bütün worktree'leri `git worktree list` ile önceden
// toplanır (kök dışındakiler dahil); taşımadan sonra her deponun yeni yerinden `git worktree repair <yeni yollar…>`
// iki yönü birden onarır, ardından hiçbir worktree kopuk (prunable) değil ve HEAD'ler aynı mı diye denetlenir.
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { OLD_MEMORY_FILES } from "../packages/shared/src/yerlesim.mjs";
import { knowledgeBaseTargets, scanFiles, report } from "./instruction-scan.mjs";

const SYSTEM_REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOG_DIR_PARTS = ["data", "migrations", "language-switch"];
const COMMIT_SUFFIX = "\n\nLanguage switch #144 (scripts/language-switch-2.mjs).";

/** Kök klasör taşımaları (eski → yeni). */
export const ROOT_MOVES = [
  ["sistem", "system"],
  ["projeler", "projects"],
  [".calisma", ".worktrees"],
  ["depo", "backup"],
];
/** Hafıza klasörü ve dosyaları (eski → yeni). */
const MEMORY_DIR_OLD = ".hafiza";
const MEMORY_DIR_NEW = ".memory";
const MEMORY_FILE_MAP = Object.fromEntries(
  Object.entries(OLD_MEMORY_FILES).map(([newValue, old]) => [old, newValue]),
);
/** Kökte eski adın yerine konan bekçi dosyaları. */
export const GUARDS = ["sistem", "projeler", ".calisma"];
export const GUARD_TEXT = `Mensyn moved to English folder names (language switch #144):
sistem -> system, projeler -> projects, .calisma -> .worktrees, depo -> backup, .hafiza -> .memory.
This file stands where an old folder was, so writing to old paths fails loudly.
Roll back: node system\\scripts\\language-switch-2.mjs --rollback <log>.
`;

const low = (p) => resolve(p).toLowerCase();
const under = (p, base) => low(p) === low(base) || low(p).startsWith(`${low(base)}${sep}`);

function git(cwd, args, o = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 1 << 26,
    ...o,
  }).trim();
}
function gitTry(cwd, args) {
  try {
    return { ok: true, out: git(cwd, args) };
  } catch (e) {
    return { ok: false, out: String(e.stderr || e.message).trim() };
  }
}

/** Bekleme (eşzamanlı). */
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Windows'ta dizin taşıma, dizinde açık tutamak varsa (dizinleyici, virüs tarayıcı) kısa süre EPERM/EBUSY verir. */
export function renameRetry(from, to, tries = 20) {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (e) {
      if (i >= tries || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      sleep(250 + i * 250);
    }
  }
}

/** Klasör mü (bekçi dosyası klasör sayılmaz). */
function isDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isLink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}
const linkTarget = (p) => resolve(dirname(p), readlinkSync(p));
function makeLink(p, target) {
  mkdirSync(dirname(p), { recursive: true });
  symlinkSync(target, p, process.platform === "win32" ? "junction" : "dir");
}
function removeLink(p) {
  try {
    unlinkSync(p);
  } catch {
    rmdirSync(p);
  }
}

/**
 * Eski mutlak yolun geçiş sonrası karşılığı (yalnız adlardan; diske bakmaz). Kökün dışındaysa aynen.
 * Kök klasörler, `.calisma\<rol>\sistem` → `.worktrees\<rol>\system`, `_teslim\sistem-*` → `system-*`,
 * depo içindeki `.hafiza\<dosya>` → `.memory\<yeni dosya>`.
 * @param {string} p
 * @param {string} root
 */
export function mapPath(p, root) {
  if (!p || !under(p, root)) return p;
  const parts = relative(resolve(root), resolve(p)).split(sep).filter(Boolean);
  if (!parts.length) return p;
  const head = ROOT_MOVES.find(([o]) => o.toLowerCase() === parts[0].toLowerCase());
  if (head) parts[0] = head[1];
  if (head && head[0] === ".calisma" && parts.length >= 3) {
    if (parts[2].toLowerCase() === "sistem") parts[2] = "system";
    else if (parts[1] === "_teslim" && /^sistem-/i.test(parts[2]))
      parts[2] = `system-${parts[2].slice(7)}`;
  }
  const mi = parts.findIndex((x) => x === MEMORY_DIR_OLD);
  if (mi > 0) {
    parts[mi] = MEMORY_DIR_NEW;
    if (parts[mi + 1] && MEMORY_FILE_MAP[parts[mi + 1]])
      parts[mi + 1] = MEMORY_FILE_MAP[parts[mi + 1]];
  }
  return join(resolve(root), ...parts);
}

/** Kökteki depolar (eski adlarla): sistem, projeler\*, data\knowledge. */
export function repos(root) {
  const out = [];
  const add = (p, kind) =>
    existsSync(join(p, ".git")) && out.push({ path: p, kind, name: basename(p) });
  add(join(root, "sistem"), "system");
  const pj = join(root, "projeler");
  if (existsSync(pj))
    for (const e of readdirSync(pj, { withFileTypes: true }))
      if (e.isDirectory() && !e.name.startsWith(".")) add(join(pj, e.name), "project");
  add(join(root, "data", "knowledge"), "knowledge");
  return out;
}

/** Deponun worktree'leri (ana checkout hariç): yol, HEAD, dal, kopuk mu. */
export function worktreesOf(repo) {
  const out = [];
  let cur = null;
  for (const line of git(repo, ["worktree", "list", "--porcelain"]).split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      cur = { path: resolve(line.slice(9)), head: null, branch: null, prunable: false };
      out.push(cur);
    } else if (cur && line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (cur && line.startsWith("branch "))
      cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
    else if (cur && line.startsWith("prunable")) cur.prunable = true;
  }
  return out.filter((w) => low(w.path) !== low(repo));
}

/** Taranacak junction yerleri: node_modules (iki düzey), apps/packages altı node_modules, beyin projects. */
function linkCandidates(checkout) {
  const out = [];
  const scan = (d, depth) => {
    let ents;
    try {
      ents = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = join(d, e.name);
      if (isLink(p)) out.push(p);
      else if (e.isDirectory() && depth > 0 && (e.name.startsWith("@") || depth > 1))
        scan(p, depth - 1);
    }
  };
  scan(join(checkout, "node_modules"), 1);
  for (const grp of ["apps", "packages"]) {
    const g = join(checkout, grp);
    if (!existsSync(g)) continue;
    for (const e of readdirSync(g, { withFileTypes: true }))
      if (e.isDirectory()) scan(join(g, e.name, "node_modules"), 1);
  }
  return out;
}

/** Bir depodaki izli `.hafiza` dosyaları (göreli). */
function trackedMemory(repo) {
  const r = gitTry(repo, ["ls-files", "-z", "--", MEMORY_DIR_OLD]);
  return r.ok ? r.out.split("\0").filter(Boolean) : [];
}

function branchWorktree(repo, branch) {
  return worktreesOf(repo).find((w) => w.branch === branch)?.path ?? null;
}
function dirty(repo) {
  return git(repo, ["status", "--porcelain", "--untracked-files=no"]);
}

/** PowerShell ile tek satır çalıştırır (UTF-8 çıktı). */
function ps(script) {
  return execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 1 << 26,
    },
  ).trim();
}
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

function readTaskXml(name) {
  const r = spawnSync("schtasks", ["/Query", "/TN", name, "/XML"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return r.status === 0 ? r.stdout : null;
}
function writeTaskXml(name, xml) {
  const f = join(tmpdir(), `ls2-task-${process.pid}.xml`);
  writeFileSync(f, `\uFEFF${xml.replace(/^\uFEFF/, "")}`, "utf16le");
  try {
    const r = spawnSync("schtasks", ["/Create", "/TN", name, "/XML", f, "/F"], {
      encoding: "utf8",
      windowsHide: true,
    });
    if (r.status !== 0) throw new Error(`schtasks /Create: ${(r.stderr || r.stdout).trim()}`);
  } finally {
    rmSync(f, { force: true });
  }
}
function readShortcut(p) {
  const out = ps(
    `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${psq(p)}); @{t=$s.TargetPath;a=$s.Arguments;w=$s.WorkingDirectory;i=$s.IconLocation} | ConvertTo-Json -Compress`,
  );
  return JSON.parse(out);
}
function writeShortcut(p, v) {
  ps(
    `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${psq(p)}); $s.TargetPath=${psq(v.t)}; $s.Arguments=${psq(v.a)}; $s.WorkingDirectory=${psq(v.w)}; $s.IconLocation=${psq(v.i)}; $s.Save()`,
  );
}
/** Metindeki kök altı mutlak yolları çevirir (C:\Workspace\sistem\… → C:\Workspace\system\…). */
export function mapText(text, root) {
  const r = resolve(root).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${r}(?:\\\\[^\\\\"'<>|\\r\\n]+)+`, "gi");
  return text.replace(re, (m) => {
    const tail = m.match(/(\s+-\S.*)$/);
    const pathPart = tail ? m.slice(0, -tail[1].length) : m;
    return mapPath(pathPart, root) + (tail ? tail[1] : "");
  });
}

/** Claude Code proje klasör adı (cwd'den). */
const claudeName = (p) => p.replace(/[^a-zA-Z0-9]/g, "-");

/**
 * DB işi ayrı süreçte: better-sqlite3'ün yerel modülü bu süreçte yüklenirse dosyası kilitlenir ve
 * sistem klasörü taşınamaz. `ops`: { read: true } → proje satırları; { rows: [{id, path}] } → günceller.
 */
function dbCall(dbPath, systemRepo, ops) {
  const code = `
    const { createRequire } = require("node:module");
    const req = createRequire(process.argv[1]);
    const Database = req("better-sqlite3");
    const ops = JSON.parse(process.argv[3]);
    const db = new Database(process.argv[2]);
    try {
      if (ops.read) {
        const has = db.prepare("select name from sqlite_master where type='table' and name='projects'").get();
        process.stdout.write(JSON.stringify(has ? db.prepare("select id, repo_path from projects").all() : []));
      } else {
        const up = db.prepare("update projects set repo_path = ? where id = ?");
        db.transaction(() => { for (const r of ops.rows) up.run(r.path, r.id); })();
        process.stdout.write("[]");
      }
    } finally { db.close(); }`;
  const r = spawnSync(
    process.execPath,
    ["-e", code, join(systemRepo, "package.json"), dbPath, JSON.stringify(ops)],
    { encoding: "utf8", windowsHide: true },
  );
  if (r.status !== 0) throw new Error(`DB: ${(r.stderr || "").trim()}`);
  return JSON.parse(r.stdout || "[]");
}

/** Taşınacak klasörlerin içinden çalışan süreçler (exe yolu): klasörü kilitler, taşıma başarısız olur. */
/** Workspace'in kendi süreçleri bu adlardan olur (sunucu, terminaller, masaüstü, betik sarmalayıcıları). */
const OWN_NAMES = new Set([
  "node.exe",
  "electron.exe",
  "esbuild.exe",
  "powershell.exe",
  "pwsh.exe",
  "cmd.exe",
  "conhost.exe",
  "claude.exe",
  "bash.exe",
  "sh.exe",
  "git.exe",
]);

/** Komut satırı klasörü yol olarak anıyor mu (`...\\sistem` evet, `...\\sistem-yedek` hayır). */
function mentions(cmd, dir) {
  if (!cmd) return false;
  const q = String(cmd).replace(/\//g, "\\").toLowerCase();
  const d = resolve(dir).toLowerCase();
  for (let i = q.indexOf(d); i >= 0; i = q.indexOf(d, i + 1)) {
    const c = q[i + d.length];
    if (c === undefined || c === "\\" || c === '"' || c === "'" || c === " ") return true;
  }
  return false;
}

/** Taşınacak kök klasörler (tutan süreç aranır). */
export const holderDirs = (root) => [
  ...ROOT_MOVES.map(([old]) => join(root, old)),
  join(root, "merkez"),
];
/** Buradan çalışan kod Workspace'indir: ana sistem ve ekip worktree'leri. */
export const ownDirs = (root) => [join(root, "sistem"), join(root, ".calisma")];

/**
 * scripts/folder-holders.ps1 çıktısını sınıflar.
 * blocking: exe, çalışma dizini ya da yüklü modül klasörün altında (yalnız komut satırında anılması taşımayı engellemez).
 * own: Workspace'in süreci — kendisi ya da bir atası sistem/worktree'den çalışan node/electron/cmd…; ya da atasız
 * (ayrık başlatılmış) ve yalnız bu adlardan oluşan bir zincirde, çalışma dizini sistem/worktree altında.
 * Başkasının programı (Explorer, VS Code, kullanıcının açtığı terminal) own sayılmaz; geçiş onu kapatmaz.
 */
export function classifyHolders(rows, own) {
  const ownName = (x) => OWN_NAMES.has(String(x?.name ?? "").toLowerCase());
  const self = (x) =>
    ownName(x) && own.some((d) => (x.exe && under(x.exe, d)) || mentions(x.cmd, d));
  return rows.map((r) => {
    const anc = r.ancestors ?? [];
    const cwdOwn = !!r.cwd && own.some((d) => under(r.cwd, d));
    return {
      ...r,
      blocking: (r.reasons ?? []).some((k) => k !== "cmd"),
      own: self(r) || anc.some(self) || (ownName(r) && cwdOwn && anc.every(ownName)),
    };
  });
}

/** Klasörleri tutan süreçler (Windows; başka platformda boş). Çağıran ve ataları sayılmaz. */
export function folderHolders(dirs) {
  const list = dirs.filter((d) => existsSync(d));
  if (process.platform !== "win32" || !list.length) return [];
  const out = ps(
    `& ${psq(join(SYSTEM_REPO, "scripts", "folder-holders.ps1"))} -Folder ${list.map(psq).join(",")}`,
  );
  const rows = JSON.parse(out || "[]");
  return Array.isArray(rows) ? rows : [rows];
}

export const holderText = (h) =>
  `PID ${h.pid} ${h.name} (${(h.reasons ?? []).join("+")}: ${h.cwd || h.module || h.exe || h.folder})`;

/** Kökteki taşınacak klasörleri tutanlar, sınıflanmış; listelenemezse null. */
function rootHolders(root) {
  try {
    return classifyHolders(folderHolders(holderDirs(root)), ownDirs(root));
  } catch {
    return null;
  }
}

/**
 * Ön denetim ve plan (diske yazmaz).
 * @param {{ root: string, role?: string, branch?: string, approvedSystem?: string, approvedKnowledge?: string,
 *   claudeHome?: string, registry?: boolean, taskName?: string, shortcut?: string, db?: string }} o
 */
export function plan(o) {
  const root = resolve(o.root);
  const role = o.role ?? "calisan4";
  const branch = o.branch ?? `${role}/dil-kalan`;
  const errors = [];
  const warnings = [];
  const sys = join(root, "sistem");
  const kn = join(root, "data", "knowledge");
  for (const [old, neu] of ROOT_MOVES) {
    if (existsSync(join(root, neu))) errors.push(`${neu} zaten var (çakışma)`);
    if (old !== "depo" && existsSync(join(root, old)) && statSync(join(root, old)).isFile())
      errors.push(`${old} bir dosya (geçiş yapılmış olabilir)`);
  }
  if (!existsSync(join(sys, ".git"))) errors.push(`sistem deposu yok (${sys})`);
  const allRepos = existsSync(root) ? repos(root) : [];

  // Teslim edilecek dallar: sistem ve beyin
  const branchInfo = (name, repo, approved) => {
    const d = { name, repo, branch, worktree: null, tip: null, mainBefore: null, ahead: 0 };
    if (!existsSync(join(repo, ".git"))) return d;
    const tip = gitTry(repo, ["rev-parse", "--verify", `refs/heads/${branch}`]);
    if (!tip.ok) {
      warnings.push(`${name}: ${branch} dalı yok, teslim atlanır`);
      return d;
    }
    d.tip = tip.out;
    d.mainBefore = git(repo, ["rev-parse", "HEAD"]);
    const cur = git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (cur !== "main" && cur !== "master")
      errors.push(`${name}: ana checkout main'de değil (${cur})`);
    d.ahead = Number(git(repo, ["rev-list", "--count", `HEAD..${branch}`]));
    d.worktree = branchWorktree(repo, branch);
    if (d.ahead && !d.worktree) errors.push(`${name}: ${branch} hiçbir worktree'de açık değil`);
    else if (d.worktree && dirty(d.worktree))
      errors.push(`${name}: worktree'de commit'lenmemiş değişiklik var (${d.worktree})`);
    if (approved && d.ahead && !d.tip.startsWith(approved))
      errors.push(`${name}: onaylı commit ${approved} dalın ucu değil (${d.tip.slice(0, 7)})`);
    if (dirty(repo)) errors.push(`${name}: ana checkout temiz değil (${repo})`);
    return d;
  };
  const system = branchInfo("sistem", sys, o.approvedSystem);
  const knowledge = branchInfo("beyin", kn, o.approvedKnowledge);
  if (system.tip && system.ahead && !o.approvedSystem && o.requireApproved)
    errors.push("--approved-system gerekli");
  if (knowledge.tip && knowledge.ahead && !o.approvedKnowledge && o.requireApproved)
    errors.push("--approved-knowledge gerekli");

  // Proje depolarında hafıza: ana checkout main'de, hazırlanmış (staged) değişiklik yok
  const memoryRepos = [];
  for (const r of allRepos.filter((x) => x.kind === "project")) {
    const files = trackedMemory(r.path);
    const hasDir = existsSync(join(r.path, MEMORY_DIR_OLD));
    if (!files.length && !hasDir) continue;
    if (existsSync(join(r.path, MEMORY_DIR_NEW))) {
      errors.push(`${r.name}: hem .hafiza hem .memory var`);
      continue;
    }
    if (files.length) {
      const cur = git(r.path, ["rev-parse", "--abbrev-ref", "HEAD"]);
      if (cur !== "main" && cur !== "master")
        errors.push(`${r.name}: ana checkout main'de değil (${cur})`);
      if (git(r.path, ["diff", "--cached", "--name-only"]))
        errors.push(`${r.name}: hazırlanmış (staged) değişiklik var`);
    }
    memoryRepos.push({ repo: r.path, name: r.name, tracked: files });
  }

  // Worktree'ler: hepsi, kopuk olanlar ön denetimde hata
  const worktrees = [];
  for (const r of allRepos) {
    let list = [];
    try {
      list = worktreesOf(r.path);
    } catch (e) {
      errors.push(`${r.name}: worktree listesi okunamadı: ${e.message}`);
    }
    for (const w of list) {
      if (w.prunable || !existsSync(w.path)) {
        warnings.push(
          `${r.name}: kopuk worktree kaydı (${w.path}); geçişte dokunulmaz, git worktree prune ile temizlenebilir`,
        );
        continue;
      }
      worktrees.push({
        repo: r.path,
        newRepo: mapPath(r.path, root),
        path: w.path,
        newPath: mapPath(w.path, root),
        head: w.head,
        branch: w.branch,
      });
    }
  }

  // Taşımalar: önce .calisma içindeki sistem worktree'leri, sonra kök klasörler
  const moves = [];
  const wroot = join(root, ".calisma");
  if (existsSync(wroot))
    for (const r of readdirSync(wroot, { withFileTypes: true })) {
      if (!r.isDirectory()) continue;
      for (const e of readdirSync(join(wroot, r.name), { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        const from = join(wroot, r.name, e.name);
        const name =
          e.name.toLowerCase() === "sistem"
            ? "system"
            : r.name === "_teslim" && /^sistem-/i.test(e.name)
              ? `system-${e.name.slice(7)}`
              : null;
        if (!name) continue;
        const to = join(wroot, r.name, name);
        if (existsSync(to)) errors.push(`çakışma: ${to} zaten var`);
        moves.push({ from, to });
      }
    }
  for (const [old, neu] of ROOT_MOVES) {
    const from = join(root, old);
    if (existsSync(from) && statSync(from).isDirectory()) moves.push({ from, to: join(root, neu) });
  }
  const center = join(root, "merkez");
  let removeHub = false;
  if (existsSync(center)) {
    if (statSync(center).isDirectory() && readdirSync(center).length === 0) removeHub = true;
    else warnings.push("merkez boş değil; silinmez");
  }

  // Junction'lar: sistem ana checkout + sistem worktree'leri + beyin projects + Claude hafıza bağlantıları
  const links = [];
  const checkouts = [sys, ...worktrees.filter((w) => low(w.repo) === low(sys)).map((w) => w.path)];
  const candidates = checkouts.flatMap((c) => (existsSync(c) ? linkCandidates(c) : []));
  const kp = join(kn, "projects");
  if (existsSync(kp))
    for (const e of readdirSync(kp)) if (isLink(join(kp, e))) candidates.push(join(kp, e));
  const claudeHome = o.claudeHome ?? join(homedir(), ".claude", "projects");
  if (existsSync(claudeHome))
    for (const d of readdirSync(claudeHome)) {
      const m = join(claudeHome, d, "memory");
      if (isLink(m)) candidates.push(m);
    }
  for (const p of candidates) {
    const target = linkTarget(p);
    const newPath = mapPath(p, root);
    const newTarget = mapPath(target, root);
    if (newPath !== p || newTarget !== target) links.push({ path: p, target, newPath, newTarget });
  }

  // İçerikler: .env, kurulum
  const edits = [];
  const env = join(sys, ".env");
  if (existsSync(env) && mapText(readFileSync(env, "utf8"), root) !== readFileSync(env, "utf8"))
    edits.push({ file: env, newFile: mapPath(env, root) });

  // DB: canlı yol alanları
  const dbPath = o.db ?? join(root, "data", "workspace.db");
  const dbRows = [];
  if (existsSync(dbPath) && existsSync(join(sys, "node_modules", "better-sqlite3"))) {
    try {
      for (const r of dbCall(dbPath, sys, { read: true })) {
        const n = mapPath(r.repo_path, root);
        if (n !== r.repo_path) dbRows.push({ id: r.id, old: r.repo_path, neu: n });
      }
    } catch (e) {
      errors.push(`DB okunamadı (${dbPath}): ${e.message}`);
    }
  }

  // Windows kaydı
  const registry = [];
  if (o.registry !== false && process.platform === "win32") {
    const taskName = o.taskName ?? "\\Workspace";
    const xml = readTaskXml(taskName);
    if (xml && mapText(xml, root) !== xml) registry.push({ kind: "task", name: taskName });
    const lnk =
      o.shortcut ??
      join(
        process.env.APPDATA ?? "",
        "Microsoft",
        "Windows",
        "Start Menu",
        "Programs",
        "Workspace.lnk",
      );
    if (existsSync(lnk)) {
      try {
        const v = readShortcut(lnk);
        if (Object.values(v).some((x) => x && mapText(String(x), root) !== String(x)))
          registry.push({ kind: "shortcut", path: lnk });
      } catch (e) {
        warnings.push(`kısayol okunamadı: ${e.message}`);
      }
    }
  }

  // Claude oturum geçmişleri (cwd'ye göre klasör): kopyalanır
  const claudeDirs = [];
  if (existsSync(claudeHome)) {
    const prefixes = ROOT_MOVES.filter(([o2]) => o2 !== "depo").map(([o2, n2]) => [
      claudeName(join(root, o2)).toLowerCase(),
      claudeName(join(root, n2)),
    ]);
    for (const d of readdirSync(claudeHome)) {
      const hit = prefixes.find(
        ([p]) => d.toLowerCase() === p || d.toLowerCase().startsWith(`${p}-`),
      );
      if (!hit) continue;
      const to = hit[1] + d.slice(hit[0].length);
      if (!existsSync(join(claudeHome, to)))
        claudeDirs.push({ from: join(claudeHome, d), to: join(claudeHome, to) });
    }
  }

  // Kökteki eski geçiş günlükleri → data\migrations\language-switch\first-pass
  const oldLogs = existsSync(root)
    ? readdirSync(root).filter((f) =>
        /^(dil-gecisi-.*\.(json|log)|klasor-tasima-.*\.json|dil-gecisi-geri-al-yedek-\d+)$/.test(f),
      )
    : [];

  // Açık süreçler
  const open = [];
  for (const f of [join(root, "data", "team", "terminal-sunucusu.json")]) {
    if (!existsSync(f)) continue;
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
  if (o.processCheck !== false) {
    const holders = rootHolders(root);
    if (!holders)
      warnings.push(
        "taşınacak klasörleri tutan süreçler listelenemedi (scripts\\folder-holders.ps1)",
      );
    const mine = (holders ?? []).filter((h) => h.blocking && h.own);
    const others = (holders ?? []).filter((h) => h.blocking && !h.own);
    if (mine.length)
      errors.push(
        `taşınacak klasörü Mensyn süreçleri tutuyor (${mine.length}; geçiş betiği kapatır): ${mine.map((h) => `${h.pid} ${h.name}`).join(", ")}`,
      );
    for (const h of others)
      errors.push(
        `taşınacak klasörü başka bir program tutuyor: ${holderText(h)}; geçiş bunu kapatmaz, programı kapatın`,
      );
  }
  if (open.length && o.processCheck !== false)
    errors.push(`Mensyn açık (${open.join(", ")}): önce scripts\\stop.ps1 ile kapatın`);

  return {
    root,
    role,
    branch,
    system,
    knowledge,
    memoryRepos,
    worktrees,
    moves,
    removeHub,
    links,
    edits,
    dbPath,
    dbRows,
    registry,
    claudeHome,
    claudeDirs,
    oldLogs,
    errors,
    warnings,
    processCheck: o.processCheck !== false,
  };
}

export function planText(p) {
  const g = (x) => relative(p.root, x) || ".";
  return [
    `Kök: ${p.root} · dal: ${p.branch}`,
    `1. sistem dalı: ${p.system.ahead} commit (${p.system.tip?.slice(0, 7) ?? "-"}) → main ${p.system.mainBefore?.slice(0, 7) ?? "?"}`,
    `2. beyin dalı: ${p.knowledge.ahead} commit (${p.knowledge.tip?.slice(0, 7) ?? "-"}) → main ${p.knowledge.mainBefore?.slice(0, 7) ?? "?"}`,
    `3. hafıza .hafiza → .memory: ${p.memoryRepos.map((m) => `${m.name} (${m.tracked.length} izli)`).join(", ") || "yok"} (+ sistem, dalla)`,
    `4. taşıma: ${p.moves.map((m) => `${g(m.from)} → ${basename(m.to)}`).join(", ")}${p.removeHub ? "; boş merkez silinir" : ""}`,
    `5. worktree onarımı: ${p.worktrees.length} worktree (${[...new Set(p.worktrees.map((w) => basename(w.repo)))].join(", ")})`,
    `6. junction: ${p.links.length}`,
    `7. içerik: ${p.edits.map((e) => g(e.file)).join(", ") || "yok"} · DB proje yolu: ${p.dbRows.length} · Windows: ${p.registry.map((r) => r.kind).join(", ") || "yok"}`,
    `8. Claude oturum klasörü kopyası: ${p.claudeDirs.map((c) => basename(c.from)).join(", ") || "yok"}`,
    `9. bekçi dosyaları: ${GUARDS.join(", ")} · eski geçiş günlükleri: ${p.oldLogs.length}`,
    ...p.warnings.map((w) => `UYARI: ${w}`),
    ...(p.errors.length
      ? ["", "Geçiş yapılamaz:", ...p.errors.map((e) => `  - ${e}`)]
      : ["", "Ön denetim temiz."]),
  ].join("\n");
}

/** `.env` yolları (teslimin ortamı için). */
function teamEnv(root, sys) {
  const f = join(sys, ".env");
  if (!existsSync(f)) return {};
  const env = {};
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*(DB_PATH|WORKTREE_DIR|LOG_DIR)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return env;
}

/** Dalı `calisma teslim` ile main'e alır (bu deponun CLI'sı). */
function land(p, d, o) {
  const args = [
    join(SYSTEM_REPO, "node_modules", "tsx", "dist", "cli.mjs"),
    join(SYSTEM_REPO, "apps", "coordinator", "src", "cli", "work.ts"),
    "teslim",
    "--rol",
    p.role,
    "--onayli",
    d.tip,
    ...(o.skipChecks ? ["--kontrol-yok"] : []),
  ];
  const r = spawnSync(process.execPath, args, {
    cwd: d.worktree,
    stdio: o.quiet ? "pipe" : "inherit",
    encoding: "utf8",
    windowsHide: true,
    // Kökün .env yolları terminal ortamındakileri ezer (provada gerçek DB'ye yazılmasın).
    env: {
      ...process.env,
      ...teamEnv(p.root, join(p.root, "sistem")),
      WORKSPACE_ROOT: p.root,
      WORKSPACE_KOK: p.root,
      WORKSPACE_ROLE: p.role,
      WORKSPACE_ROL: p.role,
    },
  });
  if (r.status !== 0)
    throw new Error(
      `${d.name} teslimi başarısız (çıkış ${r.status})${r.stderr ? `:\n${r.stderr}` : ""}`,
    );
  return git(d.repo, ["rev-parse", "HEAD"]);
}

/** Klasördeki kalan (izlenmeyen) dosyaları hedefe taşır; çakışma hata. Döner: taşınanlar. */
function mergeLeftovers(from, to, nameMap = {}) {
  const moved = [];
  if (!existsSync(from)) return moved;
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from)) {
    const dest = join(to, nameMap[e] ?? e);
    if (existsSync(dest)) throw new Error(`${dest} zaten var; ${join(from, e)} birleştirilemedi`);
    renameRetry(join(from, e), dest);
    moved.push({ from: join(from, e), to: dest });
  }
  rmdirSync(from);
  return moved;
}

/** Depoda .hafiza → .memory (git mv + commit). Döner: önceki/sonraki HEAD ve izlenmeyen taşımalar. */
function renameMemory(repo, tracked) {
  const before = git(repo, ["rev-parse", "HEAD"]);
  if (tracked.length) {
    git(repo, ["mv", MEMORY_DIR_OLD, MEMORY_DIR_NEW]);
    for (const f of readdirSync(join(repo, MEMORY_DIR_NEW))) {
      const n = MEMORY_FILE_MAP[f];
      if (!n) continue;
      const rel = `${MEMORY_DIR_NEW}/${f}`;
      if (gitTry(repo, ["ls-files", "--error-unmatch", "--", rel]).ok)
        git(repo, ["mv", rel, `${MEMORY_DIR_NEW}/${n}`]);
      else renameRetry(join(repo, MEMORY_DIR_NEW, f), join(repo, MEMORY_DIR_NEW, n));
    }
    git(repo, ["commit", "-q", "-m", `Rename memory folder to English${COMMIT_SUFFIX}`]);
  }
  // git mv izlenmeyen dosyaları bırakabilir: kalanlar yeni klasöre
  const moved = mergeLeftovers(
    join(repo, MEMORY_DIR_OLD),
    join(repo, MEMORY_DIR_NEW),
    MEMORY_FILE_MAP,
  );
  return { before, after: git(repo, ["rev-parse", "HEAD"]), moved };
}

/**
 * Geçişi uygular. Döner: günlük yolu. Hata olursa yapılanları geri alır ve hatayı fırlatır.
 * @param {ReturnType<typeof plan>} p
 */
export function apply(p, o = {}) {
  const log = o.log ?? (() => {});
  if (p.errors.length) throw new Error(`Ön denetim temiz değil:\n${p.errors.join("\n")}`);
  const logDir = join(p.root, ...LOG_DIR_PARTS);
  mkdirSync(logDir, { recursive: true });
  const logPath = join(
    logDir,
    `language-switch-2-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  const g = {
    version: 1,
    root: p.root,
    role: p.role,
    branch: p.branch,
    started: new Date().toISOString(),
    steps: [],
    done: false,
  };
  g.branches = [p.system, p.knowledge]
    .filter((d) => d.tip)
    .map((d) => ({
      name: d.name,
      repo: d.repo,
      worktree: d.worktree,
      mainBefore: d.mainBefore,
      tip: d.tip,
    }));
  const save = () => writeFileSync(logPath, JSON.stringify(g, null, 2));
  const step = (s) => {
    g.steps.push(s);
    save();
    return s;
  };
  save();
  try {
    // 1–2. dallar
    for (const d of [p.system, p.knowledge]) {
      if (!d.tip || !d.ahead) continue;
      log(`${d.name} dalı teslim ediliyor…`);
      const s = step({
        kind: "land",
        repo: d.repo,
        before: git(d.repo, ["rev-parse", "HEAD"]),
        after: null,
      });
      s.after = land(p, d, {
        skipChecks: d.name === "beyin" ? true : o.skipChecks,
        quiet: o.quiet,
      });
      save();
    }
    // 3. sistem ana checkout'unda dalın bıraktığı izlenmeyen kalıntılar (.hafiza, teslim)
    const sys = join(p.root, "sistem");
    for (const [from, to, map] of [
      [MEMORY_DIR_OLD, MEMORY_DIR_NEW, MEMORY_FILE_MAP],
      ["teslim", "deliverables", {}],
    ]) {
      if (!existsSync(join(sys, from)) || !existsSync(join(sys, to))) continue;
      if (gitTry(sys, ["ls-files", "--error-unmatch", "--", from]).ok) continue; // izli: dal bunu taşımamış
      const s = step({ kind: "leftovers", moved: [] });
      s.moved = mergeLeftovers(join(sys, from), join(sys, to), map);
      save();
      log(`sistem: ${from} kalıntıları ${to} içine taşındı (${s.moved.length})`);
    }
    // 4. proje depolarında hafıza (sistem deposu dalla taşır; dal taşımadıysa burada)
    const sysTracked = trackedMemory(sys);
    const memoryRepos = sysTracked.length
      ? [{ repo: sys, name: "sistem", tracked: sysTracked }, ...p.memoryRepos]
      : p.memoryRepos;
    for (const m of memoryRepos) {
      const s = step({
        kind: "memory",
        repo: m.repo,
        before: git(m.repo, ["rev-parse", "HEAD"]),
        after: null,
        moved: [],
      });
      const r = renameMemory(m.repo, m.tracked);
      Object.assign(s, { after: r.after, moved: r.moved });
      save();
      log(`hafıza: ${m.name} .hafiza → .memory`);
    }
    // 5. junction'ları kaldır (taşınırken eski hedefe bakmasın)
    for (const l of p.links) {
      removeLink(l.path);
      step({ kind: "unlink", path: l.path, target: l.target });
    }
    // 6. taşı. Önce klasörleri tutan süreçler günlüğe (run-2: sistem rename'i EPERM verdi, tutan görünmüyordu).
    const before = p.processCheck === false ? [] : rootHolders(p.root);
    if (before === null) log("taşıma öncesi: klasörü tutan süreçler listelenemedi");
    else if (before.some((h) => h.blocking))
      log(
        `taşıma öncesi klasörü tutan süreçler:\n${before
          .filter((h) => h.blocking)
          .map((h) => `  ${holderText(h)}${h.own ? "" : " [başka program]"}`)
          .join("\n")}`,
      );
    else log("taşıma öncesi: klasörü tutan süreç yok");
    for (const m of p.moves) {
      try {
        renameRetry(m.from, m.to);
      } catch (e) {
        if (p.processCheck !== false && ["EPERM", "EBUSY", "EACCES"].includes(e.code)) {
          const h = (rootHolders(p.root) ?? []).filter(
            (x) => x.blocking && [x.cwd, x.exe, x.module].some((q) => q && under(q, m.from)),
          );
          e.message += h.length
            ? `; tutan: ${h.map(holderText).join(", ")}`
            : "; tutan süreç bulunamadı (açık dosya tutamağı, dizinleyici ya da virüs tarayıcı olabilir)";
        }
        throw e;
      }
      step({ kind: "move", from: m.from, to: m.to });
      log(`taşındı: ${m.from} → ${m.to}`);
    }
    if (p.removeHub) {
      rmdirSync(join(p.root, "merkez"));
      step({ kind: "rmdir", path: join(p.root, "merkez") });
      log("boş merkez klasörü silindi");
    }
    // 7. worktree bağları: depo başına tek repair, yeni yollarla
    const byRepo = new Map();
    for (const w of p.worktrees)
      byRepo.set(w.newRepo, [...(byRepo.get(w.newRepo) ?? []), w.newPath]);
    for (const [repo, paths] of byRepo) {
      git(repo, ["worktree", "repair", ...paths]);
      step({ kind: "repair", repo, paths });
      log(`worktree onarıldı: ${basename(repo)} (${paths.length})`);
    }
    // 8. junction'ları yeni yerinde, yeni hedefle kur
    for (const l of p.links) {
      if (existsSync(l.newPath) || isLink(l.newPath)) removeLink(l.newPath);
      makeLink(l.newPath, l.newTarget);
      step({
        kind: "link",
        path: l.newPath,
        target: l.newTarget,
        oldPath: l.path,
        oldTarget: l.target,
      });
    }
    if (p.links.length) log(`junction: ${p.links.length} yeniden kuruldu`);
    // 9. içerikler
    for (const e of p.edits) {
      const old = readFileSync(e.newFile, "utf8");
      const neu = mapText(old, p.root);
      if (neu === old) continue;
      step({ kind: "content", file: e.newFile, old });
      writeFileSync(e.newFile, neu);
      log(`güncellendi: ${e.newFile}`);
    }
    // 10. DB proje yolları (önce dosya yedeği)
    if (p.dbRows.length) {
      const backup = join(logDir, `workspace-db-before-${Date.now()}`);
      mkdirSync(backup, { recursive: true });
      for (const sfx of ["", "-wal", "-shm"])
        if (existsSync(p.dbPath + sfx))
          copyFileSync(p.dbPath + sfx, join(backup, basename(p.dbPath) + sfx));
      dbCall(p.dbPath, join(p.root, "system"), {
        rows: p.dbRows.map((r) => ({ id: r.id, path: r.neu })),
      });
      step({ kind: "db", db: p.dbPath, rows: p.dbRows, backup });
      log(`DB: ${p.dbRows.length} proje yolu`);
    }
    // 11. Windows kaydı
    for (const r of p.registry) {
      if (r.kind === "task") {
        const xml = readTaskXml(r.name);
        if (!xml) throw new Error(`zamanlayıcı görevi okunamadı: ${r.name}`);
        step({ kind: "task", name: r.name, xml });
        writeTaskXml(r.name, mapText(xml, p.root));
        log(`zamanlayıcı: ${r.name}`);
      } else {
        const v = readShortcut(r.path);
        step({ kind: "shortcut", path: r.path, value: v });
        writeShortcut(
          r.path,
          Object.fromEntries(
            Object.entries(v).map(([k, x]) => [k, mapText(String(x ?? ""), p.root)]),
          ),
        );
        log(`kısayol: ${r.path}`);
      }
    }
    // 12. Claude oturum geçmişi kopyaları
    for (const c of p.claudeDirs) {
      cpSync(c.from, c.to, { recursive: true, errorOnExist: true, force: false });
      step({ kind: "claude-copy", from: c.from, to: c.to });
      log(`oturum geçmişi kopyalandı: ${basename(c.to)}`);
    }
    // 13. bekçiler
    for (const name of GUARDS) {
      const f = join(p.root, name);
      if (existsSync(f)) throw new Error(`${f} taşımadan sonra hâlâ var`);
      writeFileSync(f, GUARD_TEXT);
      step({ kind: "guard", path: f });
    }
    // 14. eski geçiş günlükleri
    const first = join(logDir, "first-pass");
    for (const f of p.oldLogs) {
      mkdirSync(first, { recursive: true });
      renameRetry(join(p.root, f), join(first, f));
      step({ kind: "move", from: join(p.root, f), to: join(first, f) });
    }
    g.done = true;
    g.finished = new Date().toISOString();
    save();
    return logPath;
  } catch (e) {
    log(`HATA: ${e.message}; yapılanlar geri alınıyor`);
    try {
      undo(g, { log });
      g.rolledBack = true;
    } catch (e2) {
      g.rollbackError = String(e2.message);
      log(`GERİ ALMA HATASI: ${e2.message}`);
    }
    g.error = String(e.message);
    save();
    throw e;
  }
}

/** Günlük adımlarını ters sırayla geri alır. */
function undo(g, o = {}) {
  const log = o.log ?? (() => {});
  const errors = [];
  const tryDo = (name, f) => {
    try {
      f();
      log(`geri alındı: ${name}`);
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
    }
  };
  // Geçişten sonra depolara yeni commit girdiyse dur (başkasının işi kaybolmasın).
  for (const s of g.steps.filter((x) => ["land", "memory"].includes(x.kind) && x.after)) {
    const repo = isDir(s.repo) ? s.repo : mapPath(s.repo, g.root);
    if (isDir(repo) && git(repo, ["rev-parse", "HEAD"]) !== s.after)
      throw new Error(
        `${repo} geçişten sonra ilerlemiş; geri alma elle yapılmalı (beklenen ${s.after.slice(0, 7)})`,
      );
  }
  const repairs = [];
  for (const s of [...g.steps].reverse()) {
    if (s.kind === "guard")
      tryDo(
        `bekçi ${s.path}`,
        () => existsSync(s.path) && statSync(s.path).isFile() && rmSync(s.path),
      );
    else if (s.kind === "claude-copy")
      tryDo(`oturum kopyası ${basename(s.to)}`, () =>
        rmSync(s.to, { recursive: true, force: true }),
      );
    else if (s.kind === "shortcut") tryDo("kısayol", () => writeShortcut(s.path, s.value));
    else if (s.kind === "task") tryDo("zamanlayıcı", () => writeTaskXml(s.name, s.xml));
    else if (s.kind === "db")
      tryDo("DB", () => {
        const sysNow = existsSync(join(g.root, "system"))
          ? join(g.root, "system")
          : join(g.root, "sistem");
        dbCall(s.db, sysNow, { rows: s.rows.map((r) => ({ id: r.id, path: r.old })) });
      });
    else if (s.kind === "content") tryDo(`içerik ${s.file}`, () => writeFileSync(s.file, s.old));
    else if (s.kind === "link")
      tryDo(`junction ${s.path}`, () => {
        if (isLink(s.path)) removeLink(s.path);
      });
    else if (s.kind === "repair") repairs.push(s);
    else if (s.kind === "rmdir") tryDo("merkez", () => mkdirSync(s.path, { recursive: true }));
    else if (s.kind === "move") tryDo(`taşıma ${basename(s.to)}`, () => renameRetry(s.to, s.from));
    else if (s.kind === "unlink")
      tryDo(`junction ${s.path}`, () => {
        if (!isLink(s.path)) makeLink(s.path, s.target);
      });
    else if (s.kind === "memory")
      tryDo(`hafıza ${basename(s.repo)}`, () => {
        // Diskte geri adlandır (izli, izli ama değişmiş ve izlenmeyen dosyalar birlikte), sonra HEAD ve index
        // eski commit'e (--mixed: çalışma ağacındaki değişiklikler kalır). reset --keep değişmiş izli dosyada durur.
        const neu = join(s.repo, MEMORY_DIR_NEW);
        const old = join(s.repo, MEMORY_DIR_OLD);
        if (existsSync(neu)) {
          if (existsSync(old)) throw new Error(`${old} zaten var; geri adlandırılamadı`);
          const back = Object.fromEntries(Object.entries(MEMORY_FILE_MAP).map(([a, b]) => [b, a]));
          for (const f of readdirSync(neu))
            if (back[f] && !existsSync(join(neu, back[f])))
              renameRetry(join(neu, f), join(neu, back[f]));
          renameRetry(neu, old);
        }
        if (s.after !== s.before) git(s.repo, ["reset", "-q", "--mixed", s.before]);
      });
    else if (s.kind === "leftovers")
      tryDo("sistem kalıntıları", () => {
        for (const m of [...s.moved].reverse()) {
          mkdirSync(dirname(m.from), { recursive: true });
          renameRetry(m.to, m.from);
        }
      });
    else if (s.kind === "land")
      tryDo(`teslim ${basename(s.repo)}`, () => git(s.repo, ["reset", "-q", "--keep", s.before]));
  }
  // Taşımalar geri alındıktan sonra worktree bağları eski yollarla onarılır.
  for (const s of repairs) {
    const repo = mapBackRepo(s.repo, g);
    const paths = s.paths.map((x) => mapBack(x, g));
    tryDo(`worktree ${basename(repo)}`, () => git(repo, ["worktree", "repair", ...paths]));
  }
  // Teslimin main üzerine yeniden kurduğu dallar eski uçlarına; yalnız eski main üstündeki commit'ler eski uca denk (patch-id) ise.
  for (const d of g.branches ?? []) {
    if (!d.worktree || !existsSync(d.worktree)) continue;
    tryDo(`dal ${d.name}`, () => {
      if (git(d.worktree, ["rev-parse", "HEAD"]) === d.tip) return;
      const cherry = git(d.worktree, ["cherry", d.tip, "HEAD", d.mainBefore])
        .split(/\r?\n/)
        .filter((l) => l.startsWith("+"));
      if (cherry.length)
        throw new Error(`dalda geçişten sonra yeni commit var (${cherry.length}); elle bakılmalı`);
      git(d.worktree, ["reset", "-q", "--keep", d.tip]);
    });
  }
  if (errors.length) throw new Error(`Geri almada hata:\n${errors.join("\n")}`);
}

/** Yeni yolu eskiye çevirir (günlükteki taşımalara göre). */
function mapBack(p, g) {
  let out = resolve(p);
  const moves = g.steps.filter((s) => s.kind === "move").reverse();
  for (const m of moves) if (under(out, m.to)) out = join(m.from, relative(m.to, out));
  return out;
}
function mapBackRepo(p, g) {
  return isDir(p) ? p : mapBack(p, g);
}

/** Günlükten geçişi geri alır (Workspace kapalıyken). */
export function rollback(logPath, o = {}) {
  const g = JSON.parse(readFileSync(logPath, "utf8"));
  if (g.rolledBack) throw new Error("Bu günlük zaten geri alınmış.");
  if (o.processCheck !== false) {
    for (const f of [join(g.root, "data", "team", "terminal-sunucusu.json")]) {
      if (!existsSync(f)) continue;
      try {
        const pid = Number(JSON.parse(readFileSync(f, "utf8"))?.pid);
        if (pid > 0) {
          process.kill(pid, 0);
          throw new Error(
            `Mensyn açık (terminal sunucusu PID ${pid}): önce scripts\\stop.ps1 ile kapatın.`,
          );
        }
      } catch (e) {
        if (e.code !== "ESRCH") throw e;
      }
    }
  }
  undo(g, o);
  g.rolledBack = true;
  g.rolledBackAt = new Date().toISOString();
  writeFileSync(logPath, JSON.stringify(g, null, 2));
}

/** Geçiş sonrası denetim. Boş dizi = sağlıklı. */
export function finalCheck(root, o = {}) {
  const issues = [];
  for (const [old, neu] of ROOT_MOVES) {
    if (old !== "depo" || existsSync(join(root, neu))) {
      if (!existsSync(join(root, neu))) issues.push(`${neu} yok`);
    }
    if (existsSync(join(root, old)) && statSync(join(root, old)).isDirectory())
      issues.push(`${old} hâlâ klasör`);
  }
  if (
    existsSync(join(root, "merkez")) &&
    statSync(join(root, "merkez")).isDirectory() &&
    !readdirSync(join(root, "merkez")).length
  )
    issues.push("boş merkez duruyor");
  const repoList = [join(root, "system"), join(root, "data", "knowledge")];
  const pj = join(root, "projects");
  if (existsSync(pj))
    for (const e of readdirSync(pj, { withFileTypes: true }))
      if (e.isDirectory() && existsSync(join(pj, e.name, ".git"))) repoList.push(join(pj, e.name));
  for (const r of repoList) {
    if (!existsSync(join(r, ".git"))) continue;
    if (existsSync(join(r, MEMORY_DIR_OLD))) issues.push(`${r}: .hafiza duruyor`);
    for (const w of worktreesOf(r)) {
      if (w.prunable || !existsSync(w.path))
        issues.push(`${basename(r)}: kopuk worktree ${w.path}`);
      else if (!gitTry(w.path, ["rev-parse", "HEAD"]).ok)
        issues.push(`${basename(r)}: worktree açılmıyor ${w.path}`);
      else if (
        under(w.path, root) &&
        /[\\/](\.calisma|sistem|projeler)[\\/]/i.test(relative(root, w.path).replace(/^/, sep))
      )
        issues.push(`${basename(r)}: worktree eski yolda ${w.path}`);
    }
  }
  for (const c of [join(root, "system"), ...(o.worktrees ?? [])])
    for (const l of existsSync(c) ? linkCandidates(c) : [])
      if (!existsSync(linkTarget(l))) issues.push(`kopuk junction ${l} → ${linkTarget(l)}`);
  if (o.expectedHeads)
    for (const w of o.expectedHeads) {
      if (!existsSync(w.newPath)) issues.push(`worktree yok: ${w.newPath}`);
      else if (gitTry(w.newPath, ["rev-parse", "HEAD"]).out !== w.head && !w.landed)
        issues.push(`HEAD değişti: ${w.newPath}`);
    }
  const kb = join(root, "data", "knowledge");
  if (existsSync(kb)) {
    const scan = scanFiles(knowledgeBaseTargets(kb));
    if (scan.length) issues.push(report(scan, kb));
  }
  return issues;
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(argv) {
  const guess = [resolve(SYSTEM_REPO, ".."), resolve(SYSTEM_REPO, "..", "..", "..")].find((d) =>
    existsSync(join(d, "data")),
  );
  const root = resolve(
    arg(argv, "--root") ?? process.env.WORKSPACE_ROOT ?? guess ?? resolve(SYSTEM_REPO, ".."),
  );
  const log = (s) => console.log(s);
  if (argv.includes("--rollback")) {
    const f = arg(argv, "--rollback");
    if (!f) throw new Error("Kullanım: --rollback <günlük.json>");
    rollback(resolve(f), { log });
    console.log(
      "Geçiş geri alındı. Mensyn'i eski yoldan başlatabilirsiniz (sistem\\scripts\\start.ps1).",
    );
    return 0;
  }
  if (argv.includes("--holders")) {
    // Geçiş betiği (gecis-calistir) Workspace'in kendi tutan süreçlerini bununla bulup kapatır.
    console.log(JSON.stringify(classifyHolders(folderHolders(holderDirs(root)), ownDirs(root))));
    return 0;
  }
  const o = {
    root,
    role: arg(argv, "--role"),
    branch: arg(argv, "--branch"),
    approvedSystem: arg(argv, "--approved-system"),
    approvedKnowledge: arg(argv, "--approved-knowledge"),
    claudeHome: arg(argv, "--claude-home"),
    registry: !argv.includes("--no-registry"),
    taskName: arg(argv, "--task-name"),
    shortcut: arg(argv, "--shortcut"),
    requireApproved: argv.includes("--apply"),
  };
  const p = plan(o);
  console.log(planText(p));
  if (!argv.includes("--apply")) {
    console.log("\nKuru çalıştırma: değişiklik yapılmadı. Uygulamak için --apply ekleyin.");
    return p.errors.length ? 1 : 0;
  }
  const logPath = apply(p, { skipChecks: argv.includes("--skip-checks"), log });
  const issues = finalCheck(root, {
    expectedHeads: p.worktrees.map((w) => ({
      ...w,
      landed: [p.system.worktree, p.knowledge.worktree].some((x) => x && low(x) === low(w.path)),
    })),
  });
  console.log(`\nGeçiş tamam. Günlük: ${logPath}`);
  if (issues.length) console.log(`Son denetimde sorun:\n${issues.join("\n")}`);
  else console.log("Son denetim temiz. Mensyn'i başlatın.");
  return issues.length ? 2 : 0;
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
