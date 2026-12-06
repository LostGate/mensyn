// Geliştirici kurulumunda (git clone) ana depoyla iki akış (Mensyn). Ana depo kurulumunda (maintainer:
// sürüm imza anahtarı bu makinede) ikisi de gizli/kapalı; kullanıcı kurulumunda yok.
//   status   yerel dallar (ana depodan ileride olanlar), fork uzak deposu, ana depodan geride mi
//   propose  "Mensyn'e öner": dalı kullanıcının GitHub fork'una gönderir, `gh` ile ana depoya PR açar.
//            Her seferinde kullanıcının onayıyla (--yes; arayüzde onay düğmesi).
//   sync     "Ana depodan güncelle": origin/main çekilip yerel main'e birleştirilir. Çakışırsa birleştirme
//            geri alınır ve çakışan dosyalar döner (ekip çözer); başarılıysa arayüz canlı güncellemeyi ister.
//
//   node contrib.mjs status  [--root <kök>]
//   node contrib.mjs propose --branch <dal> --title "…" [--body "…"] --yes [--root <kök>]
//   node contrib.mjs sync    --yes [--root <kök>]
// Ana deponun GitHub adı: `git config mensyn.upstream` (ör. LostGate/mensyn), yoksa origin adresinden.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installKind } from "../packages/shared/src/install-kind.mjs";
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { defaultRoot, gh, git, githubSlug, tryGit } from "./mensyn-common.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const FORK_REMOTE = "fork";

/** @param {string} root */
const checkout = (root) => join(resolve(root), "system");

/** @param {string} dir */
export function upstreamSlug(dir) {
  const own = tryGit(["config", "--get", "mensyn.upstream"], dir);
  if (own.ok && /^[\w.-]+\/[\w.-]+$/.test(own.out)) return own.out;
  const origin = tryGit(["remote", "get-url", "origin"], dir);
  return origin.ok ? githubSlug(origin.out) : null;
}

/** @param {string} root */
function requireDeveloper(root) {
  const kind = installKind(root);
  if (kind === "user")
    throw new Error(
      "this is a user install: the core is locked; propose changes from a developer install (git clone)",
    );
  if (kind === "maintainer")
    throw new Error("this is the main Mensyn repository: proposing and syncing are not used here");
  return kind;
}

/**
 * @param {string} root
 * @returns {{ kind: string, upstream: string | null, fork: string | null, behind: number | null, dirty: boolean,
 *   branches: { name: string, ahead: number, subjects: string[] }[] }}
 */
export function status(root) {
  const dir = checkout(root);
  const kind = installKind(root);
  const base = tryGit(["rev-parse", "--verify", "--quiet", "origin/main"], dir).ok
    ? "origin/main"
    : null;
  const branches = [];
  if (base) {
    for (const name of git(["for-each-ref", "refs/heads", "--format=%(refname:short)"], dir)
      .split(/\r?\n/)
      .filter(Boolean)) {
      const ahead = Number(git(["rev-list", "--count", `${base}..${name}`], dir));
      if (!ahead) continue;
      const subjects = git(["log", "--format=%s", "-n", "10", `${base}..${name}`], dir)
        .split(/\r?\n/)
        .filter(Boolean);
      branches.push({ name, ahead, subjects });
    }
  }
  const fork = tryGit(["remote", "get-url", FORK_REMOTE], dir);
  return {
    kind,
    upstream: upstreamSlug(dir),
    fork: fork.ok ? fork.out : null,
    behind:
      base && tryGit(["rev-parse", "--verify", "--quiet", "main"], dir).ok
        ? Number(git(["rev-list", "--count", `main..${base}`], dir))
        : null,
    dirty: git(["status", "--porcelain", "--untracked-files=no"], dir) !== "",
    branches,
  };
}

/** Fork'taki dal adı: main'den öneri zaman damgalı, diğerleri dal adının son parçası. @param {string} b @param {Date} now */
export function remoteBranchName(b, now = new Date()) {
  if (b === "main" || b === "master")
    return `proposal-${now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13)}`;
  return (
    b
      .replace(/^.*\//, "")
      .replace(/[^\w.-]+/g, "-")
      .slice(0, 60) || "proposal"
  );
}

/**
 * "Mensyn'e öner": dal → kullanıcının fork'u → ana depoya PR. Onaysız çalışmaz.
 * @param {{ root: string, branch: string, title: string, body?: string, yes?: boolean, now?: Date }} o
 */
export function propose(o) {
  if (!o.yes) throw new Error("proposing needs the user's approval (--yes)");
  const root = resolve(o.root);
  requireDeveloper(root);
  const dir = checkout(root);
  const st = status(root);
  const branch = st.branches.find((b) => b.name === o.branch);
  if (!branch) throw new Error(`branch ${o.branch} has no commits ahead of origin/main`);
  if (!st.upstream)
    throw new Error("the Mensyn repository is unknown (set git config mensyn.upstream owner/name)");
  if (!o.title?.trim()) throw new Error("propose needs --title");
  const login = gh(["api", "user", "--jq", ".login"], { cwd: dir }).trim();
  if (!login) throw new Error("GitHub sign-in is missing (gh auth login)");
  let fork = st.fork;
  if (!fork) {
    gh(["repo", "fork", st.upstream, "--clone=false", "--remote=false"], { cwd: dir });
    fork = `https://github.com/${login}/${st.upstream.split("/")[1]}.git`;
    git(["remote", "add", FORK_REMOTE, fork], dir);
  }
  const remoteBranch = remoteBranchName(o.branch, o.now);
  git(["push", FORK_REMOTE, `${o.branch}:refs/heads/${remoteBranch}`], dir);
  const body =
    o.body?.trim() ||
    [
      ...branch.subjects.map((s) => `- ${s}`),
      "",
      "Proposed from a Mensyn developer install. The maintainer reviews and decides.",
    ].join("\n");
  const url = gh(
    [
      "pr",
      "create",
      "--repo",
      st.upstream,
      "--base",
      "main",
      "--head",
      `${login}:${remoteBranch}`,
      "--title",
      o.title.trim(),
      "--body",
      body,
    ],
    { cwd: dir },
  )
    .split(/\r?\n/)
    .filter(Boolean)
    .at(-1);
  return { result: "proposed", url, fork, branch: remoteBranch, commits: branch.ahead };
}

/**
 * "Ana depodan güncelle": origin/main → yerel main. Çakışmada birleştirme geri alınır (main dokunulmamış kalır).
 * @param {{ root: string, yes?: boolean }} o
 * @returns {{ result: "up-to-date" | "merged" | "conflict", commits?: number, files?: string[], head?: string }}
 */
export function sync(o) {
  if (!o.yes) throw new Error("syncing needs the user's approval (--yes)");
  const root = resolve(o.root);
  requireDeveloper(root);
  const dir = checkout(root);
  const current = git(["rev-parse", "--abbrev-ref", "HEAD"], dir);
  if (current !== "main") throw new Error(`the main checkout is on ${current}, not main`);
  if (git(["status", "--porcelain", "--untracked-files=no"], dir))
    throw new Error("the main checkout has uncommitted changes");
  git(["fetch", "--quiet", "origin"], dir);
  const behind = Number(git(["rev-list", "--count", "main..origin/main"], dir));
  if (!behind) return { result: "up-to-date" };
  const r = tryGit(["merge", "--no-edit", "origin/main"], dir);
  if (!r.ok) {
    const files = tryGit(["diff", "--name-only", "--diff-filter=U"], dir)
      .out.split(/\r?\n/)
      .filter(Boolean);
    tryGit(["merge", "--abort"], dir);
    return { result: "conflict", commits: behind, files };
  }
  return { result: "merged", commits: behind, head: git(["rev-parse", "HEAD"], dir) };
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = { _: argv[0] ?? "" };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[a.slice(2)] = true;
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

if (isMainModule(import.meta.url)) {
  const a = parseArgs(process.argv.slice(2));
  const root = String(a.root ?? defaultRoot(HERE));
  const str = (/** @type {string} */ k) => (typeof a[k] === "string" ? String(a[k]) : undefined);
  try {
    if (a._ === "status") console.log(JSON.stringify(status(root)));
    else if (a._ === "propose")
      console.log(
        JSON.stringify(
          propose({
            root,
            branch: str("branch") ?? "",
            title: str("title") ?? "",
            body: str("body"),
            yes: a.yes === true,
          }),
        ),
      );
    else if (a._ === "sync") console.log(JSON.stringify(sync({ root, yes: a.yes === true })));
    else {
      console.error("usage: contrib.mjs status|propose|sync [--root <kök>]");
      process.exit(2);
    }
  } catch (e) {
    console.error(/** @type {Error} */ (e).message);
    process.exit(1);
  }
}
