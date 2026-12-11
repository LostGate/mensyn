import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeLeaks } from "./test-leaks";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import {
  DEFAULTS,
  bindGate,
  wait,
  run,
  alive,
  createHelper,
  decide,
  stop,
  status,
  tasks,
  jobType,
  jobPool,
  poolSlots,
  readDeadline,
  capacity,
  olcekle,
  parsePmon,
  isHot,
  slowedWhenHot,
  slotCount,
  spawnCommand,
} from "./throttle.mjs";
import { dequeue, enqueue, waitForSlot } from "./queue.mjs";
// @ts-expect-error — düz JS modülü
import { openFocus, readFocus } from "./focus.mjs";

const PMON = `# gpu         pid   type     sm    mem    enc    dec    jpg    ofa    command
# Idx           #    C/G      %      %      %      %      %      %    name
    0       2700   C+G      -      -      -      -      -      -    PhoneExperience
    0       7624   C+G     12      0      -      -      -      -    wallpaper64.exe
    0      12740   C+G     45      3      -      -      -      -    RobloxPlayerBet
    0      15000     C     35      9      -      -      -      -    blender.exe
`;

/**
 * Testlerin nazik ayarı: CPU sıcaklığı koruması kapalı. Açıkken (varsayılan 90 °C) gerçek yardımcı
 * makinenin sensörünü okuyor, teslimde tam takım CPU'yu ısıtınca sahte işleri donduruyordu (2026-12-02:
 * 13 test yük altında düştü). Sıcaklık davranışı sahte sensörle ayrıca sınanır (isiCfg).
 */
const TEST_CONFIG = { sicaklikEsik: 0 };

// Render sırası testlerde geçici klasörde (canlı sıraya ve süren render'lara dokunmaz). Her test kendi
// sırasıyla başlar: zaman aşımına düşen bir testin girişi (sahibi canlı vitest işçisi) sonraki testleri
// sırada bekletip zincirleme düşürüyordu (2026-12-02).
const newQueue = () => (process.env.THROTTLE_QUEUE = mkdtempSync(join(tmpdir(), "nazik-sira-")));
newQueue();
beforeEach(newQueue);
delete process.env.THROTTLE_SLOT;
// Ayar da geçici (vitest.ortam.mts de verir; dosya tek başına koşunca da gerçek ayar okunmasın).
process.env.THROTTLE_CONFIG = join(mkdtempSync(join(tmpdir(), "nazik-ayar-")), "nazik.json");
writeFileSync(process.env.THROTTLE_CONFIG, JSON.stringify(TEST_CONFIG));
// Odak dosyası da geçici: gerçek veri\nazik-odak.json'a yazınca canlı işler de duraklıyordu ve canlı
// nazik süreçleri dosyayı okurken test yük altında düşüyordu (2026-12-02).
process.env.THROTTLE_FOCUS = join(mkdtempSync(join(tmpdir(), "nazik-odak-")), "nazik-odak.json");

const cfg = { ...DEFAULTS, ...TEST_CONFIG, aralikSn: 0.05, sakinSn: 0.1 };
/** Eski dondurma kipi (mesgulKapasite 0). */
const freezeCfg = { ...cfg, mesgulKapasite: 0 };

// calistir kendi sürecini BelowNormal'a indirir; test işçisi yük altında aç kalmasın (zaman aşımı).
afterEach(() => {
  try {
    setPriority(0, constants.priority.PRIORITY_NORMAL);
  } catch {
    // yetki yoksa olduğu gibi
  }
});
const none = { fullscreen: null, d3dFullscreen: false, games: [], idleMs: 0 };

describe("nazik karar", () => {
  it("pmon satırlarını okur; ölçülemeyen değer 0", () => {
    expect(parsePmon(PMON)).toEqual([
      { pid: 2700, sm: 0, name: "PhoneExperience" },
      { pid: 7624, sm: 12, name: "wallpaper64.exe" },
      { pid: 12740, sm: 45, name: "RobloxPlayerBet" },
      { pid: 15000, sm: 35, name: "blender.exe" },
    ]);
  });

  it("boşken null; kendi ağacımız ve hariç listesi GPU hesabına girmez", () => {
    const gpu = parsePmon(PMON).filter((g: { pid: number }) => g.pid !== 12740);
    expect(decide(none, gpu, new Set([15000]), cfg)).toBeNull();
    expect(decide(none, gpu, new Set(), cfg)).toBe("GPU meşgul: %35 (blender.exe)");
  });

  it("oyun: ad listesi, oyun klasöründe pencereli süreç; launcher/servis değil", () => {
    expect(
      decide(
        { ...none, games: [{ pid: 1, name: "RiotClientServices", win: false }] },
        [],
        new Set(),
        cfg,
      ),
    ).toBeNull();
    expect(
      decide(
        { ...none, games: [{ pid: 1, name: "RiotClientCrashHandler", win: true }] },
        [],
        new Set(),
        cfg,
      ),
    ).toBeNull();
    expect(
      decide({ ...none, games: [{ pid: 2, name: "eldenring", win: true }] }, [], new Set(), cfg),
    ).toBe("oyun açık: eldenring");
    expect(
      decide({ ...none, games: [{ pid: 3, name: "wallpaper64", win: true }] }, [], new Set(), cfg),
    ).toBeNull();
    // arka planda (alt-tab) ama GPU'da görünen bilinen oyun
    expect(decide(none, [{ pid: 9, sm: 0, name: "RobloxPlayerBeta" }], new Set(), cfg)).toBe(
      "oyun açık: RobloxPlayerBeta",
    );
  });

  it("tam ekran: Workspace (electron) ve masaüstü sayılmaz", () => {
    expect(
      decide({ ...none, fullscreen: { pid: 5, name: "electron" } }, [], new Set(), cfg),
    ).toBeNull();
    expect(decide({ ...none, fullscreen: { pid: 5, name: "vlc" } }, [], new Set(), cfg)).toBe(
      "tam ekran: vlc",
    );
    expect(
      decide({ ...none, fullscreen: { pid: 5, name: "RobloxPlayerBeta" } }, [], new Set(), cfg),
    ).toBe("oyun açık: RobloxPlayerBeta");
    expect(decide({ ...none, d3dFullscreen: true }, null, new Set(), cfg)).toBe(
      "tam ekran (Direct3D)",
    );
  });
});

/** Sırayla verilen probe sonuçlarını dönen sahte yardımcı; çağrıları kaydeder. */
function fakeHelper(busySeq: boolean[]) {
  const calls: string[] = [];
  let i = 0;
  return {
    calls,
    probe: async () => {
      const busy = busySeq[Math.min(i++, busySeq.length - 1)];
      calls.push(busy ? "probe:busy" : "probe:free");
      return busy ? { ...none, fullscreen: { pid: 99999, name: "oyun" } } : none;
    },
    tree: async (pid: number) => [pid],
    suspend: async (p: number[]) => void calls.push(`suspend:${p.length}`),
    resume: async (p: number[]) => void calls.push(`resume:${p.length}`),
    limit: async (pct: number, p: number[]) => void calls.push(`limit:${pct}:${p.length}`),
    unlimit: async (p: number[]) => void calls.push(`unlimit:${p.length}`),
    close: () => {},
  };
}

const childScript = "setTimeout(() => process.exit(7), 1500)";

describe("nazik kapasite ayarı", () => {
  it("mesgulKapasite: varsayılan 50; 0 dondurma; sınırlar 1..99", () => {
    expect(capacity(DEFAULTS)).toBe(50);
    expect(capacity({ mesgulKapasite: 0 })).toBe(0);
    expect(capacity({ mesgulKapasite: 150 })).toBe(99);
    expect(capacity({ mesgulKapasite: "x" })).toBe(0);
  });

  it("THROTTLE_CAPACITY alt araç sayılarını ölçekler (en az 1); yoksa dokunmaz", () => {
    expect(olcekle(14, { THROTTLE_CAPACITY: "50" })).toBe(7);
    expect(olcekle(1, { THROTTLE_CAPACITY: "50" })).toBe(1);
    expect(olcekle(14, {})).toBe(14);
    expect(olcekle(14, { THROTTLE_CAPACITY: "100" })).toBe(14);
  });
});

describe("nazik slot sayısı (aynı anda çalışan iş)", () => {
  /** Sahte sıra: giriş dosyalarını elle yazar (sırası ms önekiyle). */
  function queue(names: string[]) {
    const dir = mkdtempSync(join(tmpdir(), "nazik-slot-"));
    const file = names.map((name, i) => {
      const f = join(dir, `${1000 + i}-${process.pid}${i}.json`);
      writeFileSync(
        f,
        JSON.stringify({ pid: process.pid, cmd: `render ${name}`, sirayaGiris: "" }),
      );
      return f;
    });
    return { dir, dosya: file };
  }

  it("slot: varsayılan 1 (tek render); geçersiz değer varsayılana döner", () => {
    expect(slotCount(DEFAULTS)).toBe(1);
    expect(slotCount({ slot: 3 })).toBe(3);
    expect(slotCount({ slot: 0 })).toBe(1);
    expect(slotCount({ slot: "x" })).toBe(1);
    expect(slotCount({})).toBe(1);
  });

  it("2 slotta iki uzun iş aynı anda başlar, üçüncü bekler; biri bitince başlar", async () => {
    const { dir, dosya: file } = queue(["A", "B", "C"]);
    const alive = new Set(file);
    // sahte yaşam: dosyası silinmemiş giriş yaşıyor (ölü sayılan girişi canliSira siler)
    const isAlive = async (g: { dosya: string }) => alive.has(g.dosya);
    const message: string[] = [];
    const o = { isAlive, say: (m: string) => message.push(m), intervalMs: 20, dir, slot: 2 };
    const started: string[] = [];
    const wait = (name: string, f: string) => waitForSlot(f, o).then(() => started.push(name));
    const a = wait("A", file[0]);
    const b = wait("B", file[1]);
    const c = wait("C", file[2]);
    await Promise.all([a, b]);
    await new Promise((r) => setTimeout(r, 150));
    expect(started).toEqual(["A", "B"]);
    expect(message[0]).toBe(
      "sırada (3. sırada) — çalışan: render A (PID " +
        process.pid +
        "), render B (PID " +
        process.pid +
        ")",
    );
    alive.delete(file[0]); // A bitti
    await c;
    expect(started).toEqual(["A", "B", "C"]);
    expect(message).toContain("sıra geldi, başlıyor");
  });

  it("1 slotta eski davranış: ikinci bekler", async () => {
    const { dir, dosya: file } = queue(["A", "B"]);
    const o = { isAlive: async () => true, say: () => {}, intervalMs: 20, dir, slot: 1 };
    await waitForSlot(file[0], o);
    const result = await Promise.race([
      waitForSlot(file[1], o).then(() => "basladi"),
      new Promise((r) => setTimeout(() => r("bekliyor"), 150)),
    ]);
    expect(result).toBe("bekliyor");
  });

  it("varsayılan tek slotta nazik isler biri çalışan, gerisi sırada gösterir", async () => {
    const { dir } = queue(["A", "B"]);
    const helper = { isler: async () => [], probe: async () => none, close: () => {} };
    const r = await tasks({ helper: helper as never, dir, cfg: DEFAULTS });
    expect(r.slot).toBe(1);
    expect(r.queue.map((j) => [j.cmd, j.durum])).toEqual([
      ["render A", "calisiyor"],
      ["render B", "sirada"],
    ]);
  });

  it("nazik isler ve durum (slot 2 ayarıyla) iki çalışan işi gösterir", async () => {
    const { dir } = queue(["A", "B", "C"]);
    const helper = { isler: async () => [], probe: async () => none, close: () => {} };
    const cfg2 = { ...DEFAULTS, slot: 2 };
    const r = await tasks({ helper: helper as never, dir, cfg: cfg2 });
    expect(r.slot).toBe(2);
    expect(r.queue.map((j) => [j.cmd, j.durum])).toEqual([
      ["render A", "calisiyor"],
      ["render B", "calisiyor"],
      ["render C", "sirada"],
    ]);
    const d = await status({ helper: helper as never, dir, cfg: cfg2, gpu: async () => null });
    expect(d.slot).toBe(2);
    expect(d.runningJobs.map((j) => j.cmd)).toEqual(["render A", "render B"]);
    expect(d.pending).toBe(1);
  });
});

// calistir süreci BelowNormal'a indirir; tam paket yükünde 15 sn yetmeyebilir.
describe("nazik calistir (sahte meşguliyet, kapasite kipi)", { timeout: 60_000 }, () => {
  it("meşgulken beklemeden sınırlı başlar, THROTTLE_CAPACITY geçer; boşalınca tam kapasite, yeniden meşgulse yeniden sınır", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-"));
    const out = join(dir, "env.txt");
    const script = `require("fs").writeFileSync(process.argv[1], process.env.THROTTLE_CAPACITY ?? "yok"); setTimeout(() => process.exit(3), 1500)`;
    // başta meşgul → hemen başla + sınırla; sonra boş → tam; sonra meşgul → yeniden sınır
    const helper = fakeHelper([true, true, false, false, false, false, true]);
    const logs: string[] = [];
    const code = await run(process.execPath, ["-e", script, out], {
      cfg,
      helper,
      gpu: async () => null,
      log: (m: string) => logs.push(m),
    });
    expect(code).toBe(3);
    expect(readFileSync(out, "utf8")).toBe("50");
    expect(logs[0]).toBe("sınırlandı — %50 kapasite — tam ekran: oyun");
    expect(logs).not.toContain("meşguliyet bitti, başlıyor");
    expect(helper.calls).not.toContain("suspend:1");
    const l1 = helper.calls.indexOf("limit:50:1");
    const u = helper.calls.indexOf("unlimit:1");
    expect(l1).toBeGreaterThan(-1);
    expect(u).toBeGreaterThan(l1);
    expect(helper.calls.lastIndexOf("limit:50:1")).toBeGreaterThan(u);
    expect(logs).toContain("tam kapasite");
  });

  it("boşken başlayan işe THROTTLE_CAPACITY geçmez", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-"));
    const out = join(dir, "env.txt");
    const code = await run(
      process.execPath,
      [
        "-e",
        `require("fs").writeFileSync(process.argv[1], process.env.THROTTLE_CAPACITY ?? "yok")`,
        out,
      ],
      { cfg, helper: fakeHelper([false]), gpu: async () => null, log: () => {} },
    );
    expect(code).toBe(0);
    expect(readFileSync(out, "utf8")).toBe("yok");
  });
});

describe("nazik calistir (sahte meşguliyet, dondurma kipi)", { timeout: 60_000 }, () => {
  it("meşgulken başlamaz, çalışırken duraklatır, sakinleşince sürdürür; çıkış kodunu döner", async () => {
    // başta 2 kez meşgul → başla; sonra meşgul → duraklat; sonra boş → sürdür
    const helper = fakeHelper([true, true, false, false, true, true, false]);
    const logs: string[] = [];
    const code = await run(process.execPath, ["-e", childScript], {
      cfg: freezeCfg,
      helper,
      gpu: async () => null,
      log: (m: string) => logs.push(m),
    });
    expect(code).toBe(7);
    expect(logs[0]).toMatch(/^bekliyor — tam ekran: oyun/);
    expect(logs).toContain("meşguliyet bitti, başlıyor");
    expect(logs.some((l) => l.startsWith("duraklatıldı — tam ekran: oyun"))).toBe(true);
    expect(logs).toContain("sürdürüldü");
    const s = helper.calls.indexOf("suspend:1");
    expect(s).toBeGreaterThan(-1);
    expect(helper.calls.indexOf("resume:1")).toBeGreaterThan(s);
  });

  it("alt süreç BelowNormal önceliği devralır; boşluk/özel karakterli argümanlar bozulmaz", async () => {
    setPriority(0, constants.priority.PRIORITY_NORMAL); // düşüşü nazik yapsın
    const dir = mkdtempSync(join(tmpdir(), "nazik-"));
    const out = join(dir, "o.json");
    const script = `require("fs").writeFileSync(process.argv[1], JSON.stringify({ p: require("os").getPriority(), a: process.argv[2] }))`;
    const code = await run(process.execPath, ["-e", script, out, 'a b&c "q"'], {
      cfg,
      helper: fakeHelper([false]),
      gpu: async () => null,
      log: () => {},
    });
    expect(code).toBe(0);
    expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({ p: 10, a: 'a b&c "q"' });
  });

  it("--bos-dk: kullanıcı boşta olana kadar bekler", { timeout: 60_000 }, async () => {
    let idle = 0;
    const helper = {
      ...fakeHelper([false]),
      probe: async () => ({ ...none, idleMs: (idle += 30_000) }),
    };
    const logs: string[] = [];
    const code = await run(process.execPath, ["-e", "process.exit(0)"], {
      cfg,
      helper,
      gpu: async () => null,
      idleMinutes: 1,
      log: (m: string) => logs.push(m),
    });
    expect(code).toBe(0);
    expect(idle).toBeGreaterThanOrEqual(60_000);
    expect(logs[0]).toMatch(/1 dk hareketsizlik bekleniyor/);
  });
});

describe("nazik bekle", { timeout: 60_000 }, () => {
  it("kapasite kipinde meşguliyeti beklemez", async () => {
    const helper = fakeHelper([true]);
    const logs: string[] = [];
    await wait({ cfg, helper, gpu: async () => null, log: (m: string) => logs.push(m) });
    expect(logs).toEqual([]);
  });

  it("dondurma kipinde meşguliyet bitene kadar döner, sonra çıkar", async () => {
    const helper = fakeHelper([true, true, true, false]);
    const logs: string[] = [];
    await wait({
      cfg: freezeCfg,
      helper,
      gpu: async () => null,
      log: (m: string) => logs.push(m),
    });
    expect(helper.calls.filter((c) => c === "probe:busy")).toHaveLength(3);
    expect(logs).toEqual(["bekliyor — tam ekran: oyun", "meşguliyet bitti, başlıyor"]);
  });
});

describe.runIf(process.platform === "win32")("throttle.ps1 (gerçek Windows)", () => {
  it("komut sözcükleri İngilizce; eski Türkçe sözcükler takma ad olarak aynı cevabı verir", () => {
    const pid = process.pid;
    const lines = [
      `starttime ${pid}`,
      `basla ${pid}`,
      `ancestry ${pid}`,
      `ata ${pid}`,
      "jobs",
      "isler",
      "yok-boyle",
    ];
    const r = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        fileURLToPath(new URL("./throttle.ps1", import.meta.url)),
      ],
      { input: lines.join("\n") + "\n", encoding: "utf8", windowsHide: true, timeout: 60_000 },
    );
    const out = r.stdout
      .trim()
      .split(/\r?\n/)
      .map((l) => JSON.parse(l));
    expect(out).toHaveLength(lines.length);
    expect(out[0].baslangic[String(pid)]).toBeGreaterThan(0);
    expect(out[1]).toEqual(out[0]);
    expect(out[2].zincir?.[0]?.pid ?? out[2].zincir?.pid).toBe(pid);
    expect(out[3]).toEqual(out[2]);
    expect(Array.isArray(out[4].isler)).toBe(true);
    expect(Array.isArray(out[5].isler)).toBe(true);
    expect(out[6].error).toMatch(/yok-boyle/);
  });

  it("probe boşta süresini döner; suspend gerçekten dondurur, resume sürdürür", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-"));
    const file = join(dir, "tik.txt");
    // her 50 ms dosyaya bir bayt ekleyen çocuk süreç (yalnız bizim başlattığımız)
    const child = spawn(
      process.execPath,
      [
        "-e",
        `const fs=require("fs");setInterval(()=>fs.appendFileSync(${JSON.stringify(file)},"x"),50)`,
      ],
      { windowsHide: true, stdio: "ignore" },
    );
    const helper = createHelper();
    const size = () => (existsSync(file) ? statSync(file).size : 0);
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Tam paket yükünde süreç açılışı ve zamanlayıcılar gecikir: sabit bekleme yerine koşul yoklanır
    // (üst sınır cömert). Dondurmanın kanıtı değişmez: durulduktan sonra 600 ms boyunca büyüme yok.
    const until = async (cond: () => boolean, ms: number) => {
      const end = Date.now() + ms;
      let ok = cond();
      while (!ok && Date.now() < end) {
        await wait(50);
        ok = cond();
      }
      return ok;
    };
    try {
      const p = await helper.probe();
      expect(typeof p.idleMs).toBe("number");
      expect(Array.isArray(p.games) || typeof p.games === "object").toBe(true);
      expect(await helper.tree(child.pid!)).toContain(child.pid);

      expect(await until(() => size() > 0, 15_000)).toBe(true);
      await helper.suspend([child.pid!]);
      // askıdaki son yazma tamamlansın: art arda iki ölçüm eşit olunca durulmuş sayılır
      let last = -1;
      expect(
        await until(() => {
          const s = size();
          const settled = s === last;
          last = s;
          return settled;
        }, 3000),
      ).toBe(true);
      const frozen = size();
      await wait(600);
      expect(size()).toBe(frozen);

      await helper.resume([child.pid!]);
      expect(await until(() => size() > frozen, 15_000)).toBe(true);
    } finally {
      helper.close();
      child.kill();
    }
    expect(readFileSync(file, "utf8")).toMatch(/^x+$/);
  }, 90_000);

  it("kapasite kipi uçtan uca: sahte meşgulde ağaç (sonradan doğan alt süreç dahil) yarı çekirdek + Idle, boşalınca tam + BelowNormal", async () => {
    const real = createHelper();
    type Info = { procs: { pid: number; affinity: number; priority: string }[]; cores: number };
    const shots: { event: string; info: Info }[] = [];
    // Zamana değil olaya bağlı (yük altında da kararlı): torun ancak ilk sınırdan sonra doğar (ilk
    // sınırda olamaz), torun da sınırlanınca meşguliyet biter, tam kapasiteye dönünce işaret dosyası
    // yazılır ve ağaç kapanır.
    const dir = mkdtempSync(join(tmpdir(), "nazik-"));
    const done = join(dir, "bitti");
    const begin = join(dir, "basla");
    const grandchildPidFile = join(dir, "torun.pid");
    const grandchildPid = () =>
      existsSync(grandchildPidFile) ? Number(readFileSync(grandchildPidFile, "utf8")) || 0 : 0;
    const limited = new Set<number>();
    let busy = true;
    // torun sınırlandıysa meşguliyet biter; torun PID dosyasını sınırdan sonra yazabilir (Idle + sert
    // sınırda yavaş açılır), o yüzden her yoklamada da bakılır (yalnız limit'te bakınca test 60 sn bekliyordu)
    const grandchildLimited = () => {
      if (grandchildPid() && limited.has(grandchildPid())) busy = false;
    };
    // probe gerçek; yalnız meşguliyet sahte (tam ekran oyun)
    const helper = {
      ...real,
      probe: async () => (
        grandchildLimited(),
        {
          ...(await real.probe()),
          games: [],
          fullscreen: busy ? { pid: 99999, name: "oyun" } : null,
          d3dFullscreen: false,
        }
      ),
      limit: async (pct: number, pids: number[]) => {
        const r = await real.limit(pct, pids);
        shots.push({ event: "limit", info: await real.info(pids) });
        pids.forEach((p) => limited.add(p));
        writeFileSync(begin, ""); // ilk sınırdan sonra çocuk torunu doğurur
        grandchildLimited();
        return r;
      },
      unlimit: async (pids: number[]) => {
        const r = await real.unlimit(pids);
        shots.push({ event: "unlimit", info: await real.info(pids) });
        writeFileSync(done, "");
        return r;
      },
      close: () => {},
    };
    // çocuk ilk sınırdan sonra (basla dosyası) torun doğurur; torun PID'ini yazar; ikisi de işaret
    // dosyasını bekler (en çok 60 sn)
    // betikler dosyada: kabuk tırnaklaması iç içe kodu bozmasın
    const wait = (exit: number) =>
      `const fs=require("fs");const t=Date.now();setInterval(()=>{if(fs.existsSync(${JSON.stringify(done)})||Date.now()-t>60000)process.exit(${exit})},100);`;
    const grandchild = join(dir, "torun.js");
    const child = join(dir, "cocuk.js");
    writeFileSync(
      grandchild,
      `require("fs").writeFileSync(${JSON.stringify(grandchildPidFile)},String(process.pid));${wait(0)}`,
    );
    writeFileSync(
      child,
      `const iz=setInterval(()=>{if(require("fs").existsSync(${JSON.stringify(begin)})){clearInterval(iz);require("child_process").spawn(process.execPath,[${JSON.stringify(grandchild)}],{windowsHide: true,stdio:"ignore"})}},50);${wait(4)}`,
    );
    try {
      const code = await run(process.execPath, [child], {
        cfg: { ...cfg, aralikSn: 0.3, sakinSn: 0.5 },
        helper,
        gpu: async () => null,
        log: () => {},
      });
      expect(code).toBe(4);
    } finally {
      writeFileSync(done, "");
      real.close();
    }
    const cores = Math.min(shots[0]!.info.cores, 63);
    const half = Math.max(1, Math.floor(cores / 2));
    const full = 2 ** cores - 1;
    const upper = full - (2 ** (cores - half) - 1);
    const limits = shots.filter((s) => s.event === "limit");
    const un = shots.find((s) => s.event === "unlimit");
    expect(limits.length).toBeGreaterThan(0);
    for (const s of limits)
      for (const p of s.info.procs) {
        expect(p.affinity).toBe(upper);
        expect(p.priority).toBe("Idle");
      }
    // torun (ilk sınırdan sonra doğdu) da sınırlandı: ilk sınırda yok, sonrakilerde var
    const limitedPids = new Set(limits.flatMap((s) => s.info.procs.map((p) => p.pid)));
    expect(grandchildPid()).toBeGreaterThan(0);
    expect(limits[0]!.info.procs.map((p) => p.pid)).not.toContain(grandchildPid());
    expect(limitedPids.has(grandchildPid())).toBe(true);
    expect(limitedPids.size).toBeGreaterThan(limits[0]!.info.procs.length);
    expect(un).toBeDefined();
    expect(un!.info.procs.length).toBeGreaterThan(1);
    for (const p of un!.info.procs) {
      expect(p.affinity).toBe(full);
      expect(p.priority).toBe("BelowNormal");
    }
  }, 90_000);

  // 2026-12-04: Windows 11 penceresiz arka plan süreçlerini EcoQoS'la E-çekirdeklere sıkıştırıyordu; ekip
  // yoğunken nazik altındaki tsc/npm "Ready" iş parçacığıyla dakikalarca CPU alamadı (askı sanıldı).
  it("güç kısıtlaması: bağlanan süreç ve sonradan doğan torunu yüksek QoS (EcoQoS değil), kapasite kipinde de", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-"));
    const grandchildFile = join(dir, "torun.pid");
    const begin = join(dir, "basla");
    // çocuk, bağlandıktan sonra (basla dosyası) bir torun açar; QoS devralınmaz, zamanlayıcı yakalamalı
    const child = spawn(
      process.execPath,
      [
        "-e",
        `const fs=require("fs"),cp=require("child_process");const t=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(begin)}))return;clearInterval(t);const g=cp.spawn(process.execPath,["-e","setTimeout(()=>{},60000)"],{stdio:"ignore",windowsHide:true});fs.writeFileSync(${JSON.stringify(grandchildFile)},String(g.pid))},50);setTimeout(()=>{},60000)`,
      ],
      { windowsHide: true, stdio: "ignore" },
    );
    const helper = createHelper();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const qos = async (pid: number) => (await helper.qos([pid]))[String(pid)];
    const until = async (cond: () => Promise<boolean>, ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await cond()) return true;
        await wait(100);
      }
      return cond();
    };
    let grandchild = 0;
    try {
      const pid = child.pid!;
      expect((await helper.bagla([pid])).failed).toEqual([]);
      expect(await qos(pid)).toBe("yuksek");
      writeFileSync(begin, "");
      expect(
        await until(
          async () => existsSync(grandchildFile) && readFileSync(grandchildFile, "utf8") !== "",
          15_000,
        ),
      ).toBe(true);
      grandchild = Number(readFileSync(grandchildFile, "utf8"));
      // zamanlayıcı 500 ms'de bir tarar: torun da kısa sürede yüksek QoS'a geçer
      expect(await until(async () => (await qos(grandchild)) === "yuksek", 10_000)).toBe(true);

      // kapasite kipi oyunu affinity + Idle + sert sınırla korur; eco'da sınırlı iş aç kalıyordu
      await helper.limit(50, [pid, grandchild]);
      expect(await qos(pid)).toBe("yuksek");
      expect(await qos(grandchild)).toBe("yuksek");
      await helper.unlimit([pid, grandchild]);
      expect(await qos(pid)).toBe("yuksek");
    } finally {
      helper.close(); // iş nesnesi kapanır: çocuk ve torun da kapanır
      child.kill();
    }
  }, 90_000);
});

// Sahipsiz render kalmasın: nazik ölünce, başlatan kapanınca ya da `nazik durdur` ile ağaç kapanır.
// Yalnız bu testin başlattığı süreçler kullanılır.
describe.runIf(process.platform === "win32")("nazik iş ağacının kapanması (gerçek Windows)", () => {
  const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond: () => boolean, ms: number) => {
    const end = Date.now() + ms;
    while (!cond() && Date.now() < end) await wait(100);
    return cond();
  };

  // Düşen ya da yarıda kesilen testin süreçleri kalmasın: yalnız bu koşunun klasörlerini taşıyanlar.
  const dirsToKill: string[] = [];
  afterAll(() => closeLeaks(dirsToKill));

  /** nazik içinden torun süreç başlatır; torun PID'ini dosyaya yazar ve en çok 60 sn yaşar. */
  function prepare() {
    const dir = mkdtempSync(join(tmpdir(), "nazik-kapat-"));
    dirsToKill.push(dir);
    const setting = join(dir, "nazik.json");
    writeFileSync(setting, JSON.stringify({ ...TEST_CONFIG, aralikSn: 0.3, sakinSn: 0.5 }));
    const pidFile = join(dir, "torun.pid");
    const grandchild = join(dir, "torun.js");
    writeFileSync(
      grandchild,
      `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 60000);`,
    );
    const env = { ...process.env, THROTTLE_CONFIG: setting };
    const grandchildPid = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0);
    return { dir, grandchild, env, grandchildPid };
  }

  it("nazik süreci ölünce iş ağacı (alt süreç açmış node ve torunu dahil) kapanır (KILL_ON_JOB_CLOSE)", async () => {
    // Kök, torunu açan bir node (npm, vitest gibi). Alt süreç açmış node libuv'un özel iş nesnesindedir;
    // Windows onu dolu iş nesnesine almıyor (hata 5), nazik de hatayı yok sayıyordu: nazik ölünce kök ve
    // torun açık kalıyordu (2026-12-02: makinede 71 askıda süreç).
    const h = prepare();
    const rootPidFile = join(h.dir, "kok.pid");
    const root = join(h.dir, "kok.js");
    writeFileSync(
      root,
      `require("fs").writeFileSync(${JSON.stringify(rootPidFile)}, String(process.pid)); require("child_process").spawn(process.execPath, [${JSON.stringify(h.grandchild)}], { stdio: "ignore", windowsHide: true }); setTimeout(() => {}, 60000);`,
    );
    const rootPid = () => (existsSync(rootPidFile) ? Number(readFileSync(rootPidFile, "utf8")) : 0);
    const queue = join(h.dir, "sira");
    /** nazik'in sıra girişine yazdığı, iş nesnesine bağlanmış PID'ler */
    const connected = (): number[] => {
      if (!existsSync(queue)) return [];
      return readdirSync(queue)
        .filter((n) => /^\d+-\d+\.json$/.test(n))
        .flatMap((n) => {
          try {
            return JSON.parse(readFileSync(join(queue, n), "utf8")).bagli ?? [];
          } catch {
            return [];
          }
        });
    };
    const n = spawn(process.execPath, [CLI, "calistir", "--", process.execPath, root], {
      windowsHide: true,
      env: { ...h.env, THROTTLE_QUEUE: queue },
      stdio: "ignore",
    });
    const pids = () => [rootPid(), h.grandchildPid()];
    try {
      expect(await until(() => pids().every((p) => p > 0), 30_000)).toBe(true);
      // Süreye değil koşula bağlı: yükte ilk ağaç taraması saniyeler sürer, bağlanmadan öldürülen
      // nazik'in işi doğal olarak yaşar (2026-12-03 günlük koşusu, 1,5 sn'lik sabit bekleme).
      expect(await until(() => pids().every((p) => connected().includes(p)), 60_000)).toBe(true);
      expect(pids().every(alive)).toBe(true);
      process.kill(n.pid!); // yalnız nazik
      expect(await until(() => !pids().some(alive), 15_000)).toBe(true);
    } finally {
      for (const p of pids()) if (p && alive(p)) process.kill(p);
    }
  }, 120_000);

  it("ölmüş üst sürecin PID'i ağaç kökü olunca onun eski çocukları ağaca girmez (PID yeniden kullanımı)", async () => {
    // 2026-10-20: nazik işi, terminal sunucusunun ölmüş üst sürecinin PID'ini devraldı; sunucu ve altı
    // Claude Code oturumu nazik'in iş nesnesine bağlanıp hep birlikte kapandı.
    const h = prepare();
    const middle = join(h.dir, "ara.js");
    writeFileSync(
      middle,
      `const c = require("child_process").spawn(process.execPath, [${JSON.stringify(h.grandchild)}], { detached: true, stdio: "ignore", windowsHide: true }); c.unref(); setTimeout(() => process.exit(0), 300);`,
    );
    const a = spawn(process.execPath, [middle], { windowsHide: true, stdio: "ignore" });
    const helper = createHelper();
    try {
      await new Promise((r) => a.on("exit", r));
      expect(await until(() => h.grandchildPid() > 0, 30_000)).toBe(true);
      expect(alive(h.grandchildPid())).toBe(true);
      // torunun ParentProcessId'si hâlâ ölü ara sürecin PID'i; ağaç onu sahiplenmemeli.
      expect(await helper.tree(a.pid!)).not.toContain(h.grandchildPid());
      expect(await helper.tree(process.pid)).toContain(process.pid);
    } finally {
      helper.close();
      if (h.grandchildPid() && alive(h.grandchildPid())) process.kill(h.grandchildPid());
    }
  }, 60_000);

  it("başlatan süreç kapanınca nazik işi ağacıyla kapatır", async () => {
    const h = prepare();
    // başlatan: nazik'i açıp bekleyen ara süreç
    const parent = join(h.dir, "ust.js");
    writeFileSync(
      parent,
      `require("child_process").spawn(process.execPath, [${JSON.stringify(CLI)}, "calistir", "--", process.execPath, ${JSON.stringify(h.grandchild)}], { windowsHide: true, stdio: "ignore" }); setTimeout(() => {}, 60000);`,
    );
    const u = spawn(process.execPath, [parent], { windowsHide: true, env: h.env, stdio: "ignore" });
    try {
      expect(await until(() => h.grandchildPid() > 0, 30_000)).toBe(true);
      await wait(1500);
      process.kill(u.pid!);
      expect(await until(() => !alive(h.grandchildPid()), 20_000)).toBe(true);
    } finally {
      if (h.grandchildPid() && alive(h.grandchildPid())) process.kill(h.grandchildPid());
    }
  }, 60_000);

  it("başlatan Claude Code oturumu kapanınca kabuk yaşasa da nazik işi ağacıyla kapanır (sahipsiz iş)", async () => {
    const h = prepare();
    // Klasör adında "nazik" geçmesin: üst kabuk sarmalayıcı sayılıp oturum zaten izlenmesin.
    const dir = mkdtempSync(join(tmpdir(), "oturum-"));
    const cc = join(dir, "node_modules", "@anthropic-ai", "claude-code");
    mkdirSync(cc, { recursive: true });
    const shell = join(dir, "kabuk.js");
    // kabuk: nazik'i başlatır, oturum ölse de 60 sn yaşar (Bash aracının arka plan kabuğu gibi)
    writeFileSync(
      shell,
      `require("child_process").spawn(process.execPath, [${JSON.stringify(CLI)}, "calistir", "--", process.execPath, ${JSON.stringify(h.grandchild)}], { windowsHide: true, stdio: "ignore" }); setTimeout(() => {}, 60000);`,
    );
    const shellPid = join(dir, "kabuk.pid");
    // sahte Claude Code oturumu: kabuğu ayrık başlatır (oturum ölünce kabuk kapanmasın)
    writeFileSync(
      join(cc, "cli.js"),
      `const k = require("child_process").spawn(process.execPath, [${JSON.stringify(shell)}], { windowsHide: true, stdio: "ignore", detached: true }); require("fs").writeFileSync(${JSON.stringify(shellPid)}, String(k.pid)); setTimeout(() => {}, 60000);`,
    );
    const session = spawn(process.execPath, [join(cc, "cli.js")], {
      windowsHide: true,
      env: h.env,
      stdio: "ignore",
    });
    const kPid = () => (existsSync(shellPid) ? Number(readFileSync(shellPid, "utf8")) : 0);
    try {
      expect(await until(() => h.grandchildPid() > 0, 30_000)).toBe(true);
      await wait(1500); // nazik başlatanları belirlesin (en az bir tur)
      process.kill(session.pid!); // yalnız oturum
      expect(await until(() => !alive(h.grandchildPid()), 20_000)).toBe(true);
      expect(alive(kPid())).toBe(true); // kabuk yaşıyor: iş oturum yüzünden kapandı
    } finally {
      if (h.grandchildPid() && alive(h.grandchildPid())) process.kill(h.grandchildPid());
      if (kPid() && alive(kPid())) process.kill(kPid());
      if (alive(session.pid!)) process.kill(session.pid!);
    }
  }, 60_000);

  it("durdur: çağıranın kendi atası olan nazik'i saymaz (dış `nazik calistir -- npm test` ağacı kapanmaz)", async () => {
    const NZ = 'node "C:\\x\\packages\\nazik\\cli.mjs" calistir -- npm test';
    const chain: Record<number, { pid: number; cmd: string }[]> = {
      // çağıran (test işçisi) ve yabancı süreç aynı dış nazik'in altında
      10: [
        { pid: 10, cmd: "node worker" },
        { pid: 5, cmd: "node vitest" },
        { pid: 1, cmd: NZ },
      ],
      20: [
        { pid: 20, cmd: "node -e x" },
        { pid: 10, cmd: "node worker" },
        { pid: 1, cmd: NZ },
      ],
      // testin kendi başlattığı nazik işinin torunu
      30: [
        { pid: 30, cmd: "node torun" },
        { pid: 25, cmd: NZ },
        { pid: 10, cmd: "node worker" },
        { pid: 1, cmd: NZ },
      ],
    };
    const closed: number[] = [];
    const helper = {
      ata: async (p: number) => chain[p] ?? [],
      tree: async (p: number) => (p === 25 ? [25, 30] : [1, 5, 10, 20]),
    } as never;
    const kill = (p: number) => void closed.push(p);
    await expect(stop(20, { helper, kill, selfPid: 10 })).rejects.toThrow(/nazik işi değil/);
    expect(closed).toEqual([]);
    const r = await stop(30, { helper, kill, selfPid: 10 });
    expect(r.nazik).toBe(25);
    expect(closed).toEqual([30, 25]);
  });

  it("durdur: torun PID'inden sahibi nazik'i bulur, ağacı kapatır; nazik işi olmayana dokunmaz", async () => {
    const h = prepare();
    const n = spawn(process.execPath, [CLI, "calistir", "--", process.execPath, h.grandchild], {
      windowsHide: true,
      env: h.env,
      stdio: "ignore",
    });
    const foreign = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      windowsHide: true,
      stdio: "ignore",
    });
    try {
      expect(await until(() => h.grandchildPid() > 0, 30_000)).toBe(true);
      await expect(stop(foreign.pid!)).rejects.toThrow(/nazik işi değil/);
      expect(alive(foreign.pid!)).toBe(true);
      const r = await stop(h.grandchildPid());
      expect(r.nazik).toBe(n.pid);
      expect(r.closed).toContain(h.grandchildPid());
      expect(await until(() => !alive(h.grandchildPid()) && !alive(n.pid!), 15_000)).toBe(true);
    } finally {
      foreign.kill();
      if (h.grandchildPid() && alive(h.grandchildPid())) process.kill(h.grandchildPid());
    }
  }, 60_000);
});

// Tek slot: aynı anda tek ağır iş. Yalnız bu testin başlattığı süreçler; sıra klasörü geçici.
describe.runIf(process.platform === "win32")("nazik render sırası (gerçek Windows)", () => {
  const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond: () => boolean, ms: number) => {
    const end = Date.now() + ms;
    while (!cond() && Date.now() < end) await wait(100);
    return cond();
  };
  // Sıra durumu (isler) tek, paylaşılan PowerShell yardımcısıyla okunur. Eskiden her çağrı yeni
  // yardımcı açıyordu (Add-Type C# derlemesi, ~3 sn); odak testi bunu 100 ms'de bir beklemeden
  // yaptığı için 10 sn'de ~100 PowerShell üst üste biniyor, makine boğulup sonraki testler de zaman
  // aşımına düşüyordu (laptop, 2026-12-02: dosya 7,5 dk sürdü, 4 test düştü).
  let getHelper: ReturnType<typeof createHelper> | null = null;
  const readQueue = (dir: string) =>
    tasks({ dir, cfg: DEFAULTS, helper: (getHelper ??= createHelper()) });
  afterAll(() => getHelper?.close());
  // Bu dosyanın açtığı geçici klasörler: dosya bitince komut satırında bunlardan birini taşıyan her
  // süreç kapatılır. Dış nazik öldürülünce iç içe nazik ve işleri (ör. "is.js IC 200") sahipsiz kalıp
  // saatlerce açık kalıyordu (2026-12-02: 4 süreç, 15:48–17:02). Ağaç kapatma (taskkill /T) yetmez:
  // ebeveyni ölen süreç ağaçtan kopar. Yalnız bu koşunun klasörleri: başka koşulara dokunulmaz.
  const testDirectories: string[] = [];
  afterAll(() => closeLeaks(testDirectories));
  /** Koşulu sırayla (üst üste binmeden) yoklar. */
  const untilAsync = async (cond: () => Promise<boolean>, ms: number) => {
    const end = Date.now() + ms;
    for (;;) {
      if (await cond()) return true;
      if (Date.now() >= end) return false;
      await wait(100);
    }
  };

  function prepare(slot = 1, patch: Record<string, unknown> = {}) {
    const dir = mkdtempSync(join(tmpdir(), "nazik-sira-test-"));
    testDirectories.push(dir);
    const setting = join(dir, "nazik.json");
    writeFileSync(
      setting,
      JSON.stringify({ ...TEST_CONFIG, aralikSn: 0.3, sakinSn: 0.5, slot, ...patch }),
    );
    const outputLog = join(dir, "gunluk.txt");
    // iş: başlangıç/bitiş satırı yazar, sureMs bekler
    const job = join(dir, "is.js");
    writeFileSync(
      job,
      `const fs=require("fs");const [ad,ms]=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(outputLog)},ad+" basladi "+Date.now()+"\\n");setTimeout(()=>{fs.appendFileSync(${JSON.stringify(outputLog)},ad+" bitti "+Date.now()+"\\n");process.exit(0)},Number(ms));`,
    );
    const env = { ...process.env, THROTTLE_CONFIG: setting, THROTTLE_QUEUE: join(dir, "sira") };
    const lines = () => (existsSync(outputLog) ? readFileSync(outputLog, "utf8") : "");
    const time = (name: string, event: string) =>
      Number(new RegExp(`${name} ${event} (\\d+)`).exec(lines())?.[1] ?? 0);
    const start = (name: string, ms: number, script = job, flags: string[] = []) => {
      const p = spawn(
        process.execPath,
        [CLI, "calistir", ...flags, "--", process.execPath, script, name, String(ms)],
        { windowsHide: true, env, stdio: ["ignore", "ignore", "pipe"] },
      );
      let err = "";
      p.stderr!.on("data", (d) => (err += d));
      const output = new Promise<number>((r) => p.on("exit", (c) => r(c ?? 1)));
      return { p, err: () => err, output };
    };
    /** sahte iş: başlangıç/bitiş satırı arasında ms boyunca CPU yakar ya da 400 ms'de bir satır yazar */
    const script = (type: "cpu" | "cikti") => {
      const f = join(dir, `${type}.js`);
      const body =
        type === "cpu"
          ? "const t=Date.now();while(Date.now()-t<Number(ms)){}son()"
          : "const i=setInterval(()=>console.log('ilerleme '+Date.now()),400);setTimeout(()=>{clearInterval(i);son()},Number(ms))";
      writeFileSync(
        f,
        `const fs=require("fs");const [ad,ms]=process.argv.slice(2);const son=()=>{fs.appendFileSync(${JSON.stringify(outputLog)},ad+" bitti "+Date.now()+"\\n");process.exit(0)};fs.appendFileSync(${JSON.stringify(outputLog)},ad+" basladi "+Date.now()+"\\n");${body}`,
      );
      return f;
    };
    return { dir, env, is: job, time, start, lines, script };
  }

  it("iki eşzamanlı calistir sırayla çalışır; ikinci 'sırada (2. sırada)' der", async () => {
    const h = prepare();
    // A, B sıraya girene kadar sürsün (yük altında PowerShell yardımcısı birkaç saniyede açılabilir)
    const a = h.start("A", 10_000);
    expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
    const b = h.start("B", 500);
    expect(await until(() => /sırada \(2\. sırada\)/.test(b.err()), 20_000)).toBe(true);
    expect(await a.output).toBe(0);
    expect(await b.output).toBe(0);
    expect(h.time("B", "basladi")).toBeGreaterThanOrEqual(h.time("A", "bitti"));
    expect(b.err()).toMatch(/sıra geldi, başlıyor/);
  }, 90_000);

  it("slot=1'de sıraya giren iki iş, ayar yükselince süreç yeniden açılmadan ikisi birden başlar", async () => {
    const h = prepare(1);
    // sırayla aç: aynı anda açılan süreçlerin sıraya giriş sırası garanti değil (yük altında B önce girebiliyordu)
    const a = h.start("A", 45_000);
    let b: ReturnType<typeof h.start> | undefined;
    let c: ReturnType<typeof h.start> | undefined;
    try {
      expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
      b = h.start("B", 6_000);
      expect(await until(() => /sırada \(2\. sırada\)/.test(b!.err()), 20_000)).toBe(true);
      c = h.start("C", 6_000);
      expect(await until(() => /sırada \(3\. sırada\)/.test(c!.err()), 20_000)).toBe(true);
      expect(h.time("B", "basladi") + h.time("C", "basladi")).toBe(0);
      // Ali aynı anda birden çok ağır işe izin verir (veri\nazik.json); A sürüyor
      writeFileSync(
        join(h.dir, "nazik.json"),
        JSON.stringify({ ...TEST_CONFIG, aralikSn: 0.3, sakinSn: 0.5, slot: 3 }),
      );
      // Süre sınırı yok (yük altında zamanlama testi düşüyordu); kanıt, A bitmeden ikisinin de başlaması.
      expect(
        await until(() => h.time("B", "basladi") > 0 && h.time("C", "basladi") > 0, 20_000),
      ).toBe(true);
      expect(h.time("A", "bitti")).toBe(0); // A bitmeden: yer açıldığı için değil, sınır yükseldiği için
      expect(await b.output).toBe(0);
      expect(await c.output).toBe(0);
    } finally {
      a.p.kill();
      b?.p.kill();
      c?.p.kill();
    }
  }, 90_000);

  it("2 slotta iki calistir aynı anda çalışır, üçüncü 'sırada (3. sırada)' bekler", async () => {
    const h = prepare(2);
    const a = h.start("A", 12_000);
    const b = h.start("B", 12_000);
    try {
      expect(
        await until(() => h.time("A", "basladi") > 0 && h.time("B", "basladi") > 0, 30_000),
      ).toBe(true);
      const c = h.start("C", 300);
      expect(await until(() => /sırada \(3\. sırada\)/.test(c.err()), 20_000)).toBe(true);
      expect(h.time("C", "basladi")).toBe(0);
      // ikisi de diğeri bitmeden başladı
      expect(h.time("B", "basladi")).toBeLessThan(h.time("A", "bitti") || Infinity);
      expect(await a.output).toBe(0);
      expect(await c.output).toBe(0);
      expect(h.time("C", "basladi")).toBeGreaterThanOrEqual(
        Math.min(h.time("A", "bitti"), h.time("B", "bitti")),
      );
    } finally {
      a.p.kill();
      b.p.kill();
    }
  }, 90_000);

  it("GPU işi (--gpu) CPU işi çalışırken beklemeden başlar; ikinci GPU işi birinciyi bekler", async () => {
    const h = prepare();
    const a = h.start("A", 12_000);
    const lastMoment = "2026-11-05T12:00:00+03:00";
    let g1: ReturnType<typeof h.start> | undefined;
    let g2: ReturnType<typeof h.start> | undefined;
    try {
      expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
      g1 = h.start("G1", 6_000, h.is, ["--gpu", "--son-an", lastMoment]);
      expect(await until(() => h.time("G1", "basladi") > 0, 30_000)).toBe(true);
      // CPU işi bitmeden başladı (beklemedi)
      expect(h.time("A", "bitti")).toBe(0);
      expect(g1.err()).not.toMatch(/sırada/);
      const entry = readdirSync(join(h.dir, "sira"))
        .filter((n) => n.endsWith(".json"))
        .map((n) => JSON.parse(readFileSync(join(h.dir, "sira", n), "utf8")))
        .find((x) => x.pid === g1!.p.pid);
      expect(entry).toMatchObject({ havuz: "gpu", sonAn: new Date(lastMoment).toISOString() });
      g2 = h.start("G2", 300, h.is, ["--gpu"]);
      expect(await until(() => /sırada \(2\. sırada\)/.test(g2!.err()), 20_000)).toBe(true);
      expect(await g1.output).toBe(0);
      expect(await g2.output).toBe(0);
      expect(h.time("G2", "basladi")).toBeGreaterThanOrEqual(h.time("G1", "bitti"));
      expect(await a.output).toBe(0);
    } finally {
      a.p.kill();
      g1?.p.kill();
      g2?.p.kill();
    }
  }, 90_000);

  const BLENDER =
    process.env.BLENDER_PATH || "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe";
  it.runIf(existsSync(BLENDER))(
    "cad calistir kendiliğinden GPU sırasına girer: çalışan GPU işi bitene kadar 'sırada' bekler, sırada 'cad calistir' görünür",
    async () => {
      const h = prepare();
      const CAD = fileURLToPath(new URL("../cad/cli.mjs", import.meta.url));
      const script = join(h.dir, "kayit.py");
      const outputLog = join(h.dir, "gunluk.txt");
      writeFileSync(
        script,
        `import time\nopen(r"${outputLog}", "a").write("CAD basladi %d" % int(time.time() * 1000) + chr(10))\n`,
      );
      // cad calistir Blender'dır (GPU havuzu): yalnız başka bir GPU işini bekler
      const a = h.start("A", 8_000, h.is, ["--gpu"]);
      try {
        expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
        const c = spawn(process.execPath, [CAD, "calistir", script], {
          windowsHide: true,
          env: { ...h.env, BLENDER_PATH: BLENDER },
          stdio: ["ignore", "ignore", "pipe"],
        });
        let err = "";
        c.stderr!.on("data", (d) => (err += d));
        const code = new Promise<number>((r) => c.on("exit", (k) => r(k ?? 1)));
        expect(await until(() => /sırada \(2\. sırada\)/.test(err), 20_000)).toBe(true);
        const r = await readQueue(join(h.dir, "sira"));
        expect(r.queue.map((j) => j.durum)).toEqual(["calisiyor", "sirada"]);
        expect(r.queue[1].cmd).toMatch(/^cad calistir /);
        expect(await a.output).toBe(0);
        expect(await code).toBe(0);
        expect(h.time("CAD", "basladi")).toBeGreaterThanOrEqual(h.time("A", "bitti"));
      } finally {
        a.p.kill();
      }
    },
    120_000,
  );

  it("slot sahibi öldürülünce sıra bırakılır, bekleyen başlar", async () => {
    const h = prepare();
    const a = h.start("A", 60_000);
    expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
    const b = h.start("B", 300);
    try {
      expect(await until(() => /sırada/.test(b.err()), 20_000)).toBe(true);
      process.kill(a.p.pid!); // yalnız nazik; iş nesnesi ağacı kapatır
      expect(await until(() => h.time("B", "basladi") > 0, 30_000)).toBe(true);
      expect(await b.output).toBe(0);
      expect(h.time("A", "bitti")).toBe(0); // A'nın işi yarıda kapandı
    } finally {
      a.p.kill();
      b.p.kill();
    }
  }, 90_000);

  it("iç içe nazik (slot sahibinin alt süreci) sıraya girmez, kilitlenmez", async () => {
    const h = prepare();
    const inner = join(h.dir, "ic.js");
    writeFileSync(
      inner,
      `const r=require("child_process").spawnSync(process.execPath,[${JSON.stringify(CLI)},"calistir","--",process.execPath,${JSON.stringify(h.is)},"IC","200"],{windowsHide: true,stdio:"inherit"});process.exit(r.status??1);`,
    );
    const p = spawn(process.execPath, [CLI, "calistir", "--", process.execPath, inner], {
      windowsHide: true,
      env: h.env,
      stdio: "ignore",
    });
    const code = await Promise.race([
      new Promise<number>((r) => p.on("exit", (c) => r(c ?? 1))),
      wait(40_000).then(() => -1),
    ]);
    p.kill();
    expect(code).toBe(0);
    expect(h.time("IC", "bitti")).toBeGreaterThan(0);
  }, 60_000);

  it("öne alma: (GPU) teslim girişi render ağacını (torun dahil) askıya alır, hemen başlar; bitince render kaldığı yerden sürer", async () => {
    const h = prepare();
    // sahte render: kendisi ve torunu 100 ms'de bir tik yazar, 40 tikte biter
    const tickScript = join(h.dir, "tik.js");
    const ticks = join(h.dir, "tikler.txt");
    writeFileSync(
      tickScript,
      `const fs=require("fs");const ad=process.argv[2];if(ad==="KOK")require("child_process").spawn(process.execPath,[__filename,"TORUN"],{stdio:"inherit",windowsHide:true});let n=0;const t=setInterval(()=>{fs.appendFileSync(${JSON.stringify(ticks)},ad+" "+(++n)+" "+Date.now()+"\\n");if(n>=40){clearInterval(t)}},100);`,
    );
    const countTicks = (name: string) =>
      existsSync(ticks)
        ? readFileSync(ticks, "utf8")
            .split("\n")
            .filter((l) => l.startsWith(`${name} `)).length
        : 0;
    const p = spawn(
      process.execPath,
      [CLI, "calistir", "--", process.execPath, tickScript, "KOK"],
      {
        windowsHide: true,
        env: { ...h.env, THROTTLE_LABEL: "cad calistir sahte-render.py" },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let err = "";
    p.stderr!.on("data", (d) => (err += d));
    const output = new Promise<number>((r) => p.on("exit", (c) => r(c ?? 1)));
    const dir = join(h.dir, "sira");
    try {
      expect(await until(() => countTicks("TORUN") >= 3, 30_000)).toBe(true);
      // sahte render cad calistir (GPU havuzu): yalnız GPU havuzundaki test öne alır
      const entry = enqueue(
        { pid: process.pid, cmd: "calisma teslim: deneme", oncelik: 1, havuz: "gpu" },
        dir,
      );
      const message: string[] = [];
      const start = Date.now();
      await waitForSlot(entry, {
        isAlive: async () => true,
        say: (m: string) => message.push(m),
        dir,
        slot: 1,
      });
      const waiting = Date.now() - start;
      expect(waiting).toBeLessThan(8000); // render bitmesini (≥4 sn) değil, duraklatmayı bekledi
      expect(message.at(-1)).toMatch(/^öne alındı — duraklatılan: cad calistir sahte-render\.py/);
      const r = await readQueue(dir);
      expect(r.queue.map((j: { durum: string }) => j.durum)).toEqual(["duraklatildi", "calisiyor"]);
      // askıdayken ne kök ne torun ilerler (yolda kalmış tek tik olabilir)
      const prev = [countTicks("KOK"), countTicks("TORUN")];
      await wait(2500);
      expect(countTicks("KOK") - prev[0]).toBeLessThanOrEqual(1);
      expect(countTicks("TORUN") - prev[1]).toBeLessThanOrEqual(1);
      expect(countTicks("KOK")).toBeLessThan(40);
      dequeue(entry); // test bitti
      expect(await output).toBe(0);
      expect([countTicks("KOK"), countTicks("TORUN")]).toEqual([40, 40]); // yeniden başlamadı, eksiksiz bitti
      expect(err).toMatch(/duraklatıldı — öncelikli test: calisma teslim: deneme/);
      expect(err).toMatch(/sürdürüldü — öncelikli test bitti: .* \(\d+ sn duraklatıldı\)/);
    } finally {
      p.kill();
    }
  }, 90_000);

  /** Sahte render: kendisi ve torunu 100 ms'de bir tik yazar, `n` tikte biter (gerçek render yok). */
  function fakeRender(h: ReturnType<typeof prepare>, n: number) {
    const tickScript = join(h.dir, "tik.js");
    const ticks = join(h.dir, "tikler.txt");
    writeFileSync(
      tickScript,
      `const fs=require("fs");const ad=process.argv[2];if(ad==="KOK")require("child_process").spawn(process.execPath,[__filename,"TORUN"],{stdio:"inherit",windowsHide:true});let n=0;const t=setInterval(()=>{fs.appendFileSync(${JSON.stringify(ticks)},ad+" "+(++n)+" "+Date.now()+"\\n");if(n>=${n}){clearInterval(t)}},100);`,
    );
    const countTicks = (name: string) =>
      existsSync(ticks)
        ? readFileSync(ticks, "utf8")
            .split("\n")
            .filter((l) => l.startsWith(`${name} `)).length
        : 0;
    const p = spawn(
      process.execPath,
      [CLI, "calistir", "--", process.execPath, tickScript, "KOK"],
      {
        windowsHide: true,
        env: { ...h.env, THROTTLE_LABEL: "cad calistir sahte-render.py" },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let err = "";
    p.stderr!.on("data", (d) => (err += d));
    const output = new Promise<number>((r) => p.on("exit", (c) => r(c ?? 1)));
    return { p, countTicks, err: () => err, output };
  }
  const states = async (dir: string) =>
    (await readQueue(dir)).queue.map((j: { durum: string }) => j.durum);

  it("odak: render duraklar, yeni iş başlamaz; 30 dk dolunca render kaldığı yerden sürer, bekleyen sonra başlar", async () => {
    const h = prepare();
    const dir = join(h.dir, "sira");
    const r = fakeRender(h, 40);
    try {
      expect(await until(() => r.countTicks("TORUN") >= 3, 30_000)).toBe(true);
      // 30 dk'lık odağın son 45 saniyesi: süre dolunca kendiliğinden kapanmalı
      const o = openFocus(30, { acan: "test", now: Date.now() - 30 * 60_000 + 45_000 });
      expect(o.acik).toBe(true);
      const end = Date.parse(o.bitis);
      expect(await untilAsync(async () => (await states(dir))[0] === "duraklatildi", 20_000)).toBe(
        true,
      );
      // stderr satırı sıra kaydından biraz sonra gelir (yükte boş okunuyordu, 2026-12-02)
      await until(() => /duraklatıldı — /.test(r.err()), 10_000);
      expect(r.err()).toMatch(/duraklatıldı — odak modu açık \(Ali test ediyor\)/);
      // yeni ağır iş: slot dolu değil gibi görünse de odak bitene kadar başlamaz
      const b = h.start("B", 300);
      expect(await until(() => /bekliyor — odak modu açık/.test(b.err()), 20_000)).toBe(true);
      expect(h.time("B", "basladi")).toBe(0);
      // askıdayken render ilerlemez
      const prev = [r.countTicks("KOK"), r.countTicks("TORUN")];
      await wait(1500);
      expect(r.countTicks("KOK") - prev[0]).toBeLessThanOrEqual(1);
      expect(r.countTicks("TORUN") - prev[1]).toBeLessThanOrEqual(1);
      expect(Date.now()).toBeLessThan(end); // hâlâ odak süresi içindeyiz
      // kimse kapatmadan süre dolar: render sürer, eksiksiz biter; B ondan sonra başlar
      expect(await r.output).toBe(0);
      expect(readFocus().acik).toBe(false);
      expect([r.countTicks("KOK"), r.countTicks("TORUN")]).toEqual([40, 40]);
      expect(r.err()).toMatch(/sürdürüldü — odak modu kapandı \(\d+ sn duraklatıldı\)/);
      expect(await b.output).toBe(0);
      expect(h.time("B", "basladi")).toBeGreaterThanOrEqual(end);
    } finally {
      r.p.kill();
    }
  }, 120_000);

  it("odak: çalışan askıya alınamayan iş (build) durdurulmaz, biter; arkasından yenisi başlamaz", async () => {
    const h = prepare();
    const a = h.start("BUILD", 4_000);
    try {
      expect(await until(() => h.time("BUILD", "basladi") > 0, 30_000)).toBe(true);
      const o = openFocus(30, { acan: "test", now: Date.now() - 30 * 60_000 + 45_000 });
      const c = h.start("C", 200);
      expect(await until(() => /bekliyor — odak modu açık/.test(c.err()), 20_000)).toBe(true);
      expect(await a.output).toBe(0); // build sonuna kadar koştu
      expect(h.time("BUILD", "bitti") - h.time("BUILD", "basladi")).toBeGreaterThanOrEqual(3_900);
      expect(h.time("BUILD", "bitti")).toBeLessThan(Date.parse(o.bitis));
      await wait(1000);
      expect(h.time("C", "basladi")).toBe(0); // build bitti ama odak sürüyor: C başlamadı
      expect(await c.output).toBe(0);
      expect(h.time("C", "basladi")).toBeGreaterThanOrEqual(Date.parse(o.bitis));
    } finally {
      a.p.kill();
    }
  }, 120_000);

  const startAsUser = (h: ReturnType<typeof prepare>, ms: number) => {
    const m = spawn(
      process.execPath,
      [CLI, "calistir", "--kullanici", "--", process.execPath, h.is, "M", String(ms)],
      { windowsHide: true, env: h.env, stdio: ["ignore", "ignore", "pipe"] },
    );
    return { m, output: new Promise<number>((res) => m.on("exit", (c) => res(c ?? 1))) };
  };

  it("--kullanici: render'ı duraklatıp hemen başlar; bitince render kaldığı yerden sürer", async () => {
    const h = prepare();
    const dir = join(h.dir, "sira");
    // Render, Ali'nin işinin başlamasını beklediğimiz süreden (20 sn) 10 sn uzun sürer. İşin açılışı
    // (CLI + PowerShell yardımcısı + 1 sn/2 sn yoklama) yükte 4 sn'yi geçiyordu; 4 sn'lik render iş
    // başlamadan bitip testi kararsız yapıyordu (2026-12-01). "Render bitmeden başladı" ölçütü aynı kalır.
    const TICK = 300;
    const r = fakeRender(h, TICK);
    try {
      expect(await until(() => r.countTicks("TORUN") >= 3, 30_000)).toBe(true);
      // Sıra okuyucusu (PowerShell + Add-Type) ilk çağrıda derlenir, yükte 3+ sn sürer. Önceden
      // ısıtılmazsa ilk okuma Ali'nin işi bittikten sonra dönüyor, listede yalnız duraklatılmış
      // render kalıyordu (2026-12-02, teslimde kararsız).
      await readQueue(dir);
      // Ali beklemeden başlar (CPU slotu boş); render ~1 sn içinde duraklar: iş bundan uzun sürsün
      const { m, output } = startAsUser(h, 8000);
      try {
        expect(await until(() => h.time("M", "basladi") > 0, 20_000)).toBe(true);
        expect(r.countTicks("KOK")).toBeLessThan(TICK); // render bitmesini beklemedi
        // sahte render cad calistir: GPU havuzunda; Ali'nin CPU işi onu da duraklatır.
        // İki durum birlikte görülene dek okunur (render duraklaması ~1 sn yoklama gecikmesiyle gelir).
        let list: { durum: string; havuz: string }[] = [];
        for (let last = Date.now() + 7_000; Date.now() < last; await wait(200)) {
          list = (await readQueue(dir)).queue;
          if (list.some((j) => j.durum === "duraklatildi") && list.length > 1) break;
        }
        expect(list.map((j) => `${j.havuz}:${j.durum}`)).toEqual([
          "cpu:calisiyor",
          "gpu:duraklatildi",
        ]);
        expect(list[0]).toMatchObject({ sahip: "kullanici", oncelik: 2 });
        // stderr satırı kayıttan biraz sonra gelebilir
        await until(() => /duraklatıldı — /.test(r.err()), 5_000);
        expect(r.err()).toMatch(/duraklatıldı — Ali'nin işi: /);
        expect(await output).toBe(0);
      } finally {
        m.kill();
      }
      expect(await r.output).toBe(0);
      expect([r.countTicks("KOK"), r.countTicks("TORUN")]).toEqual([TICK, TICK]); // yeniden başlamadı, eksiksiz bitti
      expect(r.err()).toMatch(/sürdürüldü — Ali'nin işi bitti: .* \(\d+ sn duraklatıldı\)/);
    } finally {
      r.p.kill();
    }
  }, 120_000);

  it("--kullanici: çalışan build'i bekler (durdurmaz), sonra bekleyen teslim kontrolünden önce başlar", async () => {
    const h = prepare();
    const dir = join(h.dir, "sira");
    const a = h.start("BUILD", 4_000);
    // sıraya önce giren teslim kontrolü (öncelik 1); kimse beklemiyor, yalnız sırada duruyor
    let delivery = "";
    try {
      expect(await until(() => h.time("BUILD", "basladi") > 0, 30_000)).toBe(true);
      delivery = enqueue({ pid: process.pid, cmd: "calisma teslim: deneme", oncelik: 1 }, dir);
      const { m, output } = startAsUser(h, 500);
      try {
        expect(await output).toBe(0);
        expect(await a.output).toBe(0);
        // build sonuna kadar koştu, Ali'nin işi ondan sonra başladı
        expect(h.time("BUILD", "bitti") - h.time("BUILD", "basladi")).toBeGreaterThanOrEqual(3_900);
        expect(h.time("M", "basladi")).toBeGreaterThanOrEqual(h.time("BUILD", "bitti"));
        // teslim girişi hâlâ sırada: Ali'nin işi onun önünden geçti
        const list = (await readQueue(dir)).queue;
        expect(list.map((j: { durum: string }) => j.durum)).toEqual(["sirada"]);
      } finally {
        m.kill();
      }
    } finally {
      if (delivery) dequeue(delivery);
      a.p.kill();
    }
  }, 120_000);
  // Kapanmayan komut ve boştaki iş (2026-11-02). Eşikler testte kısa (bosSn 2 sn, aralık 0,3 sn).
  describe.runIf(process.platform === "win32")(
    "nazik takılma: kapanmayan komut, boştaki iş",
    () => {
      const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url));
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const until = async (cond: () => boolean, ms: number) => {
        const end = Date.now() + ms;
        while (!cond() && Date.now() < end) await wait(100);
        return cond();
      };
      const queueFiles = (dir: string) =>
        existsSync(dir) ? readdirSync(dir).filter((n) => /^\d+-\d+\.json$/.test(n)) : [];
      const firstEntry = (dir: string) =>
        JSON.parse(readFileSync(join(dir, queueFiles(dir)[0]), "utf8"));

      it("nazik calistir -- npm run dev reddedilir (çıkış 2), sıraya girmez, nedenini ve yolu söyler", () => {
        const dir = mkdtempSync(join(tmpdir(), "nazik-sunucu-"));
        const env = { ...process.env, THROTTLE_QUEUE: join(dir, "sira") };
        for (const command of [
          ["npm", "run", "dev"],
          ["npx", "next", "dev"],
          ["npx", "vite"],
          ["npx", "electron", "."],
        ]) {
          const r = spawnSync(process.execPath, [CLI, "calistir", "--", ...command], {
            encoding: "utf8",
            windowsHide: true,
            env,
            timeout: 30_000,
          });
          expect(r.status, command.join(" ")).toBe(2);
          expect(r.stderr).toContain("A dev server is not started with throttle");
          expect(r.stderr).toContain("run_in_background");
        }
        expect(queueFiles(join(dir, "sira"))).toEqual([]);
        // --kapanir: bilerek kendiliğinden biten komut reddedilmez
        writeFileSync(
          join(dir, "package.json"),
          JSON.stringify({ scripts: { start: "node -e 0" } }),
        );
        const k = spawnSync(
          process.execPath,
          [CLI, "calistir", "--kapanir", "--", "npm", "start", "--prefix", dir],
          { encoding: "utf8", windowsHide: true, env, timeout: 60_000 },
        );
        expect(k.stderr).not.toContain("A dev server is not started");
        expect(k.status).toBe(0);
      }, 120_000);

      it("boştaki iş eşikten sonra slotu bırakır (öldürülmez), arkasındaki iş başlar; isler 'slotu bıraktı' gösterir", async () => {
        const h = prepare(1, { bosSn: 2 });
        const a = h.start("A", 60_000); // başlangıç satırından sonra hiçbir şey yapmaz
        try {
          expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
          const b = h.start("B", 300);
          expect(await until(() => h.time("B", "basladi") > 0, 30_000)).toBe(true);
          expect(a.err()).toMatch(
            /slotu bıraktı — \d+ sn CPU kullanmadı ve çıktı vermedi\. İş kapatılmadı/,
          );
          expect(alive(a.p.pid!)).toBe(true); // iş sürüyor
          expect(h.time("A", "bitti")).toBe(0);
          expect(await b.output).toBe(0);
          const r = await readQueue(join(h.dir, "sira"));
          expect(r.queue).toEqual([]);
          expect(r.birakilan.map((j: { pid: number }) => j.pid)).toEqual([a.p.pid]);
          const entry = firstEntry(join(h.dir, "sira"));
          expect(entry.birakti).toBeTruthy();
          expect(entry.bostaMs).toBeGreaterThanOrEqual(2000);
        } finally {
          a.p.kill();
        }
      }, 90_000);

      it("çalışan uzun iş (CPU yakan ya da yalnız çıktı veren) eşiği geçse de slotu bırakmaz", async () => {
        for (const type of ["cpu", "cikti"] as const) {
          const h = prepare(1, { bosSn: 2 });
          const a = h.start("A", 7_000, h.script(type));
          try {
            expect(await until(() => h.time("A", "basladi") > 0, 30_000)).toBe(true);
            const b = h.start("B", 300);
            expect(await a.output).toBe(0);
            expect(await b.output).toBe(0);
            expect(h.time("B", "basladi"), type).toBeGreaterThanOrEqual(h.time("A", "bitti"));
            expect(a.err(), type).not.toContain("slotu bıraktı");
          } finally {
            a.p.kill();
          }
        }
      }, 120_000);

      // Git Bash fork+exec'inde `bash -c "x | head"`teki x ve head ölü bir üst PID'e bağlı kalır;
      // ağaç onları görmeyince CPU yakan tsc'ye "slotu bıraktı" yazılıyordu (2026-12-03).
      const hasBash = spawnSync("bash", ["-c", "exit 0"], { windowsHide: true }).status === 0;
      it.skipIf(!hasBash)(
        "Git Bash boru hattında (ölü üstlü torunlar) CPU yakan iş slotu bırakmaz; CPU'suz bekleyen bırakır",
        async () => {
          const h = prepare(1, { bosSn: 2 });
          const cpu = h.script("cpu").replace(/\\/g, "/");
          // npx gibi bash betiği: Cygwin→Cygwin exec'te ara süreç kapanır, node'un atası ölü PID olur
          const wrap = join(h.dir, "sar.sh").replace(/\\/g, "/");
          writeFileSync(wrap, 'node "$@"\n');
          const run = (line: string) => {
            const p = spawn(process.execPath, [CLI, "calistir", "--", "bash", "-c", line], {
              windowsHide: true,
              env: h.env,
              stdio: ["ignore", "ignore", "pipe"],
            });
            let err = "";
            p.stderr!.on("data", (d) => (err += d));
            const output = new Promise<number>((r) => p.on("exit", (c) => r(c ?? 1)));
            return { p, err: () => err, output };
          };
          // çıktısı head'de bekleyen, CPU'su torun node'da olan iş (bash -c "npx tsc | head" gibi)
          const a = run(`bash ${wrap} ${cpu} A 8000 | head`);
          try {
            expect(await a.output).toBe(0);
            expect(h.time("A", "bitti")).toBeGreaterThan(0);
            expect(a.err()).not.toContain("slotu bıraktı");
          } finally {
            a.p.kill();
          }
          // gerçekten boşta bekleyen boru hattı yine bırakır
          const b = run("sleep 60 | head");
          try {
            expect(await until(() => b.err().includes("slotu bıraktı"), 30_000)).toBe(true);
            expect(alive(b.p.pid!)).toBe(true);
          } finally {
            b.p.kill();
          }
        },
        120_000,
      );

      it("sahibi ölmüş boş iş kısa eşikte (sahipsizBosSn) slotu bırakır; sahibi yaşarken bırakmaz", async () => {
        const h = prepare(1);
        const queue = join(h.dir, "sira");
        const owner = spawn(process.execPath, ["-e", "setInterval(()=>{},1e9)"], {
          windowsHide: true,
          stdio: "ignore",
        });
        const logs: string[] = [];
        // İş süreyle değil "bitir" dosyasıyla biter (fs.watch: CPU'suz, yazmasız): yükte slot bırakılmadan
        // önce kendiliğinden bitip testi düşürmesin (2026-12-02 günlük koşusu, 15 sn'lik iş).
        const finish = join(h.dir, "S-bitir");
        const jobScript = join(h.dir, "bitir-bekle.js");
        writeFileSync(
          jobScript,
          `const fs=require("fs"),path=require("path");const g=${JSON.stringify(join(h.dir, "gunluk.txt"))},b=${JSON.stringify(finish)};` +
            `fs.appendFileSync(g,"S basladi "+Date.now()+"\\n");` +
            `const son=()=>{fs.appendFileSync(g,"S bitti "+Date.now()+"\\n");process.exit(0)};` +
            `fs.watch(path.dirname(b),()=>{if(fs.existsSync(b))son()});if(fs.existsSync(b))son();setTimeout(son,170000);`,
        );
        const job = run(process.execPath, [jobScript], {
          // TEST_AYARI: gerçek CPU sıcaklığı okunmasın (2026-12-03: laptop 91 °C'de iş duraklatıldı,
          // duraklatılan iş boşta sayılmadığı için slot bırakılmadı).
          cfg: {
            ...DEFAULTS,
            ...TEST_CONFIG,
            aralikSn: 0.3,
            sakinSn: 0.5,
            bosSn: 60,
            sahipsizBosSn: 1.5,
          },
          queueDir: queue,
          parentPid: 0,
          owners: [owner.pid],
          gpu: async () => null,
          log: (m: string) => logs.push(m),
        });
        try {
          expect(await until(() => h.time("S", "basladi") > 0, 30_000)).toBe(true);
          await wait(4000); // sahip yaşıyor: 1,5 sn eşiği geçse de bırakmaz (bosSn 60)
          expect(logs.join("\n")).not.toContain("slotu bıraktı");
          const ownerOutput = new Promise((r) => owner.once("exit", r));
          owner.kill();
          await ownerOutput;
          expect(
            await until(() => logs.some((m) => m.includes("slotu bıraktı")), 60_000),
            `nazik günlüğü:\n${logs.join("\n")}\nsahip ${owner.pid} canlı: ${alive(owner.pid!)}`,
          ).toBe(true);
          expect(logs.join("\n")).toContain("başlatan oturum kapanmış");
          expect(firstEntry(queue).sahipOldu).toBe(true);
          const b = h.start("B", 300); // h.env aynı sıra klasörünü kullanır
          expect(await b.output).toBe(0);
          expect(h.time("S", "bitti")).toBe(0); // B, S sürerken başladı ve bitti
          writeFileSync(finish, "");
          expect(await job).toBe(0); // iş öldürülmedi, kendi bitti
          expect(h.time("S", "bitti")).toBeGreaterThan(0);
        } finally {
          owner.kill();
          writeFileSync(finish, "");
        }
      }, 180_000);
    },
  );
});

describe("iş türü (öne alma)", () => {
  it("test: tam test, typecheck, calisma teslim; render: Blender, cad calistir, ffmpeg; Remotion değil", () => {
    expect(jobType("npm", ["test"])).toBe("test");
    expect(jobType("npx", ["vitest", "run"])).toBe("test");
    // dosya/filtre argümanlı test koşusu da test (sıra kapısında hafif olsa da): sıcakta dondurulmaz
    expect(jobType("npx", ["vitest", "run", "packages/nazik/throttle.test.ts"])).toBe("test");
    expect(jobType("npm", ["test", "--", "apps/web/src/a.test.ts"])).toBe("test");
    expect(jobType("node", ["C:/w/node_modules/vitest/vitest.mjs", "run", "a.test.ts"])).toBe(
      "test",
    );
    expect(jobType("pnpm", ["exec", "jest", "x"])).toBe("test");
    expect(jobType("python", ["-m", "pytest", "tests/a.py"])).toBe("test");
    expect(jobType("npm", ["run", "test:e2e"])).toBe("test");
    expect(jobType("node", ["is.js", "test"])).toBe(null);
    expect(jobType("npx", ["vite", "build"])).not.toBe("test");
    expect(jobType("npm", ["run", "typecheck", "-w", "apps/coordinator"])).toBe("test");
    expect(jobType("npx", ["tsc", "--noEmit"])).toBe("test");
    expect(jobType("calisma", ["teslim"])).toBe("test");
    expect(
      jobType("C:/Program Files/Blender Foundation/Blender 5.1/blender.exe", ["-b", "x.blend"]),
    ).toBe("render");
    expect(jobType("ffmpeg", ["-i", "a.mp4", "b.mp4"])).toBe("render");
    expect(jobType("cad", ["calistir", "cekimler.py"])).toBe("render");
    expect(jobType("node", ["C:/x/cad/cli.mjs", "calistir", "y.py"], "cad calistir y.py")).toBe(
      "render",
    );
    expect(jobType("npx", ["remotion", "render", "Video"])).toBe(null);
    expect(jobType("npm", ["run", "build"])).toBe(null);
  });

  it("havuz: Blender, cad calistir, ComfyUI GPU; test, ffmpeg, Remotion, build CPU", () => {
    const B = "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe";
    expect(jobPool(B, ["-b", "x.blend"])).toBe("gpu");
    expect(jobPool("cad", ["calistir", "cekimler.py"])).toBe("gpu");
    expect(jobPool("node", ["C:/x/cad/cli.mjs", "calistir", "y.py"])).toBe("gpu");
    expect(jobPool("node", ["x.mjs"], "cad calistir motor.py")).toBe("gpu");
    expect(jobPool("python", ["C:/ComfyUI/main.py"])).toBe("gpu");
    expect(jobPool("npx", ["vitest", "run"])).toBe("cpu");
    expect(jobPool("ffmpeg", ["-i", "a.mp4", "b.mp4"])).toBe("cpu");
    expect(jobPool("npx", ["remotion", "render", "Video"])).toBe("cpu");
    expect(jobPool("npm", ["run", "build"])).toBe("cpu");
    expect(poolSlots({ slot: 2 })).toEqual({ cpu: 2, gpu: 1, test: 1 });
    expect(poolSlots({ slot: 1, gpuSlot: 2 })).toEqual({ cpu: 1, gpu: 2, test: 1 });
    expect(poolSlots({ slot: 2, testSlot: 2 })).toEqual({ cpu: 2, gpu: 1, test: 2 });
    expect(readDeadline("2026-11-05T12:00:00+03:00")).toBe("2026-11-05T09:00:00.000Z");
    expect(readDeadline("yarın")).toBeUndefined();
    expect(readDeadline(undefined)).toBeUndefined();
  });
});

describe("nazik CPU sıcaklığı koruması", { timeout: 60_000 }, () => {
  it("sicakMi: 90'da sıcak, 80'in altına inene dek sıcak kalır; okunamayan ya da kapalı ayar sıcak saymaz", () => {
    expect(isHot(89, false, DEFAULTS)).toBe(false);
    expect(isHot(90, false, DEFAULTS)).toBe(true);
    expect(isHot(85, true, DEFAULTS)).toBe(true);
    expect(isHot(80, true, DEFAULTS)).toBe(false);
    expect(isHot(85, false, DEFAULTS)).toBe(false);
    expect(isHot(null, true, DEFAULTS)).toBe(false);
    expect(isHot(99, false, { ...DEFAULTS, sicaklikEsik: null })).toBe(false);
    // sakin değer eşikten büyük verilirse eşik geçerli
    expect(isHot(91, true, { sicaklikEsik: 90, sicaklikSakin: 95 })).toBe(true);
    expect(isHot(89, true, { sicaklikEsik: 90, sicaklikSakin: 95 })).toBe(false);
  });

  it("günlük tam test (node test-slot.mjs, türsüz) sıcakta dondurulmaz, yavaşlatılır; render ve sıradan iş dondurulur", () => {
    const node = "C:\\Program Files\\nodejs\\node.exe";
    // daily-full-test.ts runFullTest'in komutu: öne almasın diye türsüz kalır
    const daily = ["C:\\Workspace\\system\\scripts\\test-slot.mjs"];
    expect(jobType(node, daily, "daily full test")).toBe(null);
    expect(slowedWhenHot(jobType(node, daily, "daily full test"), node, daily)).toBe(true);
    expect(slowedWhenHot("test", "npm", ["test"])).toBe(true);
    expect(slowedWhenHot("render", "blender", ["-b", "a.blend"])).toBe(false);
    expect(slowedWhenHot(null, "node", ["is.js", "test-slot"])).toBe(false);
  });

  /** Sırayla sıcaklık dönen sahte yardımcı (meşguliyet yok). */
  function heatHelper(degrees: (number | null)[]) {
    const h = fakeHelper([false]);
    let i = 0;
    return Object.assign(h, {
      sicaklik: async () => ({ c: degrees[Math.min(i++, degrees.length - 1)], kaynak: "acpi" }),
    });
  }
  const heatCfg = { ...cfg, sicaklikEsik: DEFAULTS.sicaklikEsik, aralikSn: 0.05 };

  it("render işi 90 °C'de duraklar, 80 °C altında sürer", async () => {
    const helper = heatHelper([70, 95, 92, 85, 75, 70]);
    const logs: string[] = [];
    const code = await run(process.execPath, ["-e", childScript], {
      cfg: heatCfg,
      helper,
      gpu: async () => null,
      log: (m: string) => logs.push(m),
    });
    expect(code).toBe(7);
    expect(helper.calls.filter((c) => c === "suspend:1")).toHaveLength(1);
    expect(helper.calls.indexOf("resume:1")).toBeGreaterThan(helper.calls.indexOf("suspend:1"));
    expect(logs).toContain("duraklatıldı — CPU sıcak (95 °C); 80 °C altına inince sürer");
    expect(logs).toContain("sürdürüldü — CPU soğudu (75 °C)");
  });

  it("test işi dondurulmaz: sıcakken %25 kapasiteye iner, soğuyunca tam kapasite", async () => {
    const helper = heatHelper([95, 95, 70]);
    const logs: string[] = [];
    const code = await run(process.execPath, ["-e", childScript], {
      cfg: heatCfg,
      helper,
      gpu: async () => null,
      log: (m: string) => logs.push(m),
      tur: "test",
    });
    expect(code).toBe(7);
    expect(helper.calls).not.toContain("suspend:1");
    expect(helper.calls).toContain("limit:25:1");
    expect(helper.calls.indexOf("unlimit:1")).toBeGreaterThan(helper.calls.indexOf("limit:25:1"));
    expect(logs[0]).toBe("CPU sıcak (95 °C) — test %25 kapasiteye indirildi");
  });

  it("sıcaklık okunamayan makinede (masaüstü) hiçbir şey yapmaz", async () => {
    const helper = heatHelper([null]);
    const code = await run(process.execPath, ["-e", childScript], {
      cfg: heatCfg,
      helper,
      gpu: async () => null,
      log: () => {},
    });
    expect(code).toBe(7);
    expect(helper.calls.some((c) => /^(suspend|resume|limit|unlimit)/.test(c))).toBe(false);
  });
});

describe.skipIf(process.platform !== "win32")(
  "bağlama kapısı (kök iş nesnesine bağlanmadan alt süreç açmaz)",
  () => {
    const run = (prefix: string) => {
      const c = spawnCommand("node", ["-e", "process.exit(7)"], spawn, process.env, prefix);
      let done = false;
      const code = new Promise<number>((r) =>
        c.on("exit", (k) => {
          done = true;
          r(k ?? -1);
        }),
      );
      return { bitti: () => done, kod: code };
    };

    it("kabuk kapı açılana kadar komutu başlatmaz; açılınca başlar, çıkış kodu korunur", async () => {
      const gate = await bindGate();
      expect(gate).not.toBeNull();
      const c = run(gate!.prefix);
      await new Promise((r) => setTimeout(r, 1000));
      expect(c.bitti()).toBe(false);
      gate!.open();
      expect(await c.kod).toBe(7);
    }, 30_000);

    it("açılmayan kapı en geç enUzunMs sonra kendiliğinden açılır; kapı yoksa komut hemen başlar", async () => {
      const gate = await bindGate({ maxMs: 300 });
      expect(await run(gate!.prefix).kod).toBe(7);
      // sunucusu kapanmış pipe: type hata verip geçer (eski davranış)
      expect(await run(gate!.prefix).kod).toBe(7);
    }, 30_000);
  },
);
