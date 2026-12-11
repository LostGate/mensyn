// release.mjs: tek adımda sürüm (sürüm commit'i → dışa aktarım → yayın deposu commit'i → imzalı etiket).
// Dışa aktarım burada sahte (deponun izlenen dosyalarını kopyalar; MENSYN_FAKE_TRACE=1 iken iz bulur);
// gerçek export.mjs kendi testinde (temiz-kurulum/clean.test.mjs) ve uçtan uca denemede.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyTagSignature } from "../packages/shared/src/core-version.mjs";
import { bump, checkExport, cut, publishRepoPath, pushCommands, status } from "./release.mjs";

const win = process.platform === "win32";
// Git Bash'in GNU tar'ı Windows yollarını bozar: Windows'un kendi tar'ı.
const TAR = join(process.env.SystemRoot || "C:/Windows", "System32", "tar.exe");
const temps = [];
const temp = (p) => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const git = (args, cwd, env) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...env },
  }).trim();
/** Dışa aktarım denetimi sahte: gerçeği (typecheck + lint) kendi testinde. */
const ok = () => {};
const at = (iso) => ({ GIT_AUTHOR_DATE: iso, GIT_COMMITTER_DATE: iso });
const identity = (dir) => {
  git(["config", "user.email", "t@example.invalid"], dir);
  git(["config", "user.name", "t"], dir);
};

const FAKE_EXPORT = () => `import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const arg = (n) => process.argv[process.argv.indexOf("--" + n) + 1];
const out = arg("cikti");
mkdirSync(join(out, "system"), { recursive: true });
writeFileSync(join(out, "iz-taramasi.md"), "# rapor\\n");
if (process.env.MENSYN_FAKE_TRACE === "1") { console.error("Tarama 1 iz buldu"); process.exit(1); }
const tar = join(out, "src.tar");
execFileSync("git", ["archive", "--format=tar", "-o", tar, arg("ref")], { windowsHide: true });
execFileSync(${JSON.stringify(TAR)}, ["-xf", tar, "-C", join(out, "system")], { windowsHide: true });
execFileSync(process.execPath, ["-e", "require('fs').rmSync(process.argv[1])", tar], { windowsHide: true });
`;

let key;
let env;
/** Kök (system = sistem deposu, data\archive\mensyn-release\repo = yayın deposu), beta.13 yayımlanmış. */
function setup() {
  const root = temp("rel-root-");
  const sys = join(root, "system");
  mkdirSync(join(sys, "scripts", "temiz-kurulum"), { recursive: true });
  git(["init", "-q", "-b", "main", sys]);
  identity(sys);
  const signers = `release@mensyn namespaces="git" ${readFileSync(`${key}.pub`, "utf8").trim()}\n`;
  writeFileSync(join(sys, "allowed_signers"), signers);
  writeFileSync(join(sys, "package.json"), '{\n  "name": "w",\n  "version": "0.2.0-beta.13"\n}\n');
  writeFileSync(
    join(sys, "package-lock.json"),
    '{\n  "name": "w",\n  "version": "0.2.0-beta.13",\n  "packages": { "": { "version": "0.2.0-beta.13" } }\n}\n',
  );
  writeFileSync(join(sys, "scripts", "temiz-kurulum", "export.mjs"), FAKE_EXPORT());
  writeFileSync(join(sys, "app.txt"), "beta.13\n");
  git(["add", "-A"], sys);
  git(["commit", "-qm", "Base"], sys, at("2020-01-01T00:00:00Z"));

  const publish = publishRepoPath(root, undefined, {});
  mkdirSync(publish, { recursive: true });
  git(["init", "-q", "-b", "main", publish]);
  identity(publish);
  execFileSync(TAR, ["-xf", "-", "-C", publish], {
    input: execFileSync("git", ["archive", "--format=tar", "main"], {
      cwd: sys,
      windowsHide: true,
    }),
    windowsHide: true,
  });
  git(["add", "-A"], publish);
  git(["commit", "-qm", "Mensyn v0.2.0-beta.13"], publish, at("2020-01-02T00:00:00Z"));
  git(
    [
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${key.replace(/\\/g, "/")}`,
      "tag",
      "-s",
      "v0.2.0-beta.13",
      "-m",
      "Mensyn v0.2.0-beta.13",
    ],
    publish,
    at("2020-01-02T00:00:00Z"),
  );
  // beta.13'ten sonra sistem deposunda bir değişiklik (sürüm notlu).
  writeFileSync(join(sys, "app.txt"), "beta.14\n");
  git(
    ["commit", "-qam", "Fix the update pill", "-m", "Surum-notu: Güncelleme düğmesi düzeldi"],
    sys,
    at("2030-01-01T00:00:00Z"),
  );
  return { root, sys, publish };
}

beforeAll(() => {
  if (!win) return;
  const keys = temp("rel-key-");
  key = join(keys, "release");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", key], {
    windowsHide: true,
  });
  env = { ...process.env, MENSYN_RELEASE_KEY: key, MENSYN_PUBLISH_REPO: "" };
}, 30_000);

describe("bump", () => {
  it("betadan sonraki beta; kararlıdan beta önerisi yok", () => {
    expect(bump("v0.2.0-beta.13", "beta")).toBe("v0.2.0-beta.14");
    expect(bump("v0.2.0-beta.13", "patch")).toBe("v0.2.0");
    expect(bump("v0.2.0-beta.13", "minor")).toBe("v0.3.0");
    expect(bump("v0.2.0", "beta")).toBeNull();
    expect(bump("v0.2.0", "patch")).toBe("v0.2.1");
  });
});

describe.skipIf(!win)("release", () => {
  it("status: son sürüm yayın deposundan, notlar o sürümden sonrası, beta önerisi", () => {
    const { root, publish } = setup();
    const st = status(root, { env });
    expect(st).toMatchObject({
      kind: "maintainer",
      last: "v0.2.0-beta.13",
      commits: 1,
      notes: ["Güncelleme düğmesi düzeldi"],
      key: true,
      publish: { repo: publish, ready: true },
    });
    expect(st.suggest.beta).toBe("v0.2.0-beta.14");
  }, 60_000);

  it("cut: sürüm commit'i, yayın deposunda notlu commit + doğrulanan imzalı etiket, göndermez", () => {
    const { root, sys, publish } = setup();
    const before = git(["rev-parse", "HEAD"], publish);
    const r = cut({ root, version: "v0.2.0-beta.14", yes: true, env, check: ok });
    expect(r).toMatchObject({
      result: "released",
      tag: "v0.2.0-beta.14",
      principal: "release@mensyn",
      pushed: false,
      versionCommitted: "0.2.0-beta.14",
    });
    // Sistem deposu: sürüm commit'i + aynı etiket kaynak commit'te.
    expect(JSON.parse(readFileSync(join(sys, "package.json"), "utf8")).version).toBe(
      "0.2.0-beta.14",
    );
    expect(git(["rev-parse", "v0.2.0-beta.14^{commit}"], sys)).toBe(r.source);
    // Yayın deposu: beta.13'ün üstüne tek commit, yazar Mensyn, notlar "Surum-notu:" satırı.
    expect(git(["rev-parse", "HEAD^"], publish)).toBe(before);
    expect(git(["rev-parse", "HEAD"], publish)).toBe(r.commit);
    expect(git(["log", "-1", "--format=%an <%ae>|%cn <%ce>"], publish)).toBe(
      "Mensyn <workspace@localhost>|Mensyn <workspace@localhost>",
    );
    expect(git(["log", "-1", "--format=%B"], publish)).toContain(
      "Surum-notu: Güncelleme düğmesi düzeldi",
    );
    expect(readFileSync(join(publish, "app.txt"), "utf8").trim()).toBe("beta.14");
    expect(git(["status", "--porcelain"], publish)).toBe("");
    expect(
      verifyTagSignature(publish, "v0.2.0-beta.14", join(publish, "allowed_signers")),
    ).toMatchObject({ ok: true, principal: "release@mensyn", commit: r.commit });
    // Uzak adres yok: önce remote add, sonra main ve etiket.
    expect(r.push).toEqual([
      expect.stringMatching(/remote add origin https:\/\/github\.com\/LostGate\/mensyn\.git$/),
      expect.stringMatching(/push origin main$/),
      expect.stringMatching(/push origin v0\.2\.0-beta\.14$/),
    ]);
    git(["remote", "add", "origin", "https://example.invalid/m.git"], publish);
    expect(pushCommands(publish, "v1.0.0")).toHaveLength(2);
    // Aynı sürüm ikinci kez çıkmaz; eski numara da.
    expect(() => cut({ root, version: "v0.2.0-beta.14", yes: true, env, check: ok })).toThrow(
      /already exists/,
    );
    expect(() => cut({ root, version: "v0.2.0-beta.12", yes: true, env, check: ok })).toThrow(
      /not newer/,
    );
  }, 180_000);

  it("iz bulunursa, depo kirliyse ya da onay yoksa yayın deposunda hiçbir şey değişmez", () => {
    const { root, publish } = setup();
    const head = git(["rev-parse", "HEAD"], publish);
    expect(() => cut({ root, version: "v0.2.0-beta.14", env })).toThrow(/approval/);
    expect(() =>
      cut({ root, version: "v0.2.0-beta.14", yes: true, env: { ...env, MENSYN_FAKE_TRACE: "1" } }),
    ).toThrow(/open export stopped: Tarama 1 iz buldu/);
    writeFileSync(join(publish, "app.txt"), "local edit\n");
    expect(() => cut({ root, version: "v0.2.0-beta.15", yes: true, env, check: ok })).toThrow(
      /uncommitted changes/,
    );
    expect(git(["rev-parse", "HEAD"], publish)).toBe(head);
    expect(git(["tag", "--list"], publish)).toBe("v0.2.0-beta.13");
  }, 180_000);

  it("dışa aktarım denetimi düşerse yayın deposunda commit ve etiket yok", () => {
    const { root, sys, publish } = setup();
    const head = git(["rev-parse", "HEAD"], publish);
    /** @type {string[]} */
    const seen = [];
    const fail = (/** @type {{ tree: string, source: string }} */ o) => {
      seen.push(readFileSync(join(o.tree, "app.txt"), "utf8").trim(), o.source);
      throw new Error("the open export fails typecheck (exit 1)");
    };
    expect(() => cut({ root, version: "v0.2.0-beta.14", yes: true, env, check: fail })).toThrow(
      /fails typecheck/,
    );
    expect(seen).toEqual(["beta.14", sys]);
    expect(git(["rev-parse", "HEAD"], publish)).toBe(head);
    expect(git(["tag", "--list"], publish)).toBe("v0.2.0-beta.13");
    expect(git(["tag", "--list", "v0.2.0-beta.14"], sys)).toBe("");
  }, 180_000);

  it("checkExport: kopyada çalışır, @workspace kopyanın paketine bağlanır, kaynağa dokunmaz", () => {
    const base = temp("rel-check-");
    const source = join(base, "source");
    const tree = join(base, "tree");
    const out = join(base, "out");
    for (const [dir, text] of [
      [source, "kaynak"],
      [tree, "aktarilan"],
    ]) {
      mkdirSync(join(dir, "packages", "shared"), { recursive: true });
      writeFileSync(join(dir, "packages", "shared", "index.txt"), text);
    }
    mkdirSync(join(source, "node_modules", "dep"), { recursive: true });
    writeFileSync(join(source, "node_modules", "dep", "x.txt"), "dep");
    mkdirSync(join(source, "node_modules", ".vite"));
    mkdirSync(join(source, "node_modules", "@workspace"));
    symlinkSync(
      join(source, "packages", "shared"),
      join(source, "node_modules", "@workspace", "shared"),
      "junction",
    );
    mkdirSync(join(tree, ".git"));
    writeFileSync(
      join(tree, "probe.mjs"),
      [
        'import { existsSync, readFileSync } from "node:fs";',
        'const ws = readFileSync("node_modules/@workspace/shared/index.txt", "utf8");',
        'const dep = readFileSync("node_modules/dep/x.txt", "utf8");',
        'console.log([ws, dep, existsSync(".git"), existsSync("node_modules/.vite")].join(" "));',
        'process.exit(ws === "aktarilan" && dep === "dep" ? 0 : 3);',
      ].join("\n"),
    );
    checkExport({ tree, source, out, checks: [{ name: "probe", args: ["probe.mjs"] }] });
    expect(readFileSync(join(out, "denetim-probe.log"), "utf8").trim()).toBe(
      "aktarilan dep false false",
    );
    writeFileSync(join(tree, "bad.mjs"), "process.exit(2)");
    expect(() =>
      checkExport({ tree, source, out, checks: [{ name: "bad", args: ["bad.mjs"] }] }),
    ).toThrow(/fails bad \(exit 2\).*denetim-bad\.log/);
    // Kopya silindi; kaynak node_modules ve dışa aktarılan ağaç yerinde.
    expect(existsSync(join(out, "denetim"))).toBe(false);
    expect(readFileSync(join(source, "node_modules", "dep", "x.txt"), "utf8")).toBe("dep");
    expect(readFileSync(join(source, "packages", "shared", "index.txt"), "utf8")).toBe("kaynak");
    expect(existsSync(join(tree, "node_modules"))).toBe(false);
  }, 60_000);

  it("yayın deposu yoksa açık hata", () => {
    const { root } = setup();
    const missing = join(root, "yok");
    expect(existsSync(missing)).toBe(false);
    expect(() =>
      cut({ root, version: "v0.2.0-beta.14", yes: true, env, check: ok, publishRepo: missing }),
    ).toThrow(/no publish repo/);
    expect(status(root, { env, publishRepo: missing }).publish).toEqual({
      repo: missing,
      ready: false,
    });
  }, 60_000);
});
