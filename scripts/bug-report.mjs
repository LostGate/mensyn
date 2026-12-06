// Kullanıcı kurulumunda çekirdek hatası bildirimi (Mensyn): ekip çekirdeğe kod yazamaz (core-lock.mjs);
// hata bulursa Yöneticinin deposuna gidecek bir taslak hazırlar. Taslakta yeniden üretme adımları, sürüm,
// günlük özeti var; kişisel veri ayıklanır (mensyn-common.mjs scrub). Gönderme yalnız kullanıcının onayıyla
// (Ayarlar > Sürüm'deki "Gönder" ya da terminalde açık onaydan sonra `send --yes`).
//
//   node bug-report.mjs draft --title "…" --steps "…" [--expected "…"] [--actual "…"] [--notes "…"] [--root <kök>]
//   node bug-report.mjs list  [--root <kök>]
//   node bug-report.mjs show  --file <ad>
//   node bug-report.mjs send  --file <ad> --yes          (gh issue create; MENSYN_GH ile sahte gh)
// Taslaklar: <veri>\bug-reports\<zaman>-<konu>.md (başında durum satırları).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { release as osRelease } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as cv from "../packages/shared/src/core-version.mjs";
import { installKind } from "../packages/shared/src/install-kind.mjs";
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { dataFolder } from "../packages/shared/src/yerlesim.mjs";
import { readEnv } from "./core-update.mjs";
import { defaultRoot, gh, githubSlug, scrub, tryGit, upstreamUrl } from "./mensyn-common.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPORT_DIR = "bug-reports";

/** @param {string} root */
export const reportDir = (root) => join(dataFolder(resolve(root)), REPORT_DIR);

const slug = (/** @type {string} */ s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .slice(0, 40) || "report";

/**
 * Son 24 saatin uyarı/hata satırları (pino JSON ya da düz metin), en yeni 30 tanesi.
 * @param {string} logDir @param {number} [max]
 */
export function logSummary(logDir, max = 30) {
  if (!existsSync(logDir)) return [];
  const since = Date.now() - 24 * 60 * 60_000;
  /** @type {{ t: number, line: string }[]} */
  const out = [];
  for (const f of readdirSync(logDir)) {
    if (!/\.log$/i.test(f)) continue;
    const file = join(logDir, f);
    try {
      const st = statSync(file);
      if (st.mtimeMs < since || st.size === 0) continue;
      const text = readFileSync(file, "utf8").slice(-400_000);
      for (const raw of text.split(/\r?\n/)) {
        if (!raw.trim()) continue;
        let t = st.mtimeMs;
        let line = null;
        if (raw.startsWith("{")) {
          try {
            const j = JSON.parse(raw);
            if (typeof j.level === "number" && j.level >= 40) {
              t = typeof j.time === "number" ? j.time : Date.parse(j.time) || t;
              const err = j.err?.message ?? j.error?.message ?? "";
              line = `${new Date(t).toISOString()} ${j.level >= 50 ? "ERROR" : "WARN"} ${j.msg ?? ""}${err ? `: ${err}` : ""}`;
            }
          } catch {
            // düz satır
          }
        } else if (
          /\b(error|fail(ed)?|exception|warn(ing)?)\b/i.test(raw) &&
          !/\b0 (errors?|failed)\b/i.test(raw)
        ) {
          const m = /^\[?(\d{4}-\d\d-\d\dT[\d:.]+Z?)/.exec(raw);
          if (m) t = Date.parse(m[1]) || t;
          line = raw.slice(0, 300);
        }
        if (line && t >= since) out.push({ t, line: `[${f}] ${line}`.slice(0, 320) });
      }
    } catch {
      // okunamayan dosya
    }
  }
  return out
    .sort((a, b) => a.t - b.t)
    .slice(-max)
    .map((x) => x.line);
}

/** @param {string} root */
function versionLine(root) {
  const kind = installKind(root);
  const version = cv.currentVersion(root);
  const sys = cv.corePaths(root).system;
  const commit = tryGit(["rev-parse", "--short", "HEAD"], sys);
  const integ = kind === "user" ? cv.checkIntegrity(root, { signature: false }).state : null;
  return [
    `Mensyn ${version ?? "(no version tag)"}`,
    kind === "user" ? "user install" : kind === "maintainer" ? "main repo" : "developer install",
    commit.ok ? `commit ${commit.out}` : null,
    integ ? `core ${integ}` : null,
    `Windows ${osRelease()}`,
    `Node ${process.versions.node}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * @param {{ root: string, title: string, steps: string, expected?: string, actual?: string, notes?: string,
 *   logDir?: string, now?: Date }} o
 */
export function draft(o) {
  const root = resolve(o.root);
  if (!o.title?.trim() || !o.steps?.trim()) throw new Error("draft needs --title and --steps");
  const logDir = o.logDir ?? readEnv(root).logDir;
  const now = o.now ?? new Date();
  const s = (/** @type {string | undefined} */ x) => scrub(String(x ?? "").trim(), { root });
  const logs = logSummary(logDir).map((l) => s(l));
  const body = [
    `**Version:** ${s(versionLine(root))}`,
    "",
    "## Steps to reproduce",
    s(o.steps),
    "",
    "## Expected",
    s(o.expected) || "_(not given)_",
    "",
    "## Actual",
    s(o.actual) || "_(not given)_",
    ...(o.notes?.trim() ? ["", "## Notes", s(o.notes)] : []),
    "",
    "## Log summary (last 24 h, warnings and errors)",
    logs.length ? ["```", ...logs, "```"].join("\n") : "_(no warnings or errors)_",
    "",
    "_Drafted by the Mensyn team in a user install; personal data (paths, names, e-mail, IPs, keys) was removed._",
  ].join("\n");
  const title = s(o.title).slice(0, 120);
  const dir = reportDir(root);
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = join(dir, `${stamp}-${slug(o.title)}.md`);
  writeFileSync(
    file,
    `<!-- status: draft -->\n<!-- created: ${now.toISOString()} -->\n# ${title}\n\n${body}\n`,
  );
  return { file, title };
}

/** @param {string} file */
export function parseReport(file) {
  const text = readFileSync(file, "utf8");
  const meta = Object.fromEntries(
    [...text.matchAll(/^<!-- (\w+): (.*?) -->$/gm)].map((m) => [m[1], m[2]]),
  );
  const title = /^# (.+)$/m.exec(text)?.[1] ?? basename(file);
  const body = text.replace(/^<!-- .*? -->\r?\n/gm, "").replace(/^# .+\r?\n\r?\n?/m, "");
  return {
    file: basename(file),
    title,
    status: meta.status === "sent" ? "sent" : "draft",
    created: meta.created ?? null,
    url: meta.url ?? null,
    body,
  };
}

/** @param {string} root */
export function list(root) {
  const dir = reportDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .reverse()
    .map((f) => parseReport(join(dir, f)));
}

/** Taslak adı yalnız klasördeki bir dosya olabilir (yol geçişi yok). @param {string} root @param {string} name */
export function reportPath(root, name) {
  const base = basename(String(name ?? ""));
  if (!base.endsWith(".md") || base !== name) throw new Error(`invalid report name: ${name}`);
  const file = join(reportDir(root), base);
  if (!existsSync(file)) throw new Error(`report not found: ${name}`);
  return file;
}

/**
 * Taslağı ana depoya issue olarak gönderir. `yes` (kullanıcı onayı) olmadan çalışmaz.
 * @param {{ root: string, file: string, yes?: boolean }} o
 */
export function send(o) {
  if (!o.yes) throw new Error("sending needs the user's approval (--yes)");
  const root = resolve(o.root);
  const file = reportPath(root, o.file);
  const r = parseReport(file);
  if (r.status === "sent") return { result: "already-sent", url: r.url };
  const repo = githubSlug(upstreamUrl(root) ?? "");
  if (!repo) throw new Error("the Mensyn repository is not on GitHub (origin)");
  const url = gh(["issue", "create", "--repo", repo, "--title", r.title, "--body-file", "-"], {
    input: r.body,
  })
    .split(/\r?\n/)
    .filter(Boolean)
    .at(-1);
  const text = readFileSync(file, "utf8").replace(
    "<!-- status: draft -->",
    `<!-- status: sent -->\n<!-- url: ${url} -->`,
  );
  writeFileSync(file, text);
  return { result: "sent", url, repo };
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
    if (a._ === "draft") {
      const r = draft({
        root,
        title: str("title") ?? "",
        steps: str("steps") ?? "",
        expected: str("expected"),
        actual: str("actual"),
        notes: str("notes"),
      });
      console.log(JSON.stringify(r));
      console.error(
        `Draft written: ${r.file}\nShow it to the user; send only after their approval: node bug-report.mjs send --file ${basename(r.file)} --yes`,
      );
    } else if (a._ === "list") {
      console.log(JSON.stringify(list(root).map(({ body: _body, ...x }) => x)));
    } else if (a._ === "show") {
      console.log(JSON.stringify(parseReport(reportPath(root, str("file") ?? ""))));
    } else if (a._ === "send") {
      console.log(JSON.stringify(send({ root, file: str("file") ?? "", yes: a.yes === true })));
    } else {
      console.error("usage: bug-report.mjs draft|list|show|send [--root <kök>]");
      process.exit(2);
    }
  } catch (e) {
    console.error(/** @type {Error} */ (e).message);
    process.exit(1);
  }
}
