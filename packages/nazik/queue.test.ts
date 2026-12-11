import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { toWatch } from "./throttle.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import {
  canSuspend,
  releasedEntries,
  toPause,
  updateEntry,
  poolOf,
  queueStatus,
  slots,
  deadlineProtection,
  testPauseTotalMs,
  enqueue,
  slotDecision,
  waitForSlot,
  waitForSlotSync,
  configSlots,
  isTest,
  readableLabel,
  projectName,
  roleName,
} from "./queue.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { openFocus } from "./focus.mjs";

const g = (file: string, patch: Record<string, unknown> = {}) => ({
  dosya: file,
  pid: 1,
  v: 2,
  ...patch,
});

describe("ağır iş sırası (öncelik ve başlama damgası)", () => {
  it("başlamış giriş çalışıyor sayılır; boş slotu öncelikli bekleyen alır, eşitse ilk gelen", () => {
    const queue = [g("a", { basladi: "t" }), g("b"), g("c", { oncelik: 1 }), g("d")];
    const d = queueStatus(queue, 1);
    expect(d.map((x: { dosya: string }) => x.dosya)).toEqual(["a", "c", "b", "d"]);
    expect(d.map((x: { yer?: number }) => x.yer)).toEqual([undefined, 2, 3, 4]);
    expect(slotDecision(queue, "c", 1)).toMatchObject({ basla: false, yer: 2 });
    // çalışan biter: öncelikli c başlar, b beklemeye devam eder
    const later = queue.slice(1);
    expect(slotDecision(later, "c", 1)).toEqual({ basla: true });
    expect(slotDecision(later, "b", 1)).toMatchObject({ basla: false, yer: 2 });
  });

  it("slot 2 olsa da test işleri aynı anda tek koşar; bekleyen test arkasındaki render'ı tutmaz", () => {
    const queue = [
      g("teslim1", { tur: "test", oncelik: 1, basladi: "t" }),
      g("teslim2", { tur: "test", oncelik: 1 }),
      g("tamtest", { tur: "test" }),
      g("derleme"),
    ];
    expect(slotDecision(queue, "teslim2", 2)).toMatchObject({
      basla: false,
      yer: 2,
      singleTest: true,
    });
    expect(slotDecision(queue, "tamtest", 2)).toMatchObject({ basla: false, singleTest: true });
    // test olmayan iş ikinci yeri alır (öndeki iki test beklese de)
    expect(slotDecision(queue, "derleme", 2)).toEqual({ basla: true });
    // ilk test bitince sıradaki test başlar
    expect(slotDecision(queue.slice(1), "teslim2", 2)).toEqual({ basla: true });
  });

  it("testSlot 2: iki test aynı anda koşar, üçüncüsü bekler; bekleyen test render'ın yerini tutmaz", () => {
    const s = { cpu: 2, gpu: 1, test: 2 };
    const queue = [
      g("teslim1", { tur: "test", oncelik: 1, basladi: "t" }),
      g("teslim2", { tur: "test", oncelik: 1 }),
      g("tamtest", { tur: "test" }),
      g("derleme"),
    ];
    // ikinci test başlar
    expect(slotDecision(queue, "teslim2", s)).toEqual({ basla: true });
    const two = [
      g("teslim1", { tur: "test", basladi: "t" }),
      g("teslim2", { tur: "test", basladi: "t" }),
      ...queue.slice(2),
    ];
    // iki test koşarken üçüncü (slot 3 olsa da) bekler ve sınırı söyler
    expect(slotDecision(two, "tamtest", { cpu: 3, test: 2 })).toMatchObject({
      basla: false,
      singleTest: true,
      testSlot: 2,
    });
    // test olmayan iş üçüncü yeri alır (öndeki test beklese de)
    expect(slotDecision(two, "derleme", { cpu: 3, test: 2 })).toEqual({ basla: true });
    // slot dolu: testSlot 2 olsa da slot sınırı geçerli
    expect(slotDecision(two, "tamtest", { cpu: 2, test: 2 })).toMatchObject({ basla: false });
  });

  it("testSlot varsayılanı 1; sayı slot verilirse test sınırı 1", () => {
    expect(slots(2)).toEqual({ cpu: 2, gpu: 1, test: 1 });
    expect(slots({ cpu: 2, test: 3 })).toEqual({ cpu: 2, gpu: 1, test: 3 });
    expect(slots({ cpu: 2, test: 0 })).toEqual({ cpu: 2, gpu: 1, test: 1 });
  });

  it("test olmayan iş çalışırken test ikinci yeri alır; kullanıcının işi tek test kuralına takılmaz", () => {
    const queue = [
      g("render", { tur: "render", basladi: "t" }),
      g("teslim", { tur: "test", oncelik: 1 }),
    ];
    expect(slotDecision(queue, "teslim", 2)).toEqual({ basla: true });
    const t = [
      g("teslim", { tur: "test", oncelik: 1, basladi: "t" }),
      g("ali", { tur: "test", sahip: "kullanici", oncelik: 2 }),
    ];
    expect(slotDecision(t, "ali", 2)).toEqual({ basla: true });
    // slot 1'de davranış değişmez
    expect(slotDecision(queue, "teslim", 1)).toMatchObject({ basla: false });
  });

  it("tek başına iş (--yalniz, günlük tam test) CPU havuzunu kendine alır; GPU ve kullanıcının işi takılmaz", () => {
    const s = { cpu: 2, gpu: 1, test: 2 };
    const daily = (patch: Record<string, unknown> = {}) =>
      g("tamtest", { tur: "test", yalniz: true, ...patch });
    // çalışırken: render, derleme ve teslim kontrolü boş slot olsa da başlamaz
    const running = [
      daily({ basladi: "t" }),
      g("render", { tur: "render" }),
      g("teslim", { tur: "test", oncelik: 1 }),
    ];
    expect(slotDecision(running, "render", s)).toMatchObject({ basla: false, yalniz: true });
    expect(slotDecision(running, "teslim", s)).toMatchObject({ basla: false, yalniz: true });
    // GPU işi ve kullanıcının işi başlar
    expect(slotDecision([...running, g("blender", { havuz: "gpu" })], "blender", s)).toEqual({
      basla: true,
    });
    expect(
      slotDecision([...running, g("ali", { sahip: "kullanici", oncelik: 2 })], "ali", s),
    ).toEqual({ basla: true });
    // beklerken: havuzda çalışan iş varsa bekler, arkasındaki iş boş slotu alamaz (geçemez)
    const waiting = [g("render", { tur: "render", basladi: "t" }), daily(), g("derleme")];
    expect(slotDecision(waiting, "tamtest", s)).toMatchObject({ basla: false, yalniz: true });
    expect(slotDecision(waiting, "derleme", s)).toMatchObject({ basla: false, yalniz: true });
    // havuz boşalınca başlar; önünde bekleyen (öncelikli teslim) varsa önce o
    expect(slotDecision(waiting.slice(1), "tamtest", s)).toEqual({ basla: true });
    const land = [daily(), g("teslim", { tur: "test", oncelik: 1 })];
    expect(slotDecision(land, "tamtest", s)).toMatchObject({ basla: false, yalniz: true });
    expect(slotDecision(land, "teslim", s)).toEqual({ basla: true });
    // duraklatılmış render havuzu meşgul saymaz; slotu bırakmış tek başına iş kimseyi tutmaz
    expect(
      slotDecision(
        [g("render", { tur: "render", basladi: "t", duraklatildi: "t" }), daily()],
        "tamtest",
        s,
      ),
    ).toEqual({ basla: true });
    expect(
      slotDecision([daily({ basladi: "t", birakti: "t" }), g("derleme")], "derleme", s),
    ).toEqual({ basla: true });
  });

  it("öncelikli giriş çalışan işi durdurmaz (aynı anda tek ağır iş)", () => {
    const queue = [g("a", { basladi: "t" }), g("t", { oncelik: 1 })];
    expect(slotDecision(queue, "t", 1)).toMatchObject({ basla: false, yer: 2 });
  });

  it("eski sürüm girişi (v yok): dosya sırasında ilk slot içindeyse çalışıyor sayılır", () => {
    const queue = [{ dosya: "eski", pid: 1 }, g("yeni", { oncelik: 1 })];
    expect(slotDecision(queue, "yeni", 1)).toMatchObject({ basla: false, yer: 2 });
  });

  it("aynı anda bekleyen çok süreç tek slotu ikiye bölemez (kilit + damga)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-kilit-"));
    const files = [1, 2, 3, 4, 5].map((pid) => enqueue({ pid, cmd: `is${pid}` }, dir));
    const worker = new Set<string>();
    let max = 0;
    await Promise.all(
      files.map(async (f: string) => {
        await waitForSlot(f, {
          isAlive: async () => true,
          say: () => {},
          intervalMs: 5,
          dir,
          slot: 1,
        });
        worker.add(f);
        max = Math.max(max, worker.size);
        await new Promise((r) => setTimeout(r, 20));
        worker.delete(f);
        rmSync(f, { force: true }); // iş bitti: siradanCik
      }),
    );
    expect(max).toBe(1);
  });

  it("beklerken ayarda slot yükselince sıradakiler beklemeden başlar (ayar her yoklamada okunur)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-canli-slot-"));
    const setting = join(dir, "nazik.json");
    writeFileSync(setting, JSON.stringify({ slot: 1, gpuSlot: 1 }));
    const a = enqueue({ pid: 1, cmd: "uzun is" }, dir);
    const o = {
      isAlive: async () => true,
      intervalMs: 20,
      dir,
      odak: () => false,
      slot: () => configSlots(setting),
    };
    await waitForSlot(a, { ...o, say: () => {} }); // A çalışıyor, slot 1 dolu
    const started: string[] = [];
    const message: string[] = [];
    const wait = (name: string) => {
      const f = enqueue({ pid: name === "B" ? 2 : 3, cmd: name }, dir);
      return waitForSlot(f, { ...o, say: (m: string) => message.push(`${name}: ${m}`) }).then(() =>
        started.push(name),
      );
    };
    const b = wait("B");
    const c = wait("C");
    await new Promise((r) => setTimeout(r, 200));
    expect(started).toEqual([]);
    expect(message).toEqual(
      expect.arrayContaining([expect.stringMatching(/^B: sırada \(2\. sırada\)/)]),
    );
    // Ali sınırı yükseltir: A sürerken B ve C ikisi birden başlar (süreç yeniden açılmadan)
    writeFileSync(setting, JSON.stringify({ slot: 3, gpuSlot: 1 }));
    const t0 = Date.now();
    await Promise.all([b, c]);
    expect(started.sort()).toEqual(["B", "C"]);
    expect(Date.now() - t0).toBeLessThan(500); // bir-iki yoklama içinde
  });

  it("ayar dosyası yarım yazılmışken bekleyen düşmez, son okunan slotla sürer", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-canli-slot-"));
    const setting = join(dir, "nazik.json");
    writeFileSync(setting, JSON.stringify({ slot: 1 }));
    expect(configSlots(setting)).toEqual({ cpu: 1, gpu: 1, test: 1 });
    expect(configSlots(join(dir, "yok.json"))).toEqual({ cpu: 1, gpu: 1, test: 1 });
    writeFileSync(join(dir, "iki.json"), JSON.stringify({ slot: 2, testSlot: 2 }));
    expect(configSlots(join(dir, "iki.json"))).toEqual({ cpu: 2, gpu: 1, test: 2 });
    const o = { isAlive: async () => true, say: () => {}, intervalMs: 20, dir, odak: () => false };
    const slot = () => configSlots(setting);
    await waitForSlot(enqueue({ pid: 1, cmd: "a" }, dir), { ...o, slot });
    let started = false;
    const b = waitForSlot(enqueue({ pid: 2, cmd: "b" }, dir), { ...o, slot }).then(
      () => (started = true),
    );
    await new Promise((r) => setTimeout(r, 100));
    writeFileSync(setting, '{"slot": 2,'); // yazılırken okundu
    expect(() => configSlots(setting)).toThrow(/okunamadı/);
    await new Promise((r) => setTimeout(r, 150));
    expect(started).toBe(false); // hata yutuldu, slot 1 kaldı
    writeFileSync(setting, JSON.stringify({ slot: 2 }));
    await b;
    expect(started).toBe(true);
  });

  it("slotuBekleSync de slotu her yoklamada okur", () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-canli-slot-"));
    enqueue({ pid: 1, cmd: "uzun is", basladi: "t" }, dir);
    const b = enqueue({ pid: 2, cmd: "teslim", oncelik: 1 }, dir);
    let n = 0;
    const result = waitForSlotSync(b, {
      isAlive: () => true,
      say: () => {},
      intervalMs: 5,
      dir,
      odak: () => false,
      slot: () => (++n >= 3 ? 2 : 1),
      maxWaitMs: 5_000,
    });
    expect(result).toBe(true);
    expect(n).toBe(3);
  });

  it("slotuBekleSync: en geç süre dolunca damgalanır ve false döner", () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-engec-"));
    const a = enqueue({ pid: 1, cmd: "uzun render" }, dir);
    expect(waitForSlotSync(a, { isAlive: () => true, say: () => {}, dir })).toBe(true);
    const b = enqueue({ pid: 2, cmd: "teslim", oncelik: 1 }, dir);
    const message: string[] = [];
    const result = waitForSlotSync(b, {
      isAlive: () => true,
      say: (m: string) => message.push(m),
      intervalMs: 10,
      dir,
      maxWaitMs: 50,
    });
    expect(result).toBe(false);
    expect(message[0]).toMatch(/^sırada \(2\. sırada\) — çalışan: uzun render \(PID 1\)/);
    expect(JSON.parse(readFileSync(b, "utf8")).basladi).toBeTruthy();
  });
});

describe("slotu bırakan (boştaki) iş", () => {
  it("slot saymaz, sırada da görünmez: bekleyen hemen başlar; birakilanlar'da listelenir", () => {
    const queue = [g("dev", { basladi: "t1", birakti: "t2", tur: "render", askiya: true }), g("b")];
    expect(queueStatus(queue, 1).map((x: { dosya: string }) => x.dosya)).toEqual(["b"]);
    expect(slotDecision(queue, "b", 1)).toEqual({ basla: true });
    expect(releasedEntries(queue).map((x: { dosya: string }) => x.dosya)).toEqual(["dev"]);
    // bıraktıktan sonra başlayan iş çalışıyor, arkasındaki bekler
    const later = [queue[0], g("b", { basladi: "t3" }), g("c")];
    expect(slotDecision(later, "c", 1)).toMatchObject({ basla: false, yer: 2 });
  });

  it("öne alma bırakan render'ı duraklatmaz; geri alan iş (birakti silindi) yeniden slot sayar", () => {
    const r = g("r", { basladi: "t1", birakti: "t2", tur: "render", askiya: true });
    expect(toPause([r, g("t", { tur: "test" })], 1).size).toBe(0);
    expect(slotDecision([r, g("t", { tur: "test" })], "t", 1)).toEqual({ basla: true });
    const reclaimed = { ...r, birakti: undefined };
    expect(slotDecision([reclaimed, g("x")], "x", 1)).toMatchObject({ basla: false, yer: 2 });
  });
});

describe("öne alma: test render'ı duraklatır", () => {
  const render = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { tur: "render", askiya: true, basladi: "2026-10-30T10:00:00Z", ...patch });
  const delivery = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { cmd: "calisma teslim: sistem x", oncelik: 1, ...patch });
  const places = (s: Set<string>) => [...s].sort();

  it("render çalışırken teslim girişi: render duraklatılacak, onay gelene kadar test sık yoklar", () => {
    const queue = [render("r"), delivery("t")];
    expect(places(toPause(queue, 1))).toEqual(["r"]);
    const k = slotDecision(queue, "t", 1);
    expect(k).toMatchObject({ basla: false, yer: 2 });
    expect(k.preempt.map((x: { dosya: string }) => x.dosya)).toEqual(["r"]);
    // render duraklattığını yazınca test başlar
    const later = [render("r", { duraklatildi: "t" }), delivery("t")];
    const k2 = slotDecision(later, "t", 1);
    expect(k2.basla).toBe(true);
    expect(k2.preempted.map((x: { dosya: string }) => x.dosya)).toEqual(["r"]);
  });

  it("tam test ve typecheck (tur: test) de öne alır; render dışı bekleyen öne almaz", () => {
    expect(
      slotDecision([render("r", { duraklatildi: "t" }), g("t", { tur: "test" })], "t", 1).basla,
    ).toBe(true);
    const queue = [render("r", { duraklatildi: "t" }), g("b")];
    expect(toPause(queue, 1).size).toBe(0);
    expect(slotDecision(queue, "b", 1)).toMatchObject({ basla: false, yer: 2 });
  });

  it("askıya alınamayan iş (askiya yok, askiyaHata, eski sürüm) öne alınmaz: test eskisi gibi bekler", () => {
    for (const worker of [
      g("r", { tur: "render", basladi: "t" }), // Remotion vb.: sahibi askiya yazmadı
      render("r", { askiyaHata: "PID 5 askıya alınamadı" }),
      { dosya: "r", pid: 1 }, // eski sürüm
    ]) {
      const queue = [worker, delivery("t")];
      expect(toPause(queue, 1).size).toBe(0);
      const k = slotDecision(queue, "t", 1);
      expect(k).toMatchObject({ basla: false, yer: 2 });
      expect(k.preempt).toBeUndefined();
    }
  });

  it("render askıdayken: bekleyen render başlamaz, ikinci test birinciyi bekler, render testler bitene dek askıda", () => {
    const r = render("r", { duraklatildi: "t" });
    const queue = [
      r,
      g("r2", { tur: "render", askiya: true }),
      delivery("t1", { basladi: "t" }),
      delivery("t2"),
    ];
    expect(slotDecision(queue, "r2", 1)).toMatchObject({ basla: false });
    expect(slotDecision(queue, "t2", 1)).toMatchObject({ basla: false });
    expect(places(toPause(queue, 1))).toEqual(["r"]);
    // t1 bitti: t2 başlar, render hâlâ askıda
    const later = queue.filter((x) => x.dosya !== "t1");
    expect(slotDecision(later, "t2", 1).basla).toBe(true);
    expect(places(toPause(later, 1))).toEqual(["r"]);
    // testler bitti: render sürer
    expect(toPause([r, queue[1]], 1).size).toBe(0);
  });

  it("boş slot varsa (slot 2) test render'ı durdurmadan başlar; dolu iki render'dan son başlayan durur", () => {
    expect(toPause([render("r"), delivery("t")], 2).size).toBe(0);
    expect(slotDecision([render("r"), delivery("t")], "t", 2).basla).toBe(true);
    const two = [
      render("eski", { basladi: "2026-10-30T09:00:00Z" }),
      render("yeni"),
      delivery("t"),
    ];
    expect(places(toPause(two, 2))).toEqual(["yeni"]);
  });

  it("girisGuncelle alan ekler ve undefined alanı siler", () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-guncelle-"));
    const f = enqueue({ pid: 1, cmd: "cad calistir x.py", tur: "render", askiya: true }, dir);
    updateEntry(f, { duraklatildi: "t", duraklatan: "calisma teslim" });
    expect(JSON.parse(readFileSync(f, "utf8"))).toMatchObject({ duraklatildi: "t", askiya: true });
    updateEntry(f, { duraklatildi: undefined, duraklatan: undefined });
    expect(JSON.parse(readFileSync(f, "utf8")).duraklatildi).toBeUndefined();
    expect(isTest({ cmd: "calisma teslim: sistem x" })).toBe(true);
    expect(canSuspend({ tur: "render", askiya: true })).toBe(true);
  });
});

describe("odak modu ve Ali'nin işi", () => {
  const render = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { tur: "render", askiya: true, basladi: "2026-11-02T10:00:00Z", ...patch });
  const build = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { cmd: "npm run build", basladi: "2026-11-02T10:00:00Z", ...patch });
  const delivery = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { cmd: "calisma teslim: sistem x", oncelik: 1, ...patch });
  const ali = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { cmd: "npm run test:f5", sahip: "kullanici", oncelik: 2, ...patch });
  const places = (s: Set<string>) => [...s].sort();

  it("odak açıkken yeni ağır iş başlamaz (boş slot olsa da; teslim kontrolü dahil), Ali'nin işi başlar", () => {
    for (const pending of [
      g("b"),
      delivery("b"),
      g("b", { tur: "test" }),
      render("b", { basladi: undefined }),
    ])
      expect(slotDecision([pending], "b", 1, true)).toMatchObject({ basla: false, odak: true });
    expect(slotDecision([ali("m")], "m", 1, true)).toEqual({ basla: true });
    // odak kapanınca aynı giriş başlar
    expect(slotDecision([g("b")], "b", 1, false)).toEqual({ basla: true });
  });

  it("odak açıkken askıya alınabilen render duraklar; odak kapanınca (test yoksa) sürer", () => {
    const queue = [render("r")];
    expect(places(toPause(queue, 1, true))).toEqual(["r"]);
    expect(toPause(queue, 1, false).size).toBe(0);
    // iki slotta ikisi de durur (odak: makine boş kalsın)
    expect(places(toPause([render("r1"), render("r2")], 2, true))).toEqual(["r1", "r2"]);
  });

  it("odakta askıya alınamayan iş (build, çalışan test, Remotion) durdurulmaz, biter; arkasından yenisi başlamaz", () => {
    const queue = [build("b"), g("r", { tur: "render", basladi: "t" }), g("yeni")];
    expect(toPause(queue, 2, true).size).toBe(0);
    expect(slotDecision(queue, "b", 2, true)).toEqual({ basla: true }); // çalışan sürer
    expect(slotDecision(queue, "yeni", 2, true)).toMatchObject({ basla: false, odak: true });
    expect(slotDecision([g("yeni")], "yeni", 2, true)).toMatchObject({ basla: false, odak: true });
  });

  it("Ali'nin işi build bitene kadar bekler (öne alma yok), bitince başlar", () => {
    for (const focus of [true, false]) {
      const queue = [build("b"), ali("m")];
      const k = slotDecision(queue, "m", 1, focus);
      expect(k).toMatchObject({ basla: false, yer: 2 });
      expect(k.preempt).toBeUndefined();
      expect(slotDecision([ali("m")], "m", 1, focus)).toEqual({ basla: true });
    }
  });

  it("Ali'nin işi teslim kontrolünün önüne geçer ve render'ı duraklatır (odak kapalıyken de)", () => {
    const queue = [render("r"), delivery("t"), ali("m")];
    const d = queueStatus(queue, 1);
    expect(d.map((x: { dosya: string }) => x.dosya)).toEqual(["r", "m", "t"]);
    expect(places(toPause(queue, 1))).toEqual(["r"]);
    const k = slotDecision(queue, "m", 1);
    expect(k.basla).toBe(false);
    expect(k.preempt.map((x: { dosya: string }) => x.dosya)).toEqual(["r"]);
    // render duraklattı: Ali başlar, teslim onun arkasında bekler
    const later = [render("r", { duraklatildi: "t" }), delivery("t"), ali("m")];
    expect(slotDecision(later, "m", 1).basla).toBe(true);
    const started = [render("r", { duraklatildi: "t" }), delivery("t"), ali("m", { basladi: "t" })];
    expect(slotDecision(started, "t", 1)).toMatchObject({ basla: false });
    // Ali'nin render'ı (askıya uygun olsa da) duraklatılmaz
    expect(canSuspend(render("x", { sahip: "kullanici" }))).toBe(false);
    expect(toPause([render("x", { sahip: "kullanici" })], 1, true).size).toBe(0);
  });

  it("slotuBekleSync: odak açıkken en geç süre işlemez; odak kapanınca süre yeniden sayılır", () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-odak-engec-"));
    const b = enqueue({ pid: 2, cmd: "calisma teslim: sistem x", oncelik: 1 }, dir);
    const message: string[] = [];
    let type = 0;
    // ilk 8 yoklama odak açık (≥ 8×10 ms > enGecMs 30 ms), sonra kapalı → slot boş: başlar
    const result = waitForSlotSync(b, {
      isAlive: () => true,
      say: (m: string) => message.push(m),
      intervalMs: 10,
      dir,
      maxWaitMs: 30,
      odak: () => ++type <= 8,
    });
    expect(result).toBe(true); // süre dolup damgalanmadı: gerçekten sıra geldi
    expect(message[0]).toMatch(/^bekliyor — odak modu açık \(Ali test ediyor\)/);
    expect(message.at(-1)).toBe("sıra geldi, başlıyor");
  });

  it("odak süresi dolunca bekleyen iş kendiliğinden başlar (gerçek odak dosyası)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nazik-odak-doldu-"));
    const f = enqueue({ pid: 3, cmd: "npm run build" }, dir);
    // 30 dk'lık odağın son anı: 400 ms kaldı
    openFocus(30, { now: Date.now() - 30 * 60_000 + 400 });
    const message: string[] = [];
    const start = Date.now();
    await waitForSlot(f, {
      isAlive: async () => true,
      say: (m: string) => message.push(m),
      intervalMs: 50,
      dir,
    });
    expect(Date.now() - start).toBeGreaterThanOrEqual(300);
    expect(message[0]).toMatch(/odak modu açık/);
    expect(message.at(-1)).toBe("sıra geldi, başlıyor");
  });

  it("kayıt alanları: okunur etiket, proje, rol", () => {
    expect(
      readableLabel(
        "sh -c npx electron-vite build && cd ../web && node scripts/_ilk-kullanici-electron.ts",
      ),
    ).toBe("npx electron-vite build");
    expect(
      readableLabel(
        "cad calistir C:/workspace/.calisma/calisan5/video-deposu/blender/icini-gor/motor.py -- C:/x C:/y --denetim",
      ),
    ).toBe("cad calistir motor.py");
    expect(readableLabel("node scripts/_ilk-kullanici.ts")).toBe("node _ilk-kullanici.ts");
    expect(readableLabel(String.raw`C:\nodejs\node.exe "C:\x\a.js"`)).toBe("node.exe a.js");
    expect(projectName(String.raw`C:\Workspace\.calisma\calisan5\video-deposu\blender`)).toBe(
      "video-deposu",
    );
    expect(projectName(String.raw`C:\Workspace\projeler\cad-projesi\web`)).toBe("cad-projesi");
    expect(projectName(String.raw`C:\Workspace\sistem\apps\web`)).toBe("sistem");
    expect(projectName(String.raw`C:\Users\x`)).toBeUndefined();
    expect(roleName("calisan3", String.raw`C:\x`)).toBe("calisan3");
    expect(roleName(undefined, String.raw`C:\Workspace\.calisma\calisan5\video-deposu`)).toBe(
      "calisan5",
    );
    expect(roleName(undefined, String.raw`C:\x`)).toBeUndefined();
  });
});

describe("izlenecek başlatanlar (sahipsiz iş)", () => {
  const chain = [
    { pid: 10, cmd: "node C:/sistem/packages/nazik/cli.mjs calistir -- npm test" },
    {
      pid: 11,
      cmd: '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" -c "nazik calistir -- npm test"',
    },
    { pid: 12, cmd: '"C:\\Program Files\\Git\\bin\\bash.exe" -c "source x && eval npm"' },
    {
      pid: 13,
      cmd: "C:\\sistem\\node_modules\\@anthropic-ai\\claude-agent-sdk-win32-x64\\claude.exe --name calisan2",
    },
    { pid: 14, cmd: "node terminaller.ts" },
  ];
  const start = { "10": 5000, "11": 4000, "12": 3000, "13": 1000, "14": 500 };

  it("üst kabuk ve en yakın Claude Code oturumu izlenir; daha yukarısı izlenmez", () => {
    expect(toWatch(chain, start)).toEqual([11, 12, 13]);
    expect(toWatch(chain, null)).toEqual([11, 12]); // --bagimsiz: oturum izlenmez
  });

  it("node …/@anthropic-ai/claude-code/cli.js da oturum sayılır; komut metninde geçen 'claude' sayılmaz", () => {
    const z = [
      chain[0],
      { pid: 21, cmd: 'bash -c "cat ~/.claude/x; echo claude"' },
      { pid: 22, cmd: "node C:/npm/node_modules/@anthropic-ai/claude-code/cli.js --resume" },
    ];
    expect(toWatch(z, { "10": 3, "21": 2, "22": 1 })).toEqual([21, 22]);
  });

  it("PID yeniden kullanımı: atadan sonra başlamış 'ata' oturum sayılmaz", () => {
    expect(toWatch(chain, { ...start, "13": 9000 })).toEqual([11, 12]);
  });
});

describe("GPU havuzu: render CPU işleriyle aynı slotu paylaşmaz", () => {
  const gpuRender = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { tur: "render", havuz: "gpu", askiya: true, cmd: "cad calistir motor.py", ...patch });
  const test = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { tur: "test", cmd: "npx vitest run", ...patch });
  const build = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { cmd: "npm run build", ...patch });
  const ali = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { cmd: "npm run build", sahip: "kullanici", oncelik: 2, ...patch });
  const places = (s: Set<string>) => [...s].sort();

  it("havuzu ve slotlar: havuzsuz (eski) giriş CPU; sayı CPU slotudur, GPU 1", () => {
    expect(poolOf({})).toBe("cpu");
    expect(poolOf({ havuz: "gpu" })).toBe("gpu");
    expect(slots(2)).toEqual({ cpu: 2, gpu: 1, test: 1 });
    expect(slots({ gpu: 2 })).toEqual({ cpu: 1, gpu: 2, test: 1 });
    expect(slots({ cpu: 0, gpu: "x" } as never)).toEqual({ cpu: 1, gpu: 1, test: 1 });
  });

  it("CPU testi çalışırken gelen GPU render'ı beklemeden başlar; test de render'ı beklemez", () => {
    const queue = [test("t", { basladi: "a" }), gpuRender("r")];
    expect(slotDecision(queue, "r", 1)).toEqual({ basla: true });
    const reverse = [gpuRender("r", { basladi: "a" }), build("b"), test("t")];
    expect(slotDecision(reverse, "b", 1)).toEqual({ basla: true });
    // test GPU render'ını duraklatmaz (ayrı havuz; slotu istemiyor)
    expect(toPause(reverse, 1).size).toBe(0);
    const d = queueStatus([test("t", { basladi: "a" }), gpuRender("r", { basladi: "b" })], 1);
    expect(d.map((x: { calisiyor: boolean }) => x.calisiyor)).toEqual([true, true]);
  });

  it("iki GPU işi birbirini bekler; CPU sırası GPU girişini saymaz (yer kendi havuzunda)", () => {
    const queue = [
      gpuRender("r1", { basladi: "a" }),
      build("b", { basladi: "a" }),
      gpuRender("r2"),
      build("c"),
    ];
    expect(slotDecision(queue, "r2", 1)).toMatchObject({ basla: false, yer: 2 });
    expect(slotDecision(queue, "c", 1)).toMatchObject({ basla: false, yer: 2 });
    const k = slotDecision(queue, "r2", 1);
    expect(k.runningJobs.map((x: { dosya: string }) => x.dosya)).toEqual(["r1"]);
    // gpuSlot 2: ikinci render de başlar
    expect(slotDecision(queue, "r2", { cpu: 1, gpu: 2 })).toEqual({ basla: true });
  });

  it("GPU testi (--gpu) GPU render'ını öne alır ve duraklatır; CPU testi almaz", () => {
    const gpuTest = test("gt", { havuz: "gpu" });
    const queue = [gpuRender("r", { basladi: "a" }), gpuTest];
    expect(places(toPause(queue, 1))).toEqual(["r"]);
    expect(slotDecision(queue, "gt", 1)).toMatchObject({ basla: false, preempt: [{ dosya: "r" }] });
  });

  it("Ali'nin CPU işi GPU render'ını da duraklatır (CPU'da build'i bekler); odak iki havuzda da duraklatır", () => {
    const queue = [gpuRender("r", { basladi: "a" }), build("b", { basladi: "a" }), ali("m")];
    expect(places(toPause(queue, 1))).toEqual(["r"]);
    expect(slotDecision(queue, "m", 1)).toMatchObject({ basla: false });
    // CPU slotu boşsa Ali hemen başlar; render'ı render sahibi duraklatır
    expect(slotDecision([gpuRender("r", { basladi: "a" }), ali("m")], "m", 1)).toEqual({
      basla: true,
    });
    // GPU testi, Ali'nin duraklattığı render'ı beklemez
    const gt = g("gt", { tur: "test", havuz: "gpu" });
    const pausedPids = [
      gpuRender("r", { basladi: "a", duraklatildi: "x" }),
      ali("m", { basladi: "a" }),
      gt,
    ];
    expect(slotDecision(pausedPids, "gt", 1)).toMatchObject({ basla: true });
    const focus = [
      gpuRender("r", { basladi: "a" }),
      g("f", { tur: "render", askiya: true, basladi: "a" }),
    ];
    expect(places(toPause(focus, 1, true))).toEqual(["f", "r"]);
    expect(slotDecision([gpuRender("r2")], "r2", 1, true)).toMatchObject({
      basla: false,
      odak: true,
    });
  });
});

describe("son an koruması (render'ı test en çok ~5 dk duraklatır)", () => {
  const NOW = Date.parse("2026-11-05T08:00:00+03:00");
  const iso = (ms: number) => new Date(ms).toISOString();
  const render = (file: string, patch: Record<string, unknown> = {}) =>
    g(file, { tur: "render", askiya: true, basladi: "2026-11-05T04:00:00Z", ...patch });
  const delivery = (file: string) => g(file, { cmd: "calisma teslim: sistem x", oncelik: 1 });
  const ali = (file: string) => g(file, { cmd: "npm run build", sahip: "kullanici", oncelik: 2 });
  const near = iso(NOW + 4 * 3600_000); // yayın günü 12:00: 4 saat kaldı
  const remote = iso(NOW + 7 * 3600_000);

  it("testDuraklatmaMs: birikmiş + süren test duraklatması (Ali/odak duraklatması sayılmaz)", () => {
    expect(testPauseTotalMs({ testDurakMs: 60_000 }, NOW)).toBe(60_000);
    const ongoing = { testDurakMs: 60_000, duraklatildi: iso(NOW - 30_000), durakTuru: "test" };
    expect(testPauseTotalMs(ongoing, NOW)).toBe(90_000);
    expect(testPauseTotalMs({ ...ongoing, durakTuru: "kullanici" }, NOW)).toBe(60_000);
  });

  it("son ana 6 saatten az kaldı: test pay dolana dek (5 dk) duraklatır, sonra duraklatamaz ve bekler", () => {
    const hasShare = [render("r", { sonAn: near, testDurakMs: 4 * 60_000 }), delivery("t")];
    expect(deadlineProtection(hasShare[0], NOW)).toBe(false);
    expect([...toPause(hasShare, 1, false, NOW)]).toEqual(["r"]);
    const filled = [render("r", { sonAn: near, testDurakMs: 5 * 60_000 }), delivery("t")];
    expect(deadlineProtection(filled[0], NOW)).toBe(true);
    expect(toPause(filled, 1, false, NOW).size).toBe(0);
    expect(slotDecision(filled, "t", 1, false, NOW)).toMatchObject({ basla: false, yer: 2 });
    expect(slotDecision(filled, "t", 1, false, NOW).preempt).toBeUndefined();
    // süren duraklatma payı aşınca render sürdürülür (duraklatılacaklardan düşer)
    const ongoing = [
      render("r", {
        sonAn: near,
        testDurakMs: 4 * 60_000,
        duraklatildi: iso(NOW - 61_000),
        durakTuru: "test",
      }),
      delivery("t"),
    ];
    expect(toPause(ongoing, 1, false, NOW).size).toBe(0);
  });

  it("son ana 6 saatten çok varsa ya da son an yoksa eski davranış: test her zaman duraklatır", () => {
    for (const patch of [{ sonAn: remote }, {}])
      expect([
        ...toPause(
          [render("r", { ...patch, testDurakMs: 3600_000 }), delivery("t")],
          1,
          false,
          NOW,
        ),
      ]).toEqual(["r"]);
  });

  it("Ali'nin işi ve odak modu son an korumasına bağlı değil", () => {
    const r = render("r", { sonAn: near, testDurakMs: 10 * 60_000 });
    expect([...toPause([r, ali("m")], 1, false, NOW)]).toEqual(["r"]);
    expect([...toPause([r], 1, true, NOW)]).toEqual(["r"]);
  });
});
