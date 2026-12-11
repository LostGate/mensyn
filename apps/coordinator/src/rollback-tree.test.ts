// Canlı güncellemenin geri alma yolu (scripts/rollback-tree.ps1, yalnız Windows): önceki sürüm ayrı
// klasöre açılır; ana checkout'ta revert/staged değişiklik oluşmaz, main'in geçmişi ve HEAD'i değişmez.
// 2026-12-09: eski yol ana checkout'ta `git revert Onceki..Hedef` başlatıp çakışmada yarıda kaldı.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { repoRoot } from "./env";
import {
  markRollbackNotified,
  readRollback,
  rollbackNotice,
  rollbackNotified,
} from "./rollback-state";

const run = process.platform === "win32";
const scriptFile = join(repoRoot, "scripts", "rollback-tree.ps1");

describe("live-update.ps1 geri alma yolu (metin)", () => {
  it("ana checkout'ta geçmişi ya da çalışma ağacını değiştiren git komutu yok", () => {
    for (const name of ["live-update.ps1", "update.ps1", "rollback-tree.ps1"]) {
      const code = readFileSync(join(repoRoot, "scripts", name), "utf8")
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("#"))
        .join("\n");
      // Betikteki bütün git alt komutları: doğrudan çağrılar ve Invoke-GitQuiet dizileri.
      const used = [
        ...code.matchAll(/\bgit\s+-C\s+\S+\s+([a-z-]+)/g),
        ...code.matchAll(/Invoke-GitQuiet\s+\S+\s+@\("([a-z-]+)"/g),
      ].map((m) => m[1]);
      expect(used.length, name).toBeGreaterThan(0);
      // Yalnız okuyan komutlar, worktree (ayrı klasör) ve etiket; revert/reset/checkout/commit yok.
      for (const sub of used)
        expect(
          ["rev-parse", "status", "merge-base", "diff", "tag", "worktree"],
          `${name}: git ${sub}`,
        ).toContain(sub);
    }
  });

  it("başarısızlıkta önce geri alma klasörü, olmazsa ana checkout denenir; servisler kapalı bırakılmaz", () => {
    const s = readFileSync(join(repoRoot, "scripts", "live-update.ps1"), "utf8");
    expect(s).toContain("New-RollbackTree $root $Previous");
    expect(s).toContain("foreach ($dir in @($rollbackDir, $root))");
    expect(s).toContain("Set-RollbackInfo $root $Previous $Target $reason");
  });

  it("update.ps1 de aynı yolu kullanır: önceki sürüm geri alma klasöründen, olmazsa yeni sürüm yeniden açılır", () => {
    const s = readFileSync(join(repoRoot, "scripts", "update.ps1"), "utf8");
    const failure = s.slice(s.indexOf("önceki sürüme dönülüyor"));
    expect(failure).toContain("New-RollbackTree $root $Previous");
    expect(failure).toContain("Set-RollbackInfo $root $Previous $head $reason");
    expect(failure).toContain("Start-ServicesFrom $root $tree.Dir");
    expect(failure.indexOf("New-RollbackTree")).toBeLessThan(
      failure.indexOf('"start.ps1" "baslat.ps1"'),
    );
  });
});

describe.skipIf(!run)("rollback-tree.ps1 (geçici depoda)", () => {
  const base = mkdtempSync(join(tmpdir(), "geri-alma-"));
  const main = join(base, "system");
  const rollbackDir = join(base, "system-rollback");
  mkdirSync(main);
  const git = (dir: string, ...a: string[]) =>
    execFileSync("git", ["-C", dir, "-c", "user.email=x@x", "-c", "user.name=x", ...a], {
      windowsHide: true,
    })
      .toString()
      .trim();
  const commit = (content: string, message: string) => {
    writeFileSync(join(main, "a.txt"), content);
    git(main, "add", "a.txt");
    git(main, "commit", "-qm", message);
    return git(main, "rev-parse", "HEAD");
  };
  git(main, "init", "-q", "-b", "main");
  const previous = commit("önceki\n", "previous");
  commit("ara\n", "middle");
  const target = commit("hedef\n", "target");

  /** Betiği dot-source edip verilen komutları ErrorActionPreference=Stop altında (live-update.ps1 gibi) koşar. */
  const ps = (commands: string) =>
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        `$ErrorActionPreference = 'Stop'; . '${scriptFile}'; ${commands}`,
      ],
      { windowsHide: true },
    )
      .toString()
      .trim();

  const mainState = () => ({
    head: git(main, "rev-parse", "HEAD"),
    branch: git(main, "symbolic-ref", "--short", "HEAD"),
    status: git(main, "status", "--porcelain"),
    commits: git(main, "rev-list", "--count", "HEAD"),
    file: readFileSync(join(main, "a.txt"), "utf8").trim(),
    sequencer: ["REVERT_HEAD", "CHERRY_PICK_HEAD", "MERGE_HEAD", "sequencer"].filter((f) =>
      existsSync(join(main, ".git", f)),
    ),
  });
  const clean = {
    head: target,
    branch: "main",
    status: "",
    commits: "3",
    file: "hedef",
    sequencer: [],
  };

  afterAll(() => {
    try {
      git(main, "worktree", "remove", "--force", rollbackDir);
    } catch {
      // zaten kaldırılmış
    }
    rmSync(base, { recursive: true, force: true });
  });

  it("önceki sürümü ayrı klasöre açar; ana checkout'ta revert, staged değişiklik ya da yeni commit oluşmaz", () => {
    const out = ps(
      `$t = New-RollbackTree '${main}' '${previous}'; Set-RollbackInfo '${main}' '${previous}' '${target}' 'Ekip kontrolü geçmedi: "deneme"' $true; "$($t.Dir)|$($t.Reused)"`,
    );
    expect(out.toLowerCase()).toBe(`${rollbackDir}|False`.toLowerCase());
    expect(mainState()).toEqual(clean);
    expect(git(rollbackDir, "rev-parse", "HEAD")).toBe(previous);
    expect(readFileSync(join(rollbackDir, "a.txt"), "utf8").trim()).toBe("önceki");
  }, 60_000);

  it("kaydı koordinatör okur ve nedeni bir kez bildirir", () => {
    const info = readRollback(rollbackDir);
    expect(info).toMatchObject({
      previous,
      target,
      web: true,
      reason: 'Ekip kontrolü geçmedi: "deneme"',
    });
    expect(info!.main.toLowerCase()).toBe(main.toLowerCase());
    expect(rollbackNotice(info!, "tr")).toContain(
      `${previous.slice(0, 7)} → ${target.slice(0, 7)}`,
    );
    expect(rollbackNotice(info!, "tr")).toContain("Ekip kontrolü geçmedi");
    expect(rollbackNotified(info!, rollbackDir)).toBe(false);
    markRollbackNotified(info!, rollbackDir);
    expect(rollbackNotified(info!, rollbackDir)).toBe(true);
    expect(rollbackNotified({ ...info!, time: "başka" }, rollbackDir)).toBe(false);
    // Ana checkout'ta kayıt yok: olağan çalışma.
    expect(readRollback(main)).toBeNull();
  });

  it("aynı commit için ağaç yeniden kullanılır; başka commit'te yeniden açılır", () => {
    expect(ps(`(New-RollbackTree '${main}' '${previous}').Reused`)).toBe("True");
    const middle = git(main, "rev-parse", "HEAD~1");
    expect(ps(`(New-RollbackTree '${main}' '${middle}').Reused`)).toBe("False");
    expect(git(rollbackDir, "rev-parse", "HEAD")).toBe(middle);
    expect(existsSync(join(rollbackDir, "rollback.json"))).toBe(false);
    expect(mainState()).toEqual(clean);
  }, 60_000);

  it("git stderr'e yazsa da betik düşmez (PowerShell 5.1: 2>&1 + Stop)", () => {
    const out = ps(
      `$r = Invoke-GitQuiet '${main}' @('worktree', 'add', '--detach', '${rollbackDir}', 'olmayan-commit'); "kod=$($r.Code)"`,
    );
    expect(out).toMatch(/^kod=[1-9]/);
    // Geçersiz commit: hata fırlatır, ana checkout yine temiz.
    expect(() => ps(`New-RollbackTree '${main}' 'olmayan-commit'`)).toThrow();
    expect(mainState()).toEqual(clean);
  }, 60_000);

  it("servisler verilen klasörden başlar, PID'ler ana checkout'un dosyasına yazılır", () => {
    const code = join(base, "kod");
    mkdirSync(code);
    mkdirSync(join(main, "scripts"));
    writeFileSync(
      join(code, "package.json"),
      JSON.stringify({ scripts: { "start:deneme": 'node -e "console.log(process.cwd())"' } }),
    );
    writeFileSync(join(main, "scripts", ".calisan.pids"), "eski=1\n");
    try {
      const out = ps(`(Start-ServicesFrom '${main}' '${code}' @('deneme') '${base}') -join ','`);
      expect(out).toMatch(/^deneme=\d+$/);
      const pids = readFileSync(join(main, "scripts", ".calisan.pids"), "utf8")
        .trim()
        .split(/\r?\n/);
      expect(pids).toEqual(["eski=1", out]);
      const log = join(base, "deneme-cikti.log");
      const until = Date.now() + 30_000;
      while (
        !(
          existsSync(log) && readFileSync(log, "utf8").toLowerCase().includes(code.toLowerCase())
        ) &&
        Date.now() < until
      )
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      expect(readFileSync(log, "utf8").toLowerCase()).toContain(code.toLowerCase());
    } finally {
      rmSync(join(main, "scripts"), { recursive: true, force: true });
    }
  }, 60_000);

  it("başarılı güncellemeden sonra klasör kaldırılır", () => {
    ps(`[void](New-RollbackTree '${main}' '${previous}')`);
    expect(ps(`Remove-RollbackTree '${main}'`)).toBe("True");
    expect(existsSync(rollbackDir)).toBe(false);
    expect(git(main, "worktree", "list").split(/\r?\n/)).toHaveLength(1);
    expect(ps(`$null -eq (Get-RollbackInfo '${main}')`)).toBe("True");
    expect(mainState()).toEqual(clean);
  }, 60_000);
});
