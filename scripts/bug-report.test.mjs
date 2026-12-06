// Hata bildirimi taslağı: kişisel veri ayıklanır, onaysız gönderilmez, sahte gh ile issue açılır.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draft, list, logSummary, reportPath, send } from "./bug-report.mjs";
import { githubSlug, scrub } from "./mensyn-common.mjs";

const temps = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
  delete process.env.MENSYN_GH;
});

let root;
let logDir;
let ghLog;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "bug-report-"));
  temps.push(root);
  const sys = join(root, "system");
  mkdirSync(sys);
  const g = (...a) => execFileSync("git", a, { cwd: sys, windowsHide: true });
  g("init", "-q", "-b", "main");
  g("remote", "add", "origin", "https://github.com/mensyn-test/mensyn.git");
  logDir = join(root, "data", "logs");
  mkdirSync(logDir, { recursive: true });
  const now = Date.now();
  writeFileSync(
    join(logDir, "coordinator.log"),
    [
      JSON.stringify({ level: 30, time: now, msg: "started" }),
      JSON.stringify({
        level: 50,
        time: now,
        msg: `task failed in ${join(root, "system", "apps", "x.ts")}`,
        err: { message: "boom for jane.doe@example.com" },
      }),
      JSON.stringify({
        level: 40,
        time: now,
        msg: `token ghp_${"abcdefghij".repeat(2)}0123 from 100.64.0.77 at laptop.tail1234.ts.net`,
      }),
    ].join("\n"),
  );
  writeFileSync(
    join(logDir, "web.log"),
    `2026-12-06T10:00:00Z Error: cannot read ${join(homedir(), "secret.txt")}\nall good\n`,
  );
  // Sahte gh: çağrıyı kaydeder, issue adresi döner.
  ghLog = join(root, "gh-calls.json");
  const stub = join(root, "gh-stub.mjs");
  writeFileSync(
    stub,
    `import { appendFileSync, readFileSync } from "node:fs";
const input = process.argv.includes("-") ? readFileSync(0, "utf8") : "";
appendFileSync(${JSON.stringify(ghLog)}, JSON.stringify({ args: process.argv.slice(2), input }) + "\\n");
console.log("https://github.com/mensyn-test/mensyn/issues/7");`,
  );
  process.env.MENSYN_GH = stub;
});

describe("hata bildirimi", () => {
  it("ayıklama: yol, e-posta, IP, token, Tailscale adı, kullanıcı adı", () => {
    const s = scrub(
      `${join(root, "a")} ${homedir()}\\x mail a.b@example.com ip 10.0.0.5 local 127.0.0.1 ghp_1234567890abcdefgh x.y.ts.net ${userInfo().username}`,
      { root },
    );
    expect(s).toContain("<root>");
    expect(s).toContain("~\\x");
    expect(s).toContain("<email>");
    expect(s).toContain("<ip>");
    expect(s).toContain("127.0.0.1");
    expect(s).toContain("<secret>");
    expect(s).toContain("<host>");
    expect(s).not.toContain(userInfo().username);
    expect(githubSlug("git@github.com:a/b.git")).toBe("a/b");
    expect(githubSlug("https://github.com/a/b")).toBe("a/b");
  });

  it("taslak: adımlar, sürüm satırı ve ayıklanmış günlük özeti", () => {
    const r = draft({
      root,
      logDir,
      title: "Approval card freezes",
      steps: `1. Open ${join(root, "data", "x")}\n2. Press approve`,
      expected: "Card closes",
      actual: "Spinner forever",
    });
    const text = readFileSync(r.file, "utf8");
    expect(text).toContain("<!-- status: draft -->");
    expect(text).toContain("# Approval card freezes");
    expect(text).toContain("developer install");
    expect(text).toContain("ERROR task failed");
    expect(text).toContain("<root>");
    expect(text).not.toContain(root);
    expect(text).not.toContain("jane.doe@example.com");
    expect(text).not.toContain("ghp_");
    expect(text).not.toContain("100.64.0.77");
    expect(text).not.toContain(homedir());
    expect(logSummary(logDir).some((l) => l.includes("started"))).toBe(false);
    expect(list(root)).toHaveLength(1);
    expect(list(root)[0]).toMatchObject({ title: "Approval card freezes", status: "draft" });
  });

  it("onaysız gönderilmez; onayla sahte gh'ye issue açılır, ikinci gönderim yok", () => {
    const [r] = list(root);
    expect(() => send({ root, file: r.file })).toThrow(/approval/);
    expect(() => reportPath(root, "../x.md")).toThrow(/invalid/);
    const out = send({ root, file: r.file, yes: true });
    expect(out).toMatchObject({
      result: "sent",
      repo: "mensyn-test/mensyn",
      url: "https://github.com/mensyn-test/mensyn/issues/7",
    });
    const call = JSON.parse(readFileSync(ghLog, "utf8").trim().split("\n")[0]);
    expect(call.args.slice(0, 4)).toEqual(["issue", "create", "--repo", "mensyn-test/mensyn"]);
    expect(call.input).toContain("## Steps to reproduce");
    expect(call.input).not.toContain("<!--");
    expect(list(root)[0]).toMatchObject({
      status: "sent",
      url: "https://github.com/mensyn-test/mensyn/issues/7",
    });
    expect(send({ root, file: r.file, yes: true }).result).toBe("already-sent");
  });
});
