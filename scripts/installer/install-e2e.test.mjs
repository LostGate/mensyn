// Yükleyicinin kurulum yolu uçtan uca (exe'nin sihirbazı hariç): build.mjs'in hazırlık klasörü (etiketten
// küçük ağaç + git bundle) → setup.ps1 -Bundle (kullanıcı kurulumu: core\vX, imzalı etiket, ayarlar) →
// tekrar çalıştırma → uninstall.ps1. Deneme anahtarıyla imzalı etiket; paketler/derleme atlanır (-NoDeps).
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as cv from "../../packages/shared/src/core-version.mjs";
import { installKind } from "../../packages/shared/src/install-kind.mjs";
import { checkTag, stage } from "./build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const TAG = "v9.9.9";
const UPSTREAM = "https://example.invalid/mensyn.git";
const temps = [];
const temp = (p) => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) {
    spawnSync("cmd.exe", ["/d", "/c", `attrib -r "${d}\\*" /s /d >nul 2>&1`], {
      windowsHide: true,
    });
    rmSync(d, { recursive: true, force: true, maxRetries: 3 });
  }
});
const git = (args, cwd) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  }).trim();
const ps = (file, args) =>
  spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, ...args],
    { encoding: "utf8", windowsHide: true, timeout: 5 * 60_000 },
  );

let repo, key, staging;
beforeAll(async () => {
  // Çalışma ağacının izlenen + yeni dosyaları (commit'lenmemiş değişiklik dahil) tek commit'lik depoya.
  repo = temp("mensyn-inst-repo-");
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
    cwd: REPO,
    encoding: "utf8",
    windowsHide: true,
  })
    .split("\0")
    .filter(Boolean);
  for (const f of files) {
    const src = join(REPO, f);
    if (!existsSync(src) || !statSync(src).isFile()) continue;
    mkdirSync(dirname(join(repo, f)), { recursive: true });
    copyFileSync(src, join(repo, f));
  }
  key = join(temp("mensyn-inst-key-"), "release");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "test", "-f", key], {
    windowsHide: true,
  });
  const pub = readFileSync(`${key}.pub`, "utf8").split(" ").slice(0, 2).join(" ");
  writeFileSync(join(repo, "allowed_signers"), `release@mensyn namespaces="git" ${pub}\n`);
  git(["init", "-q", "-b", "main"], repo);
  git(["config", "core.autocrlf", "false"], repo);
  git(["add", "-A"], repo);
  git(["commit", "-q", "-m", "Release"], repo);
  git(["-c", "gpg.format=ssh", "-c", `user.signingkey=${key}`, "tag", "-s", TAG, "-m", TAG], repo);
  git(["tag", "-a", "v9.9.10", "-m", "unsigned"], repo);
  staging = temp("mensyn-inst-stage-");
  checkTag(repo, TAG, staging);
  await stage({ repo, tag: TAG, staging });
}, 180_000);

describe.runIf(process.platform === "win32")("installer install path", () => {
  it("refuses an unsigned tag at build time", () => {
    expect(() => checkTag(repo, "v9.9.10", temp("mensyn-inst-x-"))).toThrow(/not signed/);
  });

  it("stages a small tree, a bundle of the tag and the wizard art", () => {
    for (const f of [
      "tree/scripts/setup.ps1",
      "tree/scripts/core-update.mjs",
      "tree/scripts/uninstall.ps1",
      "tree/packages/shared/src/core-version.mjs",
      "mensyn.bundle",
      "mensyn.ico",
      "art/wizard-100.bmp",
      "art/small-200.bmp",
    ])
      expect(existsSync(join(staging, f)), f).toBe(true);
    expect(existsSync(join(staging, "tree", "apps", "web"))).toBe(false);
    const heads = execFileSync("git", ["bundle", "list-heads", join(staging, "mensyn.bundle")], {
      encoding: "utf8",
      windowsHide: true,
    });
    const refs = heads
      .trim()
      .split(/\r?\n/)
      .map((l) => l.split(" ")[1])
      .sort();
    expect(refs).toEqual(["HEAD", "refs/heads/main", `refs/tags/${TAG}`]);
  });

  it("installs a user install from the bundle, re-runs safely and uninstalls keeping data", () => {
    const root = join(temp("mensyn-inst-root-"), "Mensyn");
    const args = [
      "-Root",
      root,
      "-Bundle",
      join(staging, "mensyn.bundle"),
      "-Tag",
      TAG,
      "-Upstream",
      UPSTREAM,
      "-Unattended",
      "-SkipPrereqs",
      "-NoDeps",
      "-NoShortcut",
      "-NoSignIn",
      "-NoStart",
      "-Progress",
    ];
    const setup = join(staging, "tree", "scripts", "setup.ps1");
    const first = ps(setup, args);
    expect(first.status, first.stdout + first.stderr).toBe(0);
    for (const k of ["prereqs", "folder", "code", "settings"])
      expect(first.stdout).toContain(`##mensyn:step:${k}`);
    const done = /##mensyn:done:(.+)/.exec(first.stdout);
    expect(done && existsSync(done[1].trim())).toBe(true);

    expect(cv.isCoreLayout(root)).toBe(true);
    expect(cv.currentVersion(root)).toBe(TAG);
    expect(installKind(root)).toBe("user");
    expect(cv.verifyTag(root, TAG).ok).toBe(true);
    expect(git(["remote", "get-url", "origin"], join(root, "core", "repo.git"))).toBe(UPSTREAM);
    expect(readFileSync(join(root, "data", "config", ".env"), "utf8")).toMatch(/^WEB_PORT=\d+/m);
    expect(readFileSync(join(root, "data", "config", ".env"), "utf8")).toMatch(
      /^WORKSPACE_SAMPLE_PROJECT=0$/m,
    );
    expect(cv.checkIntegrity(root, { signature: false }).state).toBe("clean");
    // Çekirdek kilidi: izlenen dosyalar salt okunur.
    expect(statSync(join(root, "system", "package.json")).mode & 0o200).toBe(0);

    const again = ps(setup, args);
    expect(again.status, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).toMatch(/Zaten kurulu \(v9\.9\.9\)/);
    expect(cv.readState(root).history).toHaveLength(1);

    mkdirSync(join(root, "projects", "p"), { recursive: true });
    writeFileSync(join(root, "projects", "p", "a.md"), "keep");
    const un = ps(join(staging, "tree", "scripts", "uninstall.ps1"), ["-Root", root]);
    expect(un.status, un.stdout + un.stderr).toBe(0);
    expect(existsSync(join(root, "core"))).toBe(false);
    expect(existsSync(join(root, "system"))).toBe(false);
    expect(readFileSync(join(root, "projects", "p", "a.md"), "utf8")).toBe("keep");
    expect(existsSync(join(root, "data", "config", ".env"))).toBe(true);
  }, 300_000);
});
