// Teslim kilidi, sırası ve test yuvası uçtan uca: gerçek `calisma teslim` süreçleri aynı anda.
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PULSE_OLD_MS, open, lockDeadline, lockOwned, submit, type Environment } from "./work";

const ROOT_REPO = resolve(import.meta.dirname, "..", "..", "..");
const TSX = join(ROOT_REPO, "node_modules", "tsx", "dist", "cli.mjs");
const CLI = join(ROOT_REPO, "apps", "coordinator", "src", "cli", "work.ts");
const SLOT = join(ROOT_REPO, "scripts", "test-slot.mjs");

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { windowsHide: true, cwd, encoding: "utf8" }).trim();

let root: string;
let mainDir: string;

function commit(cwd: string, file: string, content: string, message: string) {
  writeFileSync(join(cwd, file), content);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", message);
}

/** Kontrol: 1,5 sn süren ve aynı anda iki kez çalışırsa hata veren komut (eşzamanlılık bekçisi). */
const watcher = (d: string) =>
  `node -e "const f=require('fs'),d='${d.split("\\").join("/")}';try{f.mkdirSync(d)}catch{console.error('ESZAMANLI');process.exit(1)}setTimeout(()=>{f.rmdirSync(d)},1500)"`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "teslim-kilidi-"));
  mainDir = join(root, "projeler", "deneme");
  mkdirSync(mainDir, { recursive: true });
  git(mainDir, "init", "-q", "-b", "main");
  git(mainDir, "config", "user.name", "Test");
  git(mainDir, "config", "user.email", "test@example.com");
  git(mainDir, "config", "core.autocrlf", "false");
  // Bekçi dizini ortak bir yerde (her worktree kendi cwd'sinde çalışır): kökte.
  writeFileSync(
    join(mainDir, ".calisma.json"),
    JSON.stringify({ kontroller: [watcher(join(root, "bekci"))] }),
  );
  writeFileSync(join(mainDir, ".gitignore"), "node_modules/\n");
  commit(mainDir, "a.txt", "bir\n", "Initial");
  git(mainDir, "add", ".");
  git(mainDir, "commit", "-q", "-m", "Add config");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const environment = (role: string): Environment => ({ kok: root, rol: role, log: () => {} });

/** Bu test takımı `calisma teslim` içinde (LAND_CHECK=1) çalışabilir; alt süreçler miras almasın. */
function cleanEnvironment(): NodeJS.ProcessEnv {
  const remaining = { ...process.env };
  delete remaining.LAND_CHECK;
  delete remaining.TEST_SLOT;
  delete remaining.THROTTLE_SLOT;
  // Makinenin gerçek ağır iş sırasına girilmez (orada render beklerken test düşer): kökte ayrı sıra.
  remaining.THROTTLE_QUEUE = join(root, "nazik-sira");
  return remaining;
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  return new Promise<{ kod: number; cikti: string; bitis: number }>((r) => {
    const p = spawn(command, args, {
      cwd,
      windowsHide: true,
      env: { ...cleanEnvironment(), WORKSPACE_ROOT: root, ...env },
    });
    let output = "";
    p.stdout.on("data", (b) => (output += b));
    p.stderr.on("data", (b) => (output += b));
    p.on("close", (code) => r({ kod: code ?? 1, cikti: output, bitis: Date.now() }));
  });
}

/** Süreci başlatır; çıktısı bitmeden okunabilir (koşul beklemek için). */
function start(args: string[], env: NodeJS.ProcessEnv = {}) {
  let output = "";
  const p = spawn(process.execPath, args, {
    cwd: mainDir,
    windowsHide: true,
    env: { ...cleanEnvironment(), WORKSPACE_ROOT: root, ...env },
  });
  p.stdout.on("data", (b) => (output += b));
  p.stderr.on("data", (b) => (output += b));
  const done = new Promise<{ kod: number; cikti: string }>((r) =>
    p.on("close", (code) => r({ kod: code ?? 1, cikti: output })),
  );
  return { bitti: done, cikti: () => output };
}

/** Koşul doğru olana dek bekler (yükte süre değil durum beklenir). */
async function waitCondition(condition: () => boolean, limitMs = 30_000) {
  const son = Date.now() + limitMs;
  while (!condition()) {
    if (Date.now() > son) throw new Error("koşul zamanında gerçekleşmedi");
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe("teslim kilidi ve sırası (uçtan uca)", () => {
  it("iki eşzamanlı teslim: ikincisi hata almaz, sıraya girer; kontroller üst üste binmez; ikisi de birleşir", async () => {
    const y1 = open(environment("calisan1"), "deneme", "bir").yol;
    const y2 = open(environment("calisan2"), "deneme", "iki").yol;
    commit(y1, "b.txt", "b\n", "Add b");
    commit(y2, "c.txt", "c\n", "Add c");
    const t0 = Date.now();
    const [r1, r2] = await Promise.all([
      run(process.execPath, [TSX, CLI, "teslim"], y1, { WORKSPACE_ROLE: "calisan1" }),
      run(process.execPath, [TSX, CLI, "teslim"], y2, { WORKSPACE_ROLE: "calisan2" }),
    ]);
    expect(r1.kod, r1.cikti).toBe(0);
    expect(r2.kod, r2.cikti).toBe(0);
    // bekçi, iki kontrol üst üste binerse 1 ile çıkar: ikisinin de 0 olması sırayla çalıştıklarını gösterir
    expect(`${r1.cikti}${r2.cikti}`).toContain("waiting in the queue");
    // kontroller sırayla: toplam en az iki kontrol süresi
    expect(Math.max(r1.bitis, r2.bitis) - t0).toBeGreaterThanOrEqual(3000);
    const log = git(mainDir, "log", "--format=%s");
    expect(log).toContain("Add b");
    expect(log).toContain("Add c");
    expect(existsSync(join(mainDir, ".git", "calisma.lock"))).toBe(false);
    expect(existsSync(join(mainDir, ".git", "calisma-sira"))).toBe(true);
  }, 120_000);

  it("ölü sahipli kilit hemen bırakılır (nabızlı ya da nabızsız)", () => {
    const path = open(environment("calisan1"), "deneme", "bir").yol;
    commit(path, "b.txt", "b\n", "Add b");
    const lock = join(mainDir, ".git", "calisma.lock");
    writeFileSync(lock, `999999 ${new Date().toISOString()} nabiz`);
    // Süre ölçütü yükten bağımsız: kilit beklenseydi teslim en az kilitBekleMs sürerdi (yükte teslimin
    // kendisi 5–6 sn sürebiliyor; 2026-12-02 günlük koşusu 5756 ms).
    const lockWaitMs = 45_000;
    const t0 = Date.now();
    expect(
      submit({ ...environment("calisan1"), komut: () => ({ ok: true, cikti: "" }) }, path, {
        lockWaitMs: lockWaitMs,
      }).merged,
    ).toBe(true);
    expect(Date.now() - t0).toBeLessThan(lockWaitMs);
    expect(existsSync(lock)).toBe(false);
  });

  it("canlı sahibin kilidi devralınmaz; nabzı kesilmiş canlı numara (yeniden kullanılmış) devralınır", () => {
    const path = open(environment("calisan1"), "deneme", "bir").yol;
    commit(path, "b.txt", "b\n", "Add b");
    const lock = join(mainDir, ".git", "calisma.lock");
    const o = { ...environment("calisan1"), komut: () => ({ ok: true, cikti: "" }) };
    // eski biçim (nabızsız) canlı sahip: ne kadar eski olursa olsun beklenir
    writeFileSync(lock, `${process.pid} 2026-01-01T00:00:00.000Z`);
    const old = new Date(Date.now() - 60 * 60_000);
    utimesSync(lock, old, old);
    expect(lockOwned(lock)).toBe(true);
    expect(() => submit(o, path, { lockWaitMs: 300 })).toThrow(/Another land is in progress/);
    // nabızlı ve taze: beklenir
    writeFileSync(lock, `${process.pid} ${new Date().toISOString()} nabiz`);
    expect(lockOwned(lock)).toBe(true);
    // nabızlı ama nabız kesilmiş: süreç numarası başkasına geçmiş sayılır
    const stale = new Date(Date.now() - PULSE_OLD_MS - 1000);
    utimesSync(lock, stale, stale);
    expect(lockOwned(lock)).toBe(false);
    expect(submit(o, path, { lockWaitMs: 300 }).merged).toBe(true);
  });
});

describe("teslim sırası bekleme süresi", () => {
  const base = { waitMs: 45, hardEnd: 1_000 };
  it("sıra ilerleyince (önde daha az land) bekleme yeniden başlar", () => {
    expect(lockDeadline({ ...base, now: 40, deadline: 45, front: 2, bestFront: 3 })).toBe(85);
  });
  it("sıra ilerlemezse bitiş anı değişmez; geri gitmesi (yeni kilit sahibi önde) ilerleme sayılmaz", () => {
    expect(lockDeadline({ ...base, now: 40, deadline: 45, front: 3, bestFront: 3 })).toBe(45);
    expect(lockDeadline({ ...base, now: 40, deadline: 45, front: 4, bestFront: 3 })).toBe(45);
  });
  it("ilerleme ne kadar sürerse sürsün toplam üst sınır aşılmaz", () => {
    expect(lockDeadline({ ...base, now: 990, deadline: 1_000, front: 1, bestFront: 2 })).toBe(
      1_000,
    );
  });
});

describe("test yuvası", () => {
  it("iki eşzamanlı `npm test` sırayla çalışır, ikincisi bekler", async () => {
    // Süreye değil duruma bağlı: yuvayı alan komut, öteki "bekleniyor" diyene dek bırakmaz. Eskiden
    // 1,5 sn tutuyordu; yükte ikinci süreç ilki bitince açılınca bekleme hiç olmuyordu (2026-12-06 günlük koşusu).
    const slash = (p: string) => p.split("\\").join("/");
    const free = join(root, "serbest");
    const env = {
      TEST_SLOT_COMMAND: `node -e "const f=require('fs'),d='${slash(join(root, "bekci"))}',r='${slash(free)}';try{f.mkdirSync(d)}catch{console.error('ESZAMANLI');process.exit(1)}const t=setInterval(()=>{if(f.existsSync(r)){clearInterval(t);f.rmdirSync(d)}},100)"`,
    };
    const a = start([SLOT], env);
    const b = start([SLOT], env);
    await waitCondition(() => `${a.cikti()}${b.cikti()}`.includes("test yuvası bekleniyor"));
    writeFileSync(free, "");
    const [ra, rb] = await Promise.all([a.bitti, b.bitti]);
    expect(ra.kod, ra.cikti).toBe(0);
    expect(rb.kod, rb.cikti).toBe(0);
    expect(existsSync(join(mainDir, ".git", "test-yuvasi.lock"))).toBe(false);
  }, 60_000);

  it("teslim kontrolü (LAND_CHECK=1) önce bekleyen çalışan testinin önüne geçer", async () => {
    const gitDir = join(mainDir, ".git");
    const slot = join(gitDir, "test-yuvasi.lock");
    const hasMark = () => readdirSync(gitDir).some((a) => a.startsWith("test-yuvasi.oncelik-"));
    // Yuva canlı bir sahipte (bu süreç): ikisi de bekler.
    writeFileSync(slot, `${process.pid} ${new Date().toISOString()} nabiz`);
    const order = join(root, "sira.txt").split("\\").join("/");
    const write = (name: string) =>
      `node -e "require('fs').appendFileSync('${order}','${name}\\n')"`;
    // Zamanlamadan bağımsız: önce çalışan beklemeye girer, sonra teslimin işareti görünür, sonra yuva boşalır.
    const worker = start([SLOT], { TEST_SLOT_COMMAND: write("calisan") });
    await waitCondition(() => worker.cikti().includes("bekleniyor"));
    const deliverer = start([SLOT], { TEST_SLOT_COMMAND: write("teslim"), LAND_CHECK: "1" });
    await waitCondition(hasMark);
    unlinkSync(slot);
    const [a, b] = await Promise.all([worker.bitti, deliverer.bitti]);
    expect(a.kod, a.cikti).toBe(0);
    expect(b.kod, b.cikti).toBe(0);
    expect(readFileSync(order, "utf8").trim().split(/\r?\n/)).toEqual(["teslim", "calisan"]);
    expect(existsSync(slot)).toBe(false);
    expect(hasMark()).toBe(false);
  }, 60_000);

  it("canlı teslim işareti varken çalışan testi boş yuvayı almaz; işaret kalkınca çalışır", async () => {
    const gitDir = join(mainDir, ".git");
    // Bekleyen bir teslim taklidi: canlı süreç (bu süreç) adına taze işaret; yuva boş.
    const mark = join(gitDir, `test-yuvasi.oncelik-${process.pid}`);
    writeFileSync(mark, "");
    const refresh = setInterval(() => {
      const t = new Date();
      utimesSync(mark, t, t);
    }, 1000);
    const order = join(root, "sira.txt");
    const worker = start([SLOT], {
      TEST_SLOT_COMMAND: `node -e "require('fs').writeFileSync('${order.split("\\").join("/")}','calisti')"`,
    });
    try {
      await waitCondition(() => worker.cikti().includes("bekleniyor"));
      // Bekleme döngüsü saniyede bir dener: birkaç tur boyunca yuvayı almamalı.
      await new Promise((r) => setTimeout(r, 3000));
      expect(existsSync(order)).toBe(false);
      expect(existsSync(join(gitDir, "test-yuvasi.lock"))).toBe(false);
    } finally {
      clearInterval(refresh);
      unlinkSync(mark);
    }
    const a = await worker.bitti;
    expect(a.kod, a.cikti).toBe(0);
    expect(readFileSync(order, "utf8")).toBe("calisti");
  }, 60_000);
});
