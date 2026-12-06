// Geliştirici kurulumu akışları ve "Sürüm çıkar": sahte ana depo (yerel yalın depo), sahte fork, sahte gh.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { installKind } from "../packages/shared/src/install-kind.mjs";
import { verifyTagSignature } from "../packages/shared/src/core-version.mjs";
import { propose, remoteBranchName, status, sync } from "./contrib.mjs";
import { bump, cut, keygen, status as releaseStatus } from "./release.mjs";

const temps = [];
const temp = (p) => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
const git = (cwd, ...a) =>
  execFileSync("git", a, { cwd, encoding: "utf8", windowsHide: true }).trim();
const ident = (cwd) => {
  git(cwd, "config", "user.email", "t@example.invalid");
  git(cwd, "config", "user.name", "t");
};
const commitFile = (cwd, f, text, msg) => {
  writeFileSync(join(cwd, f), text);
  git(cwd, "add", f);
  git(cwd, "commit", "-q", "-m", msg);
};

let env;
let root;
let upstream;
let upstreamWork;
let forkRepo;
let ghLog;
beforeEach(() => {
  env = { ...process.env };
  const base = temp("contrib-");
  // Ana depo (yalın) + ona yazan ikinci kopya (Yöneticinin tarafı).
  upstream = join(base, "upstream.git");
  git(base, "init", "-q", "--bare", "-b", "main", upstream);
  upstreamWork = join(base, "upstream-work");
  git(base, "clone", "-q", upstream, upstreamWork);
  ident(upstreamWork);
  commitFile(upstreamWork, "app.txt", "one\ntwo\nthree\n", "Initial");
  git(upstreamWork, "push", "-q", "origin", "main");
  // Katkıcının geliştirici kurulumu: <kök>\system = git clone.
  root = join(base, "root");
  mkdirSync(root);
  git(root, "clone", "-q", upstream, "system");
  const sys = join(root, "system");
  ident(sys);
  git(sys, "config", "mensyn.upstream", "mensyn-test/mensyn");
  forkRepo = join(base, "fork.git");
  git(base, "init", "-q", "--bare", forkRepo);
  ghLog = join(base, "gh.jsonl");
  const stub = join(base, "gh-stub.mjs");
  writeFileSync(
    stub,
    `import { appendFileSync } from "node:fs";
const a = process.argv.slice(2);
appendFileSync(${JSON.stringify(ghLog)}, JSON.stringify(a) + "\\n");
if (a[0] === "api" && a[1] === "user") console.log("contrib-user");
else if (a[0] === "repo" && a[1] === "fork") console.log("forked");
else if (a[0] === "pr" && a[1] === "create") console.log("https://github.com/mensyn-test/mensyn/pull/42");
else { console.error("unexpected gh " + a.join(" ")); process.exit(1); }`,
  );
  process.env.MENSYN_GH = stub;
  process.env.MENSYN_RELEASE_KEY = join(base, "no-key");
});
afterEach(() => {
  process.env = env;
});
const ghCalls = () =>
  readFileSync(ghLog, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

describe("geliştirici kurulumu: Mensyn'e öner", () => {
  it("yerel commit'li dal fork'a gönderilir, ana depoya PR açılır; onaysız çalışmaz", () => {
    const sys = join(root, "system");
    expect(installKind(root)).toBe("developer");
    git(sys, "switch", "-q", "-c", "agent-1/fix-typo");
    commitFile(sys, "app.txt", "one\n2\nthree\n", "Fix the second line");
    git(sys, "remote", "add", "fork", forkRepo);
    const st = status(root);
    expect(st.branches).toEqual([
      { name: "agent-1/fix-typo", ahead: 1, subjects: ["Fix the second line"] },
    ]);
    expect(st.upstream).toBe("mensyn-test/mensyn");
    expect(() => propose({ root, branch: "agent-1/fix-typo", title: "Fix typo" })).toThrow(
      /approval/,
    );
    const r = propose({ root, branch: "agent-1/fix-typo", title: "Fix typo", yes: true });
    expect(r).toMatchObject({
      result: "proposed",
      url: "https://github.com/mensyn-test/mensyn/pull/42",
      branch: "fix-typo",
      commits: 1,
    });
    expect(git(forkRepo, "log", "--format=%s", "-1", "fix-typo")).toBe("Fix the second line");
    const pr = ghCalls().find((c) => c[0] === "pr");
    expect(pr).toEqual(
      expect.arrayContaining([
        "--repo",
        "mensyn-test/mensyn",
        "--base",
        "main",
        "--head",
        "contrib-user:fix-typo",
        "--title",
        "Fix typo",
      ]),
    );
    expect(pr[pr.indexOf("--body") + 1]).toContain("- Fix the second line");
  });

  it("fork yoksa gh ile oluşturulur ve uzak depo eklenir", () => {
    const sys = join(root, "system");
    commitFile(sys, "new.txt", "x", "Add a file");
    // Gerçek GitHub yerine: fork adresi oluşunca yerel sahte fork'a yönlendirilir.
    git(
      sys,
      "config",
      `url.${forkRepo.replace(/\\/g, "/")}.insteadOf`,
      "https://github.com/contrib-user/mensyn.git",
    );
    const r = propose({
      root,
      branch: "main",
      title: "Add a file",
      yes: true,
      now: new Date("2026-12-06T12:34:00Z"),
    });
    expect(r.branch).toBe("proposal-20261206-1234");
    expect(ghCalls().map((c) => c.slice(0, 2).join(" "))).toEqual([
      "api user",
      "repo fork",
      "pr create",
    ]);
    expect(git(sys, "config", "--get", "remote.fork.url")).toBe(
      "https://github.com/contrib-user/mensyn.git",
    );
    expect(git(forkRepo, "log", "--format=%s", "-1", "proposal-20261206-1234")).toBe("Add a file");
    expect(remoteBranchName("calisan3/a b")).toBe("a-b");
  });

  it("ana depo kurulumunda (imza anahtarı) ve ileride commit yokken öneri reddedilir", () => {
    expect(() => propose({ root, branch: "main", title: "x", yes: true })).toThrow(
      /no commits ahead/,
    );
    const key = join(root, "release");
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", key], {
      windowsHide: true,
    });
    writeFileSync(
      join(root, "system", "allowed_signers"),
      `release@mensyn namespaces="git" ${readFileSync(`${key}.pub`, "utf8").trim()}\n`,
    );
    process.env.MENSYN_RELEASE_KEY = key;
    expect(installKind(root)).toBe("maintainer");
    expect(() => propose({ root, branch: "main", title: "x", yes: true })).toThrow(
      /main Mensyn repository/,
    );
  });
});

describe("geliştirici kurulumu: Ana depodan güncelle", () => {
  it("ana depodaki yeni commit yerel main'e birleşir (yerel commit korunur)", () => {
    const sys = join(root, "system");
    commitFile(sys, "local.txt", "mine", "Local change");
    commitFile(upstreamWork, "upstream.txt", "theirs", "Upstream change");
    git(upstreamWork, "push", "-q", "origin", "main");
    expect(() => sync({ root })).toThrow(/approval/);
    const r = sync({ root, yes: true });
    expect(r).toMatchObject({ result: "merged", commits: 1 });
    expect(readFileSync(join(sys, "upstream.txt"), "utf8")).toBe("theirs");
    expect(readFileSync(join(sys, "local.txt"), "utf8")).toBe("mine");
    expect(sync({ root, yes: true }).result).toBe("up-to-date");
  });

  it("çakışmada birleştirme geri alınır, main dokunulmamış kalır, çakışan dosyalar döner", () => {
    const sys = join(root, "system");
    commitFile(sys, "app.txt", "one\nLOCAL\nthree\n", "Local edit");
    const before = git(sys, "rev-parse", "HEAD");
    commitFile(upstreamWork, "app.txt", "one\nUPSTREAM\nthree\n", "Upstream edit");
    git(upstreamWork, "push", "-q", "origin", "main");
    const r = sync({ root, yes: true });
    expect(r).toEqual({ result: "conflict", commits: 1, files: ["app.txt"] });
    expect(git(sys, "rev-parse", "HEAD")).toBe(before);
    expect(git(sys, "status", "--porcelain")).toBe("");
  });
});

describe("Sürüm çıkar (ana depo)", () => {
  it("anahtar üretilir, imzalı etiket main'e atılır ve doğrulanır; gönderilmez", () => {
    const sys = join(root, "system");
    const keyDir = temp("release-key-");
    const backup = join(keyDir, "backup");
    const k = keygen({ key: join(keyDir, "mensyn-release"), backup });
    expect(k.created).toBe(true);
    expect(k.signer).toMatch(/^release@mensyn namespaces="git" ssh-ed25519 /);
    expect(readFileSync(join(backup, "mensyn-release.pub"), "utf8")).toContain("ssh-ed25519");
    expect(keygen({ key: join(keyDir, "mensyn-release") }).created).toBe(false);
    process.env.MENSYN_RELEASE_KEY = k.key;
    writeFileSync(join(sys, "allowed_signers"), `${k.signer}\n`);
    git(sys, "add", "allowed_signers");
    git(sys, "commit", "-q", "-m", "Add release signers", "-m", "Surum-notu: İmzalı sürümler");
    expect(installKind(root)).toBe("maintainer");
    const st = releaseStatus(root);
    expect(st).toMatchObject({
      last: null,
      key: true,
      notes: ["İmzalı sürümler"],
      suggest: { patch: "v0.0.1", minor: "v0.1.0" },
    });
    expect(() => cut({ root, version: "v0.1.0" })).toThrow(/approval/);
    const r = cut({ root, version: "v0.1.0", yes: true });
    expect(r).toMatchObject({
      result: "tagged",
      tag: "v0.1.0",
      principal: "release@mensyn",
      pushed: false,
    });
    expect(verifyTagSignature(sys, "v0.1.0", join(sys, "allowed_signers")).ok).toBe(true);
    expect(git(sys, "for-each-ref", "--format=%(contents:subject)", "refs/tags/v0.1.0")).toBe(
      "Mensyn v0.1.0",
    );
    expect(() => cut({ root, version: "v0.1.0", yes: true })).toThrow(/already exists/);
    expect(() => cut({ root, version: "v0.0.9", yes: true })).toThrow(/not newer/);
    // Ana depoya hiçbir şey gönderilmedi.
    expect(git(upstream, "tag", "--list")).toBe("");
    expect(bump("v1.2.3-beta.1", "patch")).toBe("v1.2.3");
    expect(bump("v1.2.3", "major")).toBe("v2.0.0");
  });

  it("anahtar allowed_signers'ta değilse etiket atılmaz", () => {
    const keyDir = temp("release-key-");
    const k = keygen({ key: join(keyDir, "mensyn-release") });
    process.env.MENSYN_RELEASE_KEY = k.key;
    expect(() => cut({ root, version: "v0.1.0", yes: true })).toThrow(/no release key/);
  });
});
