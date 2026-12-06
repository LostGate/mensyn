// Kullanıcı kurulumunda çekirdek kilidi (Mensyn, Yönetici kararı 2026-12-06): kullanıcı istese de ekip
// kendi kurulumunda çekirdeği değiştiremez; ortak geliştirme yalnız ana depoya PR ile. Katmanlar:
//   1. Ekip terminallerinin kancası (bu dosyadaki lockDecision) + izin listesi (lockDenyRules):
//      `<kök>\core` ve `<kök>\system` (bağlantı) altına yazma reddedilir. Katmanlar (extensions\overrides,
//      <veri>\knowledge\rules, eklentiler) serbest.
//   2. Sürüm klasöründeki git'li dosyalar salt okunur (setTrackedReadOnly).
//   3. Bütünlük denetimi (core-version.mjs checkIntegrity): yine de değişen dosya yakalanır, geri yüklenir.
// Kabuk komutu denetimi en iyi çaba: yazan komut + kilitli yol birlikte görülürse reddedilir. Asıl güvence
// 2 ve 3. Geliştirici kurulumunda (system gerçek checkout) hiçbir şey yapmaz.
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { corePaths, isCoreLayout } from "./core-version.mjs";

const WIN = process.platform === "win32";
const norm = (/** @type {string} */ p) => {
  const r = resolve(p).replace(/[\\/]+$/, "");
  return WIN ? r.toLowerCase() : r;
};

/** Git Bash yolu (/c/x, /mnt/c/x) → C:\x; diğerleri aynen. @param {string} p */
export function nativePath(p) {
  const s = String(p ?? "")
    .trim()
    .replace(/^["']|["']$/g, "");
  if (!WIN) return s;
  const m = /^\/(?:mnt\/)?([a-zA-Z])(\/.*)?$/.exec(s);
  return m ? `${m[1].toUpperCase()}:${(m[2] ?? "/").replace(/\//g, "\\")}` : s;
}

/** Var olan en yakın üst klasörün gerçek yolu + kalan kısım (bağlantı/junction üzerinden yazmayı yakalar). @param {string} p */
function realish(p) {
  let cur = resolve(p);
  const rest = [];
  for (let i = 0; i < 64; i++) {
    if (existsSync(cur)) {
      try {
        return join(realpathSync.native(cur), ...rest.reverse());
      } catch {
        return join(cur, ...rest.reverse());
      }
    }
    const up = dirname(cur);
    if (up === cur) break;
    rest.push(cur.slice(up.length).replace(/^[\\/]/, ""));
    cur = up;
  }
  return resolve(p);
}

/** Kilitli klasörler: core, system (bağlantı) ve bağlantının hedefi. @param {string} root */
export function lockedDirs(root) {
  const p = corePaths(root);
  const out = [p.core, p.system];
  try {
    out.push(realpathSync.native(p.system));
  } catch {
    // bağlantı yoksa yalnız mantıksal yollar
  }
  return [...new Set(out.map(norm))];
}

/** Kilit yalnız sürüm klasörü düzeninde (kullanıcı kurulumu). */
export function isLocked(/** @type {string} */ root) {
  return isCoreLayout(root);
}

/** @param {string} root @param {string} p @param {string} [cwd] */
export function isLockedPath(root, p, cwd = root) {
  if (!p) return false;
  const raw = nativePath(p);
  const abs = isAbsolute(raw) ? raw : resolve(nativePath(cwd), raw);
  const cands = [norm(abs), norm(realish(abs))];
  const locked = lockedDirs(root);
  const sep = WIN ? "\\" : "/";
  return cands.some((c) => locked.some((l) => c === l || c.startsWith(l + sep)));
}

/**
 * Claude Code izin listesi: dosya düzenleyen bütün araçlar (Edit kuralı Write/MultiEdit/NotebookEdit'i
 * de kapsar) kilitli klasörlerde reddedilir; izin kipi ne olursa olsun deny geçerlidir. Windows yolu
 * POSIX biçiminde yazılır (C:\x → //c/x).
 * @param {string} root
 */
export function lockDenyRules(root) {
  const posix = (/** @type {string} */ p) => {
    const r = resolve(p).replace(/\\/g, "/");
    const m = /^([a-zA-Z]):(\/.*)$/.exec(r);
    return m ? `//${m[1].toLowerCase()}${m[2]}` : `/${r}`;
  };
  const p = corePaths(root);
  const dirs = [p.core, p.system];
  try {
    dirs.push(realpathSync.native(p.system));
  } catch {
    // yoksa
  }
  const uniq = [...new Set(dirs.map((d) => posix(d).replace(/\/+$/, "")))];
  return uniq.map((d) => `Edit(${d}/**)`);
}

export const LOCK_REASON = [
  "This is a Mensyn user install: the core (core\\ and system\\) is locked and cannot be changed here, even if the user asks.",
  "Customize through the layers instead: extensions\\overrides, <data>\\knowledge\\rules or a plugin.",
  "If you found a bug in the core, do not patch it: write a bug report draft with",
  '  node <root>\\system\\scripts\\bug-report.mjs draft --title "…" --steps "…" --expected "…" --actual "…"',
  "and show it to the user; sending it to the Mensyn repository needs the user's approval (bug-report.mjs send).",
].join("\n");

// Yazan komutlar (kabuk denetimi). Okuyanlar (cat, grep, git log/diff/status, Get-Content) serbest.
const MUTATING = [
  /(^|\s)(rm|rmdir|del|erase|rd|mv|move|ren|rename|touch|mkdir|md|truncate|shred|unlink|ln|chmod|chown|attrib|icacls|takeown|patch|tee|dd|install)(\s|$)/i,
  /(^|\s)(sed|perl|ruby)\s+(-[a-zA-Z]*\s+)*-[a-zA-Z]*i/i,
  /\b(Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Rename-Item|Clear-Content|Set-ItemProperty|Expand-Archive|Compress-Archive|Clear-Item|New-ItemProperty)\b/i,
  /\b(WriteAllText|WriteAllBytes|WriteAllLines|AppendAllText|File\]::(Delete|Move|Copy|Create|Replace)|Directory\]::(Delete|Move|CreateDirectory))\b/i,
  /\.IsReadOnly\s*=|\bwriteFileSync\b|\bwriteFile\b|\bappendFileSync\b|\bunlinkSync\b|\brmSync\b|\brenameSync\b|\bcopyFileSync\b|\bcpSync\b|\bchmodSync\b|\bopen\([^)]*['"][wa]['"]/i,
  /(^|\s)git(\s+-C\s+\S+)?(\s+-c\s+\S+)*\s+(commit|checkout|reset|apply|am|merge|rebase|pull|cherry-pick|revert|restore|switch|stash|clean|add|rm|mv|update-index|worktree|tag|branch\s+-[dDmMf]|fetch)\b/i,
  /(^|\s)(npm|pnpm|yarn|npx)\s+(i|install|ci|add|update|up|uninstall|remove|rm|link|unlink|dedupe|prune|rebuild|pkg|version|init)\b/i,
  /(^|\s)(robocopy|xcopy|copy|cp|Copy-Item|tar|unzip|7z)(\s|$)/i,
];
const COPY = /(^|\s)(robocopy|xcopy|copy|cp|Copy-Item|tar|unzip|7z)(\s|$)/i;
const REDIRECT =
  /(?:^|[^0-9&<>|])(?:\d?>>?|&>>?|\|\s*(?:Out-File|Set-Content|Add-Content|tee)(?:\s+-\w+)*)\s*("[^"]*"|'[^']*'|[^\s;&|]+)/gi;
const CD =
  /^\s*(?:cd|chdir|pushd|Set-Location|sl)(?:\s+-(?:LiteralPath|Path))?\s+("[^"]*"|'[^']*'|\S+)\s*$/i;
const GIT_C = /(?:^|\s)git\s+-C\s+("[^"]*"|'[^']*'|\S+)/i;

/** Kabuk komutundaki yol adayları (tırnaklı ya da çıplak, sürücü/göreli). @param {string} s */
function pathTokens(s) {
  const out = [];
  for (const m of s.matchAll(/"([^"]+)"|'([^']+)'|([^\s"';|&<>(){}=,]+)/g)) {
    const t = m[1] ?? m[2] ?? m[3] ?? "";
    if (/[\\/]/.test(t) || /^[a-zA-Z]:/.test(t) || /^(core|system)$/i.test(t))
      out.push(t.replace(/^-\w+:/, ""));
  }
  return out;
}

/**
 * Kabuk komutu kilitli bir yere yazıyor mu. Komut `;`, `&&`, `||`, satır sonuyla parçalanır; `cd` sonraki
 * parçaların klasörünü değiştirir. Bir parça yazan komutsa ve kilitli yol içeriyorsa (ya da klasörü
 * kilitliyse) reddedilir; kopyalamada yalnız hedef (son yol) sayılır; yönlendirmede (`>`) hedef.
 * @param {string} root @param {string} command @param {string} [cwd]
 * @returns {string | null} kilitli yol ya da null
 */
export function commandWritesLocked(root, command, cwd = root) {
  let dir = cwd;
  for (const part of String(command ?? "").split(/\r?\n|;|&&|\|\|/)) {
    const seg = part.trim();
    if (!seg) continue;
    const cd = CD.exec(seg);
    if (cd) {
      const target = nativePath(cd[1]);
      dir = isAbsolute(target) ? target : resolve(nativePath(dir), target);
      continue;
    }
    const gitC = GIT_C.exec(seg);
    const segDir = gitC ? resolve(nativePath(dir), nativePath(gitC[1])) : dir;
    for (const m of seg.matchAll(REDIRECT)) {
      const target = m[1];
      if (/^(nul|\$null|\/dev\/null)$/i.test(target.replace(/["']/g, ""))) continue;
      if (isLockedPath(root, target, segDir)) return target;
    }
    if (!MUTATING.some((r) => r.test(seg))) continue;
    // Yönlendirme dışındaki komut: dosya adları
    const noRedirect = seg.replace(REDIRECT, " ");
    const tokens = pathTokens(noRedirect);
    if (
      COPY.test(noRedirect) &&
      !/(^|\s)(rm|del|Remove-Item|mv|move|Move-Item)(\s|$)/i.test(noRedirect)
    ) {
      const last = tokens.at(-1);
      if (last && isLockedPath(root, last, segDir)) return last;
      if (tokens.length < 2 && isLockedPath(root, ".", segDir)) return segDir;
      continue;
    }
    const hit = tokens.find((t) => isLockedPath(root, t, segDir));
    if (hit) return hit;
    if (isLockedPath(root, ".", segDir)) return segDir;
  }
  return null;
}

const FILE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/**
 * Claude Code PreToolUse kanca kararı. Kilitli değilse ya da araç ilgisizse null (araç olduğu gibi sürer).
 * @param {any} input kanca girdisi (tool_name, tool_input, cwd)
 * @param {string} root
 */
export function lockDecision(input, root) {
  if (!isLocked(root)) return null;
  const tool = input?.tool_name;
  const ti = input?.tool_input ?? {};
  const cwd = typeof input?.cwd === "string" && input.cwd ? input.cwd : root;
  let hit = null;
  if (FILE_TOOLS.has(tool)) {
    const p = ti.file_path ?? ti.notebook_path ?? ti.path;
    if (typeof p === "string" && isLockedPath(root, p, cwd)) hit = p;
  } else if (tool === "Bash" || tool === "PowerShell") {
    hit = commandWritesLocked(root, String(ti.command ?? ""), cwd);
  }
  if (!hit) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `${LOCK_REASON.replace(/<root>/g, root)}\n(Blocked path: ${hit})`,
    },
  };
}

export { setTrackedReadOnly, trackedFiles } from "./core-version.mjs";
