// calisma: geçici depolarla uçtan uca (ac → commit → teslim, çakışma, kontrol, temizlik).
import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  WorkError,
  open,
  fieldNormalize,
  fieldsOverlap,
  readFields,
  status,
  sweepRemnants,
  close,
  submit,
  type Environment,
  UNAPPROVED_CODE,
  unapprovedCommits,
  movedWorktree,
} from "./work";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { windowsHide: true, cwd, encoding: "utf8" }).trim();

let root: string;
let mainDir: string;
let checks: { komut: string; cwd: string }[];
let checkPasses: boolean;

function environment(role: string): Environment {
  return {
    kok: root,
    rol: role,
    komut: (command, cwd) => {
      checks.push({ komut: command, cwd });
      return { ok: checkPasses, cikti: checkPasses ? "tamam" : "1 test başarısız" };
    },
  };
}

function commit(cwd: string, file: string, content: string, message: string) {
  writeFileSync(join(cwd, file), content);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", message);
}

function error(f: () => unknown): WorkError {
  try {
    f();
  } catch (e) {
    if (e instanceof WorkError) return e;
    throw e;
  }
  throw new Error("hata bekleniyordu");
}

// Ağır iş sırası gerçek veri/nazik.json yerine geçici ayarı okur: gerçek slot 2 iken teslim beklemeden
// başlıyor, sıra testi düşüyordu (2026-12-02).
const upperThrottleSetting = process.env.THROTTLE_CONFIG;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "calisma-"));
  process.env.THROTTLE_CONFIG = join(root, "nazik.json");
  writeFileSync(process.env.THROTTLE_CONFIG, JSON.stringify({ slot: 1 }));
  mainDir = join(root, "projeler", "deneme");
  mkdirSync(mainDir, { recursive: true });
  git(mainDir, "init", "-q", "-b", "main");
  git(mainDir, "config", "user.name", "Test");
  git(mainDir, "config", "user.email", "test@example.com");
  git(mainDir, "config", "core.autocrlf", "false");
  writeFileSync(join(mainDir, ".calisma.json"), JSON.stringify({ kontroller: ["kontrol-et"] }));
  writeFileSync(join(mainDir, ".gitignore"), "node_modules/\n");
  commit(mainDir, "a.txt", "bir\niki\nüç\n", "Initial");
  git(mainDir, "add", ".");
  git(mainDir, "commit", "-q", "-m", "Add config");
  checks = [];
  checkPasses = true;
});

afterEach(() => {
  if (upperThrottleSetting === undefined) delete process.env.THROTTLE_CONFIG;
  else process.env.THROTTLE_CONFIG = upperThrottleSetting;
  rmSync(root, { recursive: true, force: true });
});

describe("calisma", () => {
  it.skipIf(process.platform !== "win32")(
    "ac: kullanıcı kurulumunda (system → core/vX) sistem deposunda çalışma açılmaz",
    () => {
      const repo = join(root, "core", "repo.git");
      git(root, "clone", "-q", "--bare", mainDir, repo);
      git(repo, "worktree", "add", "-q", "--detach", join(root, "core", "v0.1.0"), "main");
      symlinkSync(join(root, "core", "v0.1.0"), join(root, "system"), "junction");
      const e = error(() => open(environment("calisan1"), "system", "fix"));
      expect(e.message).toContain("is locked");
      expect(e.message).toContain("bug-report.mjs draft");
      // Projeler açık kalır.
      expect(open(environment("calisan1"), "deneme", "ozellik").dal).toBe("calisan1/ozellik");
    },
  );

  it("ac: rol/konu dalıyla worktree açar, tekrar çağrılınca aynısını kullanır", () => {
    const r = open(environment("yazilim"), "deneme", "ozellik");
    expect(r.yol).toBe(join(root, ".calisma", "yazilim", "deneme"));
    expect(r.dal).toBe("yazilim/ozellik");
    expect(git(r.yol, "rev-parse", "--abbrev-ref", "HEAD")).toBe("yazilim/ozellik");
    expect(readFileSync(join(r.yol, "a.txt"), "utf8")).toContain("iki");
    expect(open(environment("yazilim"), "deneme", "ozellik").yeni).toBe(false);
    // başka rolün ayrı worktree'si
    expect(open(environment("elektronik"), mainDir, "pcb").yol).toBe(
      join(root, ".calisma", "elektronik", "deneme"),
    );
    expect(error(() => open({ kok: root }, "deneme", "x")).message).toContain("WORKSPACE_ROLE");
  });

  it("ac: kayıtsız kalıntıyı kenara alır, aynı yolda açar ve paketlerini devralır", () => {
    const base = join(root, ".calisma", "yazilim", "deneme");
    mkdirSync(join(base, "node_modules", "paket"), { recursive: true });
    writeFileSync(join(base, ".git"), "gitdir: C:/yok/.git/worktrees/deneme\n");
    const logs: string[] = [];
    const o = { ...environment("yazilim"), log: (s: string) => logs.push(s) };
    const r = open(o, "deneme", "yeni-is");
    expect(r.yol).toBe(base);
    expect(logs.join(" ")).toContain("set aside");
    expect(existsSync(join(base, "node_modules", "paket"))).toBe(true);
    expect(readdirSync(join(root, ".calisma", "_silinecek"))).toHaveLength(1);
  });

  it("kalintilariSupur: kayıtsızları ve _silinecek'i siler, kayıtlı worktree'ye dokunmaz", async () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "is");
    const remnant = join(root, ".calisma", "yazilim2", "deneme-3");
    mkdirSync(join(remnant, "node_modules"), { recursive: true });
    const cop = join(root, ".calisma", "_silinecek", "x");
    mkdirSync(cop, { recursive: true });
    // Başka bir worktree'nin kaydını gösteren kalıntı (aynı ad yeniden kullanılmış) da kayıtsız sayılır.
    const fake = join(root, ".calisma", "yazilim3", "deneme");
    mkdirSync(fake, { recursive: true });
    writeFileSync(join(fake, ".git"), readFileSync(join(path, ".git"), "utf8"));

    const dry = await sweepRemnants(root, { kuru: true, minAgeMs: 0 });
    expect(dry.deleted.sort()).toEqual([cop, remnant, fake].sort());
    expect(existsSync(remnant)).toBe(true);
    // Yeni değişmiş kayıtsız klasör yaş sınırına takılır; _silinecek her zaman silinir.
    expect((await sweepRemnants(root, { kuru: true })).deleted).toEqual([cop]);

    const r = await sweepRemnants(root, { minAgeMs: 0 });
    expect(r.remaining).toEqual([]);
    expect(existsSync(remnant) || existsSync(cop) || existsSync(fake)).toBe(false);
    expect(existsSync(join(path, "a.txt"))).toBe(true);
  });

  it("ac: kalıntı kilitliyse (taşınamıyorsa) yeni yol seçer; teslim ve kapat onu bulur", (ctx) => {
    if (process.platform !== "win32") ctx.skip();
    const base = join(root, ".calisma", "yazilim", "deneme");
    // Kapatma yarıda kaldı: git kaydı yok, klasörde açık (kilitli) dosya var.
    mkdirSync(join(base, "node_modules", "kilitli"), { recursive: true });
    writeFileSync(join(base, "package-lock.json"), "{}");
    const fd = openSync(join(base, "package-lock.json"), "r");
    const logs: string[] = [];
    const o = { ...environment("yazilim"), log: (s: string) => logs.push(s) };
    let r;
    try {
      r = open(o, "deneme", "yeni-is");
    } finally {
      closeSync(fd);
    }
    expect(r.yol).toBe(`${base}-2`);
    expect(logs.join(" ")).toContain("leftover");
    expect(existsSync(join(base, "package-lock.json"))).toBe(true); // kalıntıya dokunulmaz
    // aynı işe tekrar: kayıtlı -2 yolu kullanılır
    expect(open(o, "deneme", "yeni-is")).toMatchObject({ yol: `${base}-2`, yeni: false });
    commit(r.yol, "b.txt", "yeni", "Add b");
    expect(submit(o, r.yol).merged).toBe(true);
    expect(status(o).map((w) => w.depo)).toContain("deneme-2");
    expect(close(o, "deneme")).toContain("closed");
    expect(existsSync(`${base}-2`)).toBe(false);
    // Gerçek git + dosya kilidi; tam takımda yük altında 15 sn'yi aşabiliyor
  }, 120_000);

  it("teslim: kontroller nazik ağır iş sırasında çalışan işi bekler, sonra öncelikle başlar", () => {
    const order = join(root, "nazik-sira");
    mkdirSync(order, { recursive: true });
    const lines: string[] = [];
    let checkAni = 0;
    let checkEnvironment: Record<string, string> = {};
    let checkPriority: number | null = null;
    const o: Environment = {
      kok: root,
      rol: "yazilim",
      heavyOrder: order,
      log: (s) => lines.push(s),
      komut: (_k, _cwd, ek = {}) => {
        checkAni = Date.now();
        checkEnvironment = ek;
        checkPriority = getPriority();
        // kontrol sürerken bizim giriş sıra klasöründe başlamış görünür
        const g = readdirSync(order).map((n) => JSON.parse(readFileSync(join(order, n), "utf8")));
        expect(g).toEqual([expect.objectContaining({ pid: process.pid, oncelik: 1 })]);
        expect(g[0].basladi).toBeTruthy();
        return { ok: true, cikti: "" };
      },
    };
    const { yol: path } = open(o, "deneme", "sira");
    commit(path, "b.txt", "yeni\n", "Add b");
    // çalışan ağır iş: ayrı süreç, sırada başlamış (basladi) giriş. Teslim sıraya girdikten 2 sn sonra
    // biter (en geç 60 sn): sabit 3 sn'de yük altında teslim kontrole gelmeden bitiyordu (2026-12-02).
    const taskScript = `const fs=require("fs");const d=process.argv[1];const t=setInterval(()=>{const v=fs.readdirSync(d).some((n)=>n.endsWith(".json")&&!n.endsWith("-"+process.pid+".json"));if(v){clearInterval(t);setTimeout(()=>process.exit(0),2000)}},50);setTimeout(()=>process.exit(0),60000);`;
    const is = spawn(process.execPath, ["-e", taskScript, order], {
      windowsHide: true,
      stdio: "ignore",
    });
    writeFileSync(
      join(order, `${Date.now() - 1000}-${is.pid}.json`),
      JSON.stringify({ v: 2, pid: is.pid, cmd: "npx vitest run", basladi: "x", sirayaGiris: "x" }),
    );
    // `calisma teslim` kontrolü içinde koşarken dış teslimin slotu devralınır ve sıraya girilmez
    const upperSlot = process.env.THROTTLE_SLOT;
    const upperClosed = process.env.THROTTLE_DISABLED;
    const prevGentleSetting = process.env.THROTTLE_CONFIG;
    delete process.env.THROTTLE_SLOT;
    delete process.env.THROTTLE_DISABLED;
    // makinenin gerçek nazik.json'u (laptopta slot: 2) testi etkilemesin: tek slot
    const setting = join(root, "nazik.json");
    writeFileSync(setting, JSON.stringify({ slot: 1 }));
    process.env.THROTTLE_CONFIG = setting;
    const startPriority = getPriority();
    const bas = Date.now();
    try {
      expect(submit(o, path).merged).toBe(true);
    } finally {
      if (upperSlot !== undefined) process.env.THROTTLE_SLOT = upperSlot;
      if (upperClosed !== undefined) process.env.THROTTLE_DISABLED = upperClosed;
      if (prevGentleSetting !== undefined) process.env.THROTTLE_CONFIG = prevGentleSetting;
      else delete process.env.THROTTLE_CONFIG;
    }
    expect(
      lines.some((s) => /Heavy-job queue: sırada \(2\. sırada\) — çalışan: npx vitest run/.test(s)),
    ).toBe(true);
    expect(checkAni - bas).toBeGreaterThanOrEqual(1500); // çalışan iş bitene kadar bekledi
    expect(checkEnvironment.THROTTLE_SLOT).toBe(String(process.pid));
    // sıra açıldı: kontroller BelowNormal'a düşmez (düşükte ajan yükü testleri aç bırakıyordu)
    expect(checkPriority).toBe(startPriority);
    expect(readdirSync(order).filter((n) => n.endsWith(".json"))).toEqual([]); // sıradan çıktı
  }, 60_000);

  it("teslim: main üzerine kurar, kontrol eder ve ana checkout'a ff birleştirir", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "ozellik");
    commit(path, "b.txt", "yeni\n", "Add b");
    // bu arada main ilerler (başka bir ajanın teslimi)
    commit(mainDir, "c.txt", "c\n", "Add c");
    const r = submit(environment("yazilim"), path);
    expect(r.merged).toBe(true);
    expect(r.commits).toHaveLength(1);
    expect(checks).toEqual([{ komut: "kontrol-et", cwd: path }]);
    expect(existsSync(join(mainDir, "b.txt"))).toBe(true);
    expect(git(mainDir, "log", "--format=%s")).toBe("Add b\nAdd c\nAdd config\nInitial");
    expect(git(mainDir, "status", "--porcelain")).toBe("");
    // tekrar teslim: yapılacak bir şey yok
    expect(submit(environment("yazilim"), path).merged).toBe(false);
  });

  it("çakışma: birleştirmez, ajana dosyaları söyler ve worktree'yi bozulmadan bırakır", () => {
    const y1 = open(environment("yazilim"), "deneme", "bir").yol;
    const y2 = open(environment("yazilim2"), "deneme", "iki").yol;
    commit(y1, "a.txt", "bir\nİKİ-yazilim\nüç\n", "Edit a (1)");
    commit(y2, "a.txt", "bir\nİKİ-yazilim2\nüç\n", "Edit a (2)");
    expect(submit(environment("yazilim"), y1).merged).toBe(true);
    const main = git(mainDir, "rev-parse", "HEAD");
    const e = error(() => submit(environment("yazilim2"), y2));
    expect(e.code).toBe(2);
    expect(e.message).toContain("a.txt");
    expect(git(mainDir, "rev-parse", "HEAD")).toBe(main);
    expect(git(y2, "rev-parse", "--abbrev-ref", "HEAD")).toBe("yazilim2/iki");
    expect(git(y2, "status", "--porcelain")).toBe("");
    // ajan kendi worktree'sinde çözer ve yeniden teslim eder
    expect(() => git(y2, "rebase", "main")).toThrow();
    writeFileSync(join(y2, "a.txt"), "bir\nİKİ-ikisi\nüç\n");
    git(y2, "add", "a.txt");
    execFileSync("git", ["-c", "core.editor=true", "rebase", "--continue"], {
      windowsHide: true,
      cwd: y2,
    });
    expect(submit(environment("yazilim2"), y2).merged).toBe(true);
    expect(readFileSync(join(mainDir, "a.txt"), "utf8")).toContain("İKİ-ikisi");
  });

  it("onaylı HEAD: sonradan eklenen commit varsa birleştirmez (çıkış 4), rebase onaylı commit'i yeni saymaz", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "onayli");
    commit(path, "b.txt", "b\n", "Add b");
    const approved = git(path, "rev-parse", "HEAD");
    // main ilerler, dal elle yeniden kurulur: onaylı içerik aynı, SHA değişir → yeni sayılmaz
    commit(mainDir, "c.txt", "c\n", "Add c");
    git(path, "rebase", "-q", "main");
    expect(unapprovedCommits(path, approved)).toEqual([]);
    // onaydan sonra eklenen commit
    commit(path, "d.txt", "d\n", "Add unapproved d");
    expect(unapprovedCommits(path, approved)).toEqual([
      expect.stringContaining("Add unapproved d"),
    ]);
    const e = error(() => submit(environment("yazilim"), path, { onayli: approved }));
    expect(e.code).toBe(UNAPPROVED_CODE);
    expect(e.message).toContain("Add unapproved d");
    expect(existsSync(join(mainDir, "b.txt"))).toBe(false);
    expect(checks).toEqual([]); // kontrole bile geçilmez
    // bilinmeyen onaylı commit: güvenli taraf
    expect(error(() => submit(environment("yazilim"), path, { onayli: "0".repeat(40) })).code).toBe(
      UNAPPROVED_CODE,
    );
    // yeni HEAD onaylanınca birleşir
    expect(
      submit(environment("yazilim"), path, { onayli: git(path, "rev-parse", "HEAD") }).merged,
    ).toBe(true);
    expect(git(mainDir, "log", "--format=%s", "-3")).toBe("Add unapproved d\nAdd b\nAdd c");
  });

  it("onaylı HEAD: kontroller sürerken eklenen commit de birleştirmeyi durdurur", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "yaris");
    commit(path, "b.txt", "b\n", "Add b");
    const approved = git(path, "rev-parse", "HEAD");
    const o = environment("yazilim");
    o.komut = () => {
      commit(path, "e.txt", "e\n", "Sneak e"); // kontrol sırasında uzman commit atar
      return { ok: true, cikti: "tamam" };
    };
    const e = error(() => submit(o, path, { onayli: approved }));
    expect(e.code).toBe(UNAPPROVED_CODE);
    expect(e.message).toContain("Sneak e");
    expect(existsSync(join(mainDir, "b.txt"))).toBe(false);
  });

  it("kayıt dosyası (kararlar.md) iki daldan sona eklenince çakışmadan birleşir; onaylı içerik yanlış 'onaysız' sayılmaz", () => {
    commit(mainDir, "kararlar.md", "# Kararlar\n- ilk\n", "Add decisions");
    const { yol: y1 } = open(environment("yazilim"), "deneme", "bir");
    const { yol: y2 } = open(environment("yazilim2"), "deneme", "iki");
    commit(y1, "kararlar.md", "# Kararlar\n- ilk\n- bir\n", "Decide one");
    commit(y2, "kararlar.md", "# Kararlar\n- ilk\n- iki\n", "Decide two");
    expect(submit(environment("yazilim"), y1).merged).toBe(true);
    const approved = git(y2, "rev-parse", "HEAD");
    expect(submit(environment("yazilim2"), y2, { onayli: approved }).merged).toBe(true);
    const son = readFileSync(join(mainDir, "kararlar.md"), "utf8");
    expect(son).toContain("- bir");
    expect(son).toContain("- iki");
  });

  it("main kontroller sürerken kilit dışından ilerlerse yeniden kurup bir kez daha dener", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "yaris-main");
    commit(path, "b.txt", "b\n", "Add b");
    const o = environment("yazilim");
    let first = true;
    o.komut = () => {
      if (first) commit(mainDir, "z.txt", "z\n", "Revert something"); // ör. canlı güncelleme geri alması
      first = false;
      return { ok: true, cikti: "tamam" };
    };
    expect(submit(o, path).merged).toBe(true);
    expect(git(mainDir, "log", "--format=%s", "-2")).toBe("Add b\nRevert something");
  });

  it("kontrol geçmezse birleştirmez", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "ozellik");
    commit(path, "b.txt", "x\n", "Add b");
    checkPasses = false;
    const e = error(() => submit(environment("yazilim"), path));
    expect(e.code).toBe(3);
    expect(e.message).toContain("1 test başarısız");
    expect(existsSync(join(mainDir, "b.txt"))).toBe(false);
  });

  it("kilit: kontrol başarısız olsa da bırakılır; ölü süreçli kilit devralınır, canlısı beklenir", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "ozellik");
    commit(path, "b.txt", "x", "Add b");
    const lock = join(mainDir, ".git", "calisma.lock");
    checkPasses = false;
    error(() => submit(environment("yazilim"), path));
    expect(existsSync(lock)).toBe(false);
    checkPasses = true;
    // yaşayan süreç (bu test) → sırada bekler, süre dolunca vazgeçer
    writeFileSync(lock, `${process.pid} ${new Date().toISOString()}`);
    const t0 = Date.now();
    expect(
      error(() => submit(environment("yazilim"), path, { lockWaitMs: 400 })).message,
    ).toContain("Another land is in progress");
    expect(Date.now() - t0).toBeGreaterThanOrEqual(350);
    // ölmüş süreç → hemen devral
    writeFileSync(lock, `999999 ${new Date().toISOString()}`);
    expect(submit(environment("yazilim"), path).merged).toBe(true);
    expect(existsSync(lock)).toBe(false);
  });

  it("commit'lenmemiş değişiklikte, kirli ana checkout'ta ve ana checkout'tan teslim etmez", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "ozellik");
    writeFileSync(join(path, "b.txt"), "yarım\n");
    expect(error(() => submit(environment("yazilim"), path)).message).toContain(
      "uncommitted changes",
    );
    git(path, "add", "b.txt");
    git(path, "commit", "-q", "-m", "Add b");
    writeFileSync(join(mainDir, "a.txt"), "elle değişti\n");
    expect(error(() => submit(environment("yazilim"), path)).message).toContain(
      "main checkout is not clean",
    );
    git(mainDir, "checkout", "--", "a.txt");
    expect(error(() => submit(environment("yazilim"), mainDir)).message).toContain(
      "Landing is not done from the main checkout",
    );
    expect(submit(environment("yazilim"), path).merged).toBe(true);
  });

  it("durum ve kapat: birleştirilmemiş işi korur, teslimden sonra temizler", () => {
    const { yol: path } = open(environment("yazilim"), "deneme", "ozellik");
    commit(path, "b.txt", "x\n", "Add b");
    expect(status(environment("yazilim"))).toMatchObject([
      { rol: "yazilim", depo: "deneme", dal: "yazilim/ozellik", ileride: 1, behind: 0, degisik: 0 },
    ]);
    expect(error(() => close(environment("yazilim"), "deneme")).message).toContain("unmerged");
    submit(environment("yazilim"), path);
    expect(close(environment("yazilim"), "deneme")).toContain("closed");
    expect(existsSync(path)).toBe(false);
    expect(git(mainDir, "branch", "--list", "yazilim/ozellik")).toBe("");
    expect(status(environment("yazilim"))).toEqual([]);
  });

  it("node deposunda bağımlılıkları worktree'ye kurar", () => {
    writeFileSync(join(mainDir, "package.json"), JSON.stringify({ scripts: { test: "x" } }));
    git(mainDir, "add", "package.json");
    git(mainDir, "commit", "-q", "-m", "Add package");
    const { yol: path } = open(environment("yazilim"), "deneme", "ozellik");
    expect(checks.map((k) => k.komut)).toEqual([
      "npm install --prefer-offline --no-audit --no-fund",
    ]);
    expect(checks[0]!.cwd).toBe(path);
  });

  it("yeniden kullanılan worktree'de package-lock değişince yeniden kurar", () => {
    const NPM = "npm install --prefer-offline --no-audit --no-fund";
    const o: Environment = {
      kok: root,
      rol: "yazilim",
      komut: (command, cwd) => {
        checks.push({ komut: command, cwd });
        if (command === NPM) mkdirSync(join(cwd, "node_modules"), { recursive: true });
        return { ok: true, cikti: "tamam" };
      },
    };
    writeFileSync(join(mainDir, "package.json"), JSON.stringify({ name: "x" }));
    writeFileSync(join(mainDir, "package-lock.json"), '{"v":1}');
    git(mainDir, "add", ".");
    git(mainDir, "commit", "-q", "-m", "Add package");
    const { yol: path } = open(o, "deneme", "bir");
    expect(checks.filter((k) => k.komut === NPM)).toHaveLength(1);
    // Aynı kilitle yeni iş: kurulum yok; önceki (birleşmiş) dal silinir.
    commit(path, "b.txt", "b", "Add b");
    expect(submit(o, path).merged).toBe(true);
    checks = [];
    open(o, "deneme", "iki");
    expect(checks).toEqual([]);
    expect(git(mainDir, "branch", "--list", "yazilim/bir")).toBe("");
    // main'de kilit değişti: sıradaki işte yeniden kurulur.
    commit(mainDir, "package-lock.json", '{"v":2}', "Bump lock");
    open(o, "deneme", "uc");
    expect(checks.map((k) => k.komut)).toEqual([NPM]);
  });

  it("alt paketlere de kurar (ac'ta ve dala yeni paket eklenince teslimde); workspaces'ta kurmaz", () => {
    const paket = (directory: string, content: object) => {
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "package.json"), JSON.stringify(content));
    };
    const NPM = "npm install --prefer-offline --no-audit --no-fund";
    // npm install gerçekten node_modules oluşturuyormuş gibi; kontroller geçer.
    const o: Environment = {
      kok: root,
      rol: "yazilim",
      komut: (command, cwd) => {
        checks.push({ komut: command, cwd });
        if (command === NPM) mkdirSync(join(cwd, "node_modules"));
        return { ok: true, cikti: "tamam" };
      },
    };
    paket(mainDir, { scripts: { typecheck: "npm --prefix video run typecheck" } });
    paket(join(mainDir, "video"), { devDependencies: { typescript: "^5" } });
    paket(join(mainDir, "eski"), { name: "bagimliliksiz" });
    git(mainDir, "add", ".");
    git(mainDir, "commit", "-q", "-m", "Add packages");

    const { yol: path } = open(o, "deneme", "ozellik");
    expect(checks).toEqual([
      { komut: NPM, cwd: path },
      { komut: NPM, cwd: join(path, "video") },
    ]);

    checks = [];
    paket(join(path, "tiktok"), { dependencies: { zod: "^4" } });
    git(path, "add", ".");
    git(path, "commit", "-q", "-m", "Add tiktok");
    expect(submit(o, path).merged).toBe(true);
    expect(checks.map((k) => k.cwd)).toEqual([join(path, "tiktok"), path]);
    expect(checks.map((k) => k.komut)).toEqual([NPM, "kontrol-et"]);

    // npm workspaces: kök kurulumu yeterli, alt paketlere ayrıca kurulmaz.
    checks = [];
    paket(mainDir, { workspaces: ["video"] });
    git(mainDir, "add", ".");
    git(mainDir, "commit", "-q", "-m", "Use workspaces");
    const ws = open({ ...o, rol: "yazilim2" }, "deneme", "ws");
    expect(checks).toEqual([{ komut: NPM, cwd: ws.yol }]);
  });
});

describe("alan kilidi (genel çalışanlar)", () => {
  it("alan yolları normalleşir; iç içe ya da tüm depo örtüşür", () => {
    expect(fieldNormalize("apps\\Web\\src\\")).toBe("apps/web/src");
    expect(fieldNormalize("./")).toBe("");
    expect(fieldsOverlap("apps/web", "apps/web/src")).toBe(true);
    expect(fieldsOverlap("apps/web", "apps/webview")).toBe(false);
    expect(fieldsOverlap("", "packages")).toBe(true);
  });

  it("örtüşen alan başka çalışana açılmaz; örtüşmeyen açılır; teslimde alan düşer", () => {
    const { yol: path } = open(environment("calisan1"), "deneme", "web", { alan: ["apps/web"] });
    const e = error(() =>
      open(environment("calisan2"), "deneme", "web2", { alan: ["apps\\web\\src"] }),
    );
    expect(e.code).toBe(5);
    expect(e.message).toContain("calisan1");
    // reddedilen istekte worktree açılmaz
    expect(existsSync(join(root, ".calisma", "calisan2", "deneme"))).toBe(false);
    expect(open(environment("calisan2"), "deneme", "paket", { alan: ["packages"] }).dal).toBe(
      "calisan2/paket",
    );
    expect(
      readFields(root)
        .map((k) => k.rol)
        .sort(),
    ).toEqual(["calisan1", "calisan2"]);
    // aynı çalışan kendi alanını genişletebilir
    expect(() => open(environment("calisan1"), "deneme", "web", { alan: ["apps"] })).not.toThrow();

    commit(path, "b.txt", "yeni\n", "Add b");
    expect(submit(environment("calisan1"), path).merged).toBe(true);
    expect(readFields(root).map((k) => k.rol)).toEqual(["calisan2"]);
    expect(() =>
      open(environment("calisan3"), "deneme", "web3", { alan: ["apps/web"] }),
    ).not.toThrow();
  });

  it("dalı silinmiş kayıt ölüdür; alansız ac aynı çalışanın eski kaydını bırakır", () => {
    open(environment("calisan1"), "deneme", "eski", { alan: ["docs"] });
    git(mainDir, "worktree", "remove", "--force", join(root, ".calisma", "calisan1", "deneme"));
    git(mainDir, "branch", "-D", "calisan1/eski");
    expect(() => open(environment("calisan2"), "deneme", "docs", { alan: ["docs"] })).not.toThrow();
    open(environment("calisan2"), "deneme", "baska");
    expect(readFields(root)).toEqual([]);
  });

  it("eski uzman worktree yolu taşınmış çalışan klasörüne çevrilir", () => {
    const fresh = join(root, ".calisma", "calisan4", "deneme");
    mkdirSync(fresh, { recursive: true });
    expect(movedWorktree(join(root, ".calisma", "mekanik", "deneme"))).toBe(fresh);
    const none = join(root, ".calisma", "arge", "deneme");
    expect(movedWorktree(none)).toBe(none);
    expect(movedWorktree(mainDir)).toBe(mainDir);
  });
});
