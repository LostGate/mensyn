import { describe, expect, it } from "vitest";
import {
  intervalText,
  courseCompute,
  shortText,
  type CourseInput,
  type CourseTask,
  durationText,
} from "./is-gidisati";

const MINUTES = 60_000;
const NOW = Date.parse("2026-11-30T12:00:00Z");

function task(o: Partial<CourseTask> & { no: number; role: string }): CourseTask {
  return {
    project: "workspace",
    topic: `iş ${o.no}`,
    repo: "sistem",
    status: "calisiyor",
    givenAt: NOW - 30 * MINUTES,
    updatedAt: NOW - MINUTES,
    interimStatus: null,
    ...o,
  };
}

/** Bitmiş geçmiş işler (süre dk). */
function history(durations: number[], project = "workspace"): CourseTask[] {
  return durations.map((d, i) =>
    task({
      no: 100 + i,
      role: "calisan9",
      project: project,
      status: "teslim",
      givenAt: NOW - 10 * 24 * 60 * MINUTES,
      updatedAt: NOW - 10 * 24 * 60 * MINUTES + d * MINUTES,
    }),
  );
}

const input = (o: Partial<CourseInput>): CourseInput => ({
  tasks: [],
  members: {},
  agir: [],
  calisma: () => null,
  now: NOW,
  ...o,
});

describe("gidisatHesapla", () => {
  it("yalnız açık işleri, rol başına en son açık işi alır", () => {
    const o = courseCompute(
      input({
        tasks: [
          task({ no: 1, role: "calisan1", givenAt: NOW - 60 * MINUTES }),
          task({ no: 2, role: "calisan1", givenAt: NOW - 10 * MINUTES }),
          task({ no: 3, role: "calisan2", status: "teslim" }),
        ],
      }),
    );
    // süren önce, teslim edilen (kontrol bekleyen) sonra; açık eski kayıt (#1) gösterilmez
    expect(o.tasks.map((i) => [i.no, i.done])).toEqual([
      [2, false],
      [3, true],
    ]);
    expect(o.ongoing).toBe(1);
  });

  it("yapılacaklar listesinden adım x/y ve hızdan aralık tahmini", () => {
    const o = courseCompute(
      input({
        tasks: [task({ no: 1, role: "calisan1", givenAt: NOW - 30 * MINUTES })],
        members: {
          calisan1: {
            open: true,
            running: true,
            todo: {
              complete: 3,
              total: 5,
              ongoing: "Testleri yazıyor",
              time: new Date(NOW - 5 * MINUTES).toISOString(),
            },
          },
        },
      }),
    );
    const g = o.tasks[0]!;
    expect(g.asama).toEqual({ complete: 3, total: 5, name: "Testleri yazıyor" });
    expect(g.simdi).toBe("Testleri yazıyor");
    // 30 dk / 3 adım = 10 dk/adım × 2 kalan = 20 dk → 12–32 dk
    expect(g.tahmin).toMatchObject({ altMs: 12 * MINUTES, ustMs: 32 * MINUTES });
    expect(g.tahmin!.dayanak).toContain("3/5");
    expect(o.enGec).toEqual({ altMs: 12 * MINUTES, ustMs: 32 * MINUTES });
  });

  it("işten önce yazılmış eski liste sayılmaz", () => {
    const o = courseCompute(
      input({
        tasks: [task({ no: 1, role: "calisan1", givenAt: NOW - 10 * MINUTES })],
        members: {
          calisan1: {
            open: true,
            running: true,
            todo: { complete: 4, total: 4, time: new Date(NOW - 60 * MINUTES).toISOString() },
          },
        },
      }),
    );
    expect(o.tasks[0]!.asama).toBeNull();
    expect(o.tasks[0]!.tahmin).toBeNull();
  });

  it("dayanak yoksa sayı uydurmaz", () => {
    const o = courseCompute(input({ tasks: [task({ no: 1, role: "calisan1" })] }));
    expect(o.tasks[0]!.tahmin).toBeNull();
    expect(o.tasks[0]!.tahminYok).toMatch(/dayanak yok/);
    expect(o.enGec).toBeNull();
  });

  it("geçmiş işlerin çeyrekliklerinden kalan aralık; aşıldıysa tahmin yok", () => {
    const all = [...history([20, 40, 60, 80, 100])];
    const fresh = courseCompute(
      input({ tasks: [...all, task({ no: 1, role: "calisan1", givenAt: NOW - 10 * MINUTES })] }),
    );
    // p25 = 40, p75 = 80 → 30–70 dk
    expect(fresh.tasks[0]!.tahmin).toMatchObject({ altMs: 30 * MINUTES, ustMs: 70 * MINUTES });
    expect(fresh.tasks[0]!.tahmin!.dayanak).toContain("benzer 5 proje işinin");
    const long = courseCompute(
      input({ tasks: [...all, task({ no: 1, role: "calisan1", givenAt: NOW - 90 * MINUTES })] }),
    );
    expect(long.tasks[0]!.tahmin).toBeNull();
    expect(long.tasks[0]!.tahminYok).toMatch(/uzun sürüyor/);
  });

  it("süren ağır işin kalan süresi alt sınırdır ve kapatınca kesilir", () => {
    const o = courseCompute(
      input({
        tasks: [task({ no: 1, role: "calisan1" })],
        members: { calisan1: { open: true, running: true } },
        agir: [{ role: "calisan1", label: "blender render", sirada: false, kalanMs: 25 * MINUTES }],
      }),
    );
    const g = o.tasks[0]!;
    expect(g.tahmin).toMatchObject({ altMs: 25 * MINUTES, enAz: true });
    expect(intervalText(g.tahmin!)).toBe("en az 25 dk");
    expect(o.enGec).toBeNull();
    expect(g.kapat.status).toBe("yarida");
    expect(g.kapat.items.join(" ")).toContain("blender render");
    expect(g.kapat.items).toContain("work turn is cut short");
    expect(g.kapat.surer).toBe(true);
    expect(o.guvenli).toBe(false);
    expect(o.sahipsizAgir).toEqual([]);
  });

  it("boştaki işte commit'lenmemiş değişiklik dikkat; açılınca kendiliğinden sürmez", () => {
    const o = courseCompute(
      input({
        tasks: [
          task({ no: 1, role: "calisan1", status: "bekliyor", interimStatus: "Hangi renk?" }),
        ],
        members: { calisan1: { open: true, running: false } },
        calisma: () => ({ degisik: 2, ileride: 1 }),
      }),
    );
    const g = o.tasks[0]!;
    expect(g.kapat).toEqual({
      status: "dikkat",
      items: ["2 dosya kaydedilmemiş"],
      surer: false,
    });
    expect(g.simdi).toBe("Soru: Hangi renk?");
    expect(g.tahminYok).toBe("cevap bekliyor");
  });

  it("boştaki temiz iş güvenli; işe bağlı olmayan ağır iş ayrıca listelenir", () => {
    const o = courseCompute(
      input({
        tasks: [task({ no: 1, role: "calisan1", status: "verildi" })],
        members: { calisan1: { open: true, running: false } },
        calisma: () => ({ degisik: 0, ileride: 0 }),
        agir: [{ label: "npm run build", sirada: false }],
      }),
    );
    expect(o.tasks[0]!.kapat.status).toBe("guvenli");
    expect(o.sahipsizAgir).toHaveLength(1);
    expect(o.guvenli).toBe(false);
  });
});

describe("dürüstlük sınırları", () => {
  it("geçmiş aralığı çok genişse sayı vermez, aralığı nedende söyler", () => {
    const all = history([5, 10, 300, 400, 420]);
    const o = courseCompute(
      input({ tasks: [...all, task({ no: 1, role: "calisan1", givenAt: NOW - 2 * MINUTES })] }),
    );
    expect(o.tasks[0]!.tahmin).toBeNull();
    expect(o.tasks[0]!.tahminYok).toMatch(/aralık çok geniş/);
  });

  it("onaylanan ve gece bekleyen işler geçmişe katılmaz", () => {
    const all = [
      ...history([20, 20, 20]),
      ...history([20, 20], "workspace").map((k) => ({ ...k, status: "onay" as const })),
      ...history([20 * 60]),
    ];
    const o = courseCompute(input({ tasks: [...all, task({ no: 1, role: "calisan1" })] }));
    expect(o.tasks[0]!.tahmin).toBeNull();
  });

  it("uzun ara durumdan ilk cümle, kısaltılmış", () => {
    expect(shortText("Envanter bitti: 64 ekran. Sırada telefon.")).toBe(
      "Envanter bitti: 64 ekran.",
    );
    expect(shortText("x".repeat(200))!.length).toBe(90);
    expect(shortText("  ")).toBeNull();
  });
});

describe("süre metinleri", () => {
  it("dakika ve saat", () => {
    expect(durationText(12 * MINUTES)).toBe("12 dk");
    expect(durationText(65 * MINUTES)).toBe("1 sa 5 dk");
    expect(intervalText({ altMs: 10 * MINUTES, ustMs: 20 * MINUTES })).toBe("10–20 dk");
    expect(intervalText({ altMs: 20 * MINUTES, ustMs: 20 * MINUTES })).toBe("~20 dk");
    expect(intervalText({ altMs: 50 * MINUTES, ustMs: 90 * MINUTES })).toBe("50 dk – 1 sa 30 dk");
  });
});

// Gerçek durumlar (2026-11-30, #107): işini bitiren üyenin satırı "sürüyor" görünüyordu.
describe("biten iş: bitti, kontrol bekliyor", () => {
  const idle = { open: true, running: false };
  const delivered = (o: Partial<CourseTask> = {}) =>
    task({
      no: 5,
      role: "calisan4",
      status: "teslim",
      givenAt: NOW - 300 * MINUTES,
      updatedAt: NOW - 240 * MINUTES,
      deliveredAt: NOW - 240 * MINUTES,
      result: "Bitti: rapor v3",
      ...o,
    });

  it("teslim etti, üye boşta: bitti; süre teslim anında durur; tahmin ve kapatma uyarısı yok", () => {
    const o = courseCompute(
      input({
        tasks: [delivered()],
        members: { calisan4: idle },
        calisma: () => ({ degisik: 0, ileride: 3 }),
      }),
    );
    expect(o.tasks[0]).toMatchObject({ no: 5, done: true, sureMs: 60 * MINUTES, tahmin: null });
    expect(o.tasks[0]!.kapat.status).toBe("guvenli");
    expect(o).toMatchObject({ ongoing: 0, guvenli: true, enGec: null });
  });

  it("eski defter: teslimden sonra [devam] ile 'verildi'ye dönmüş, çalışan boşta → bitti", () => {
    const old = delivered({ status: "verildi", updatedAt: NOW - 10 * MINUTES });
    delete old.deliveredAt;
    const o = courseCompute(
      input({
        tasks: [old],
        members: { calisan4: idle },
      }),
    );
    // teslim anı bilinmiyor: son değişiklik anında durur, akmaz
    expect(o.tasks[0]).toMatchObject({ done: true, sureMs: 290 * MINUTES });
    expect(o.ongoing).toBe(0);
  });

  it("teslimden sonra ara durum yazdıysa (revize) ya da üye çalışıyorsa / ağır işi varsa sürüyor", () => {
    const revise = courseCompute(
      input({ tasks: [delivered({ status: "calisiyor" })], members: { calisan4: idle } }),
    );
    expect(revise.tasks[0]!.done).toBe(false);
    const inRound = courseCompute(
      input({ tasks: [delivered()], members: { calisan4: { open: true, running: true } } }),
    );
    expect(inRound.tasks[0]).toMatchObject({ done: false });
    expect(inRound.guvenli).toBe(false);
    const heavy = courseCompute(
      input({
        tasks: [delivered()],
        members: { calisan4: idle },
        agir: [{ role: "calisan4", label: "npm test", sirada: true }],
      }),
    );
    expect(heavy.tasks[0]!.done).toBe(false);
  });

  it("onaylanan iş listeden düşer; özet yalnız süren işleri sayar", () => {
    const o = courseCompute(
      input({
        tasks: [
          delivered({ status: "onay" }),
          delivered({ no: 6, role: "calisan5" }),
          task({ no: 7, role: "calisan1" }),
        ],
        members: {
          calisan4: idle,
          calisan5: idle,
          calisan1: { open: true, running: true },
        },
      }),
    );
    expect(o.tasks.map((i) => [i.no, i.done])).toEqual([
      [7, false],
      [6, true],
    ]);
    expect(o.ongoing).toBe(1);
  });
});

describe("adım listesi", () => {
  const empty = { agir: [], calisma: () => null, now: NOW };
  const items = [
    { text: "kendi maddesi", status: "bitti" as const },
    { text: "ikinci", status: "suruyor" as const },
  ];
  const member = {
    open: true,
    running: true,
    todo: {
      complete: 1,
      total: 2,
      ongoing: "ikinci",
      time: new Date(NOW - MINUTES).toISOString(),
      items: items,
    },
  };

  it("koordinatörün adımları varsa liste ve oran onlardan", () => {
    const steps = [
      { text: "incele", status: "bitti" as const },
      { text: "yaz", status: "suruyor" as const },
      { text: "test", status: "bekliyor" as const },
    ];
    const o = courseCompute({
      ...empty,
      tasks: [task({ no: 1, role: "calisan1", steps: steps, title: "Kısa başlık" })],
      members: { calisan1: member },
    });
    expect(o.tasks[0]!.steps).toEqual(steps);
    expect(o.tasks[0]!.asama).toEqual({ complete: 1, total: 3, name: "yaz" });
    expect(o.tasks[0]!.topic).toBe("Kısa başlık");
  });

  it("adım yazılmadıysa çalışanın bu işte tuttuğu liste; eski liste sayılmaz", () => {
    const o = courseCompute({
      ...empty,
      tasks: [task({ no: 1, role: "calisan1" })],
      members: { calisan1: member },
    });
    expect(o.tasks[0]!.steps).toEqual(items);
    const old = courseCompute({
      ...empty,
      tasks: [task({ no: 1, role: "calisan1" })],
      members: {
        calisan1: {
          ...member,
          todo: { ...member.todo, time: new Date(NOW - 90 * MINUTES).toISOString() },
        },
      },
    });
    expect(old.tasks[0]!.steps).toBeNull();
  });

  it("teslim edilen işte adımların hepsi bitti görünür", () => {
    const o = courseCompute({
      ...empty,
      tasks: [
        task({
          no: 1,
          role: "calisan1",
          status: "teslim",
          result: "Bitti: x",
          steps: [{ text: "a", status: "bitti" }],
        }),
      ],
      members: {},
    });
    expect(o.tasks[0]).toMatchObject({ done: true, steps: [{ text: "a", status: "bitti" }] });
  });
});
