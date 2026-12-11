// release.mjs: tek adımda sürüm (sürüm commit'i → dışa aktarım → yayın deposu commit'i → imzalı etiket).
// Dışa aktarım burada sahte (deponun izlenen dosyalarını kopyalar; MENSYN_FAKE_TRACE=1 iken iz bulur);
// gerçek export.mjs kendi testinde (temiz-kurulum/clean.test.mjs) ve uçtan uca denemede.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyTagSignature } from "../packages/shared/src/core-version.mjs";
import { bump, cut, publishRepoPath, pushCommands, status } from "./release.mjs";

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
/** Kök (system = sistem deposu, data\archive\mensyn-release\repo = yayın deposu), beta.3 yayımlanmış. */
function setup() {
  const root = temp("rel-root-");
  const sys = join(root, "system");
  mkdirSync(join(sys, "scripts", "temiz-kurulum"), { recursive: true });
  git(["init", "-q", "-b", "main", sys]);
  identity(sys);
  const signers = `release@mensyn namespaces="git" ${readFileSync(`${key}.pub`, "utf8").trim()}\n`;
  writeFileSync(join(sys, "allowed_signers"), signers);
  writeFileSync(join(sys, "package.json"), '{\n  "name": "w",\n  "version": "0.2.0-beta.3"\n}\n');
  writeFileSync(
    join(sys, "package-lock.json"),
    '{\n  "name": "w",\n  "version": "0.2.0-beta.3",\n  "packages": { "": { "version": "0.2.0-beta.3" } }\n}\n',
  );
  writeFileSync(join(sys, "scripts", "temiz-kurulum", "export.mjs"), FAKE_EXPORT());
  writeFileSync(join(sys, "app.txt"), "beta.3\n");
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
  git(["commit", "-qm", "Mensyn v0.2.0-beta.3"], publish, at("2020-01-02T00:00:00Z"));
  git(
    [
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${key.replace(/\\/g, "/")}`,
      "tag",
      "-s",
      "v0.2.0-beta.3",
      "-m",
      "Mensyn v0.2.0-beta.3",
    ],
    publish,
    at("2020-01-02T00:00:00Z"),
  );
  // beta.3'ten sonra sistem deposunda bir değişiklik (sürüm notlu).
  writeFileSync(join(sys, "app.txt"), "beta.4\n");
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
    expect(bump("v0.2.0-beta.3", "beta")).toBe("v0.2.0-beta.4");
    expect(bump("v0.2.0-beta.3", "patch")).toBe("v0.2.0");
    expect(bump("v0.2.0-beta.3", "minor")).toBe("v0.3.0");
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
      last: "v0.2.0-beta.3",
      commits: 1,
      notes: ["Güncelleme düğmesi düzeldi"],
      key: true,
      publish: { repo: publish, ready: true },
    });
    expect(st.suggest.beta).toBe("v0.2.0-beta.4");
  }, 60_000);

  it("cut: sürüm commit'i, yayın deposunda notlu commit + doğrulanan imzalı etiket, göndermez", () => {
    const { root, sys, publish } = setup();
    const before = git(["rev-parse", "HEAD"], publish);
    const r = cut({ root, version: "v0.2.0-beta.4", yes: true, env });
    expect(r).toMatchObject({
      result: "released",
      tag: "v0.2.0-beta.4",
      principal: "release@mensyn",
      pushed: false,
      versionCommitted: "0.2.0-beta.4",
    });
    // Sistem deposu: sürüm commit'i + aynı etiket kaynak commit'te.
    expect(JSON.parse(readFileSync(join(sys, "package.json"), "utf8")).version).toBe(
      "0.2.0-beta.4",
    );
    expect(git(["rev-parse", "v0.2.0-beta.4^{commit}"], sys)).toBe(r.source);
    // Yayın deposu: beta.3'ün üstüne tek commit, yazar Mensyn, notlar "Surum-notu:" satırı.
    expect(git(["rev-parse", "HEAD^"], publish)).toBe(before);
    expect(git(["rev-parse", "HEAD"], publish)).toBe(r.commit);
    expect(git(["log", "-1", "--format=%an <%ae>|%cn <%ce>"], publish)).toBe(
      "Mensyn <workspace@localhost>|Mensyn <workspace@localhost>",
    );
    expect(git(["log", "-1", "--format=%B"], publish)).toContain(
      "Surum-notu: Güncelleme düğmesi düzeldi",
    );
    expect(readFileSync(join(publish, "app.txt"), "utf8").trim()).toBe("beta.4");
    expect(git(["status", "--porcelain"], publish)).toBe("");
    expect(
      verifyTagSignature(publish, "v0.2.0-beta.4", join(publish, "allowed_signers")),
    ).toMatchObject({ ok: true, principal: "release@mensyn", commit: r.commit });
    // Uzak adres yok: önce remote add, sonra main ve etiket.
    expect(r.push).toEqual([
      expect.stringMatching(/remote add origin https:\/\/github\.com\/LostGate\/mensyn\.git$/),
      expect.stringMatching(/push origin main$/),
      expect.stringMatching(/push origin v0\.2\.0-beta\.4$/),
    ]);
    git(["remote", "add", "origin", "https://example.invalid/m.git"], publish);
    expect(pushCommands(publish, "v1.0.0")).toHaveLength(2);
    // Aynı sürüm ikinci kez çıkmaz; eski numara da.
    expect(() => cut({ root, version: "v0.2.0-beta.4", yes: true, env })).toThrow(/already exists/);
    expect(() => cut({ root, version: "v0.2.0-beta.2", yes: true, env })).toThrow(/not newer/);
  }, 180_000);

  it("iz bulunursa, depo kirliyse ya da onay yoksa yayın deposunda hiçbir şey değişmez", () => {
    const { root, publish } = setup();
    const head = git(["rev-parse", "HEAD"], publish);
    expect(() => cut({ root, version: "v0.2.0-beta.4", env })).toThrow(/approval/);
    expect(() =>
      cut({ root, version: "v0.2.0-beta.4", yes: true, env: { ...env, MENSYN_FAKE_TRACE: "1" } }),
    ).toThrow(/open export stopped: Tarama 1 iz buldu/);
    writeFileSync(join(publish, "app.txt"), "local edit\n");
    expect(() => cut({ root, version: "v0.2.0-beta.5", yes: true, env })).toThrow(
      /uncommitted changes/,
    );
    expect(git(["rev-parse", "HEAD"], publish)).toBe(head);
    expect(git(["tag", "--list"], publish)).toBe("v0.2.0-beta.3");
  }, 180_000);

  it("yayın deposu yoksa açık hata", () => {
    const { root } = setup();
    const missing = join(root, "yok");
    expect(existsSync(missing)).toBe(false);
    expect(() =>
      cut({ root, version: "v0.2.0-beta.4", yes: true, env, publishRepo: missing }),
    ).toThrow(/no publish repo/);
    expect(status(root, { env, publishRepo: missing }).publish).toEqual({
      repo: missing,
      ready: false,
    });
  }, 60_000);
});
