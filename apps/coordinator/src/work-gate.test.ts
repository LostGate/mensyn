// Çalışma kapısı: soğuk açılışta arayüz açılmadan devam mesajı ve iş yok; arayüz açılınca bekleyen
// devam mesajları bir kez (birer birer) gider. Uygulama içi yeniden başlatmada kapı hemen açık.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WorkGate, GATE_STATUS, GATE_DELAY, writeGateRequest, type GateStatus } from "./work-gate";
import type { TaskRecord } from "./team/task-ledger";
import {
  CONTINUE_IDLE_MS,
  CONTINUE_FILE,
  CONTINUE_LIFETIME_MS,
  UpdateContinue,
} from "./update-resume";
import { CLOSING_CONTINUE_FILE, ClosingWatcher, isClosingBusy, serverIdentity } from "./shutdown";
import type { Logger } from "./logger";

const log = { info() {}, warn() {}, error() {} } as unknown as Logger;
const root = mkdtempSync(join(tmpdir(), "ws-kapi-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let counter = 0;
const folder = () => {
  const d = join(root, String(++counter));
  mkdirSync(d, { recursive: true });
  return d;
};

const is = (role: string, no: number): TaskRecord => ({
  no,
  role: role,
  coordinator: "koordinator-workspace",
  project: "workspace",
  topic: "kapi",
  repo: "sistem",
  status: "calisiyor",
  givenAt: no,
  updatedAt: no,
  result: null,
  interimStatus: null,
  handoverNote: null,
});

const empty = (id: string, t = 0) => ({ id, busy: false, open: true, lastOutputAt: t });
const busy = (id: string, t = 0) => ({ id, busy: true, open: true, lastOutputAt: t });

/** Bir koordinatör süreci: index.ts'teki bağlantının aynısı (kapı + kapanış bekçisi + iki devam). */
function coordinatorProcess(
  dir: string,
  pid: number,
  hour: { t: number },
  server: { pid: number; baslangic: string },
) {
  const teamLike = {
    bagli: true,
    sunucu: server as { pid: number; baslangic: string } | null,
    uyeler: [] as ReturnType<typeof empty>[],
    gelen: [] as [string, string, number][],
    snapshot() {
      return this.uyeler;
    },
    submit(id: string, text: string) {
      this.gelen.push([id, text, hour.t]);
      return true;
    },
  };
  const ledger: TaskRecord[] = [is("calisan3", 83), is("calisan6", 66)];
  const tasks = (id: string) => ledger.filter((k) => k.role === id);
  const gate = new WorkGate({
    stateDir: dir,
    sunucu: () => (teamLike.bagli && teamLike.sunucu ? serverIdentity(teamLike.sunucu) : null),
    baslangic: hour.t,
    now: () => hour.t,
    pid,
  });
  const watcher = new ClosingWatcher({
    stateDir: dir,
    ekip: teamLike,
    tasks: () => ledger,
    worktree: () => null,
    log,
    now: () => hour.t,
    pid,
  });
  const closingContinue = new UpdateContinue({
    dosya: join(dir, CLOSING_CONTINUE_FILE),
    ekip: teamLike,
    tasks: tasks,
    log,
    now: () => hour.t,
    pid,
    isBusy: isClosingBusy,
    lifespanStart: () => gate.openingAni,
    perTick: 1,
  });
  const updateContinue = new UpdateContinue({
    dosya: join(dir, CONTINUE_FILE),
    ekip: teamLike,
    tasks: tasks,
    log,
    now: () => hour.t,
    pid,
    lifespanStart: () => gate.openingAni,
  });
  let queueRan = 0;
  let interrupted = 0;
  gate.onOpen(() => void interrupted++, GATE_DELAY.devam);
  /** index.ts tikleri: kapı 2 sn, kapanış 5 sn; kuyruk ve güncelleme devamı kapıya bağlı. */
  const tik = () => {
    gate.tick();
    watcher.tick();
    if (gate.acik(GATE_DELAY.devam)) {
      closingContinue.tick();
      updateContinue.tick();
    }
    if (gate.acik(GATE_DELAY.kuyruk)) queueRan++;
  };
  const sur = (ms: number, step = 5_000) => {
    for (let g = 0; g < ms; g += step) {
      tik();
      hour.t += step;
    }
  };
  return {
    ekip: teamLike,
    kapi: gate,
    guncellemeDevam: updateContinue,
    tik,
    sur,
    kuyruk: () => queueRan,
    interrupted: () => interrupted,
  };
}

const readStatus = (dir: string) =>
  JSON.parse(readFileSync(join(dir, GATE_STATUS), "utf8")) as GateStatus;

describe("CalismaKapisi", () => {
  it("soğuk açılış: arayüz açılmadan devam ve kuyruk yok; açılınca devam bir kez, birer birer", () => {
    const dir = folder();
    const hour = { t: 10_000_000 };
    // Önceki gün: arayüz açık, iki çalışan iş yapıyor.
    const dun = coordinatorProcess(dir, 1, hour, { pid: 100, baslangic: "A" });
    dun.ekip.uyeler = [busy("calisan3"), busy("calisan6"), empty("calisan1")];
    writeGateRequest(dir, "masaustu", hour.t);
    dun.sur(10_000);
    expect(dun.kapi.acik()).toBe(true);
    expect(readStatus(dir)).toMatchObject({ acik: true, sunucu: "100@A" });
    // Bilgisayar kapanır; ertesi sabah Görev Zamanlayıcı koordinatörü penceresiz açar (yeni sunucu).
    // Önceki günün damgası da durum dosyası da diskte durur.
    hour.t += 8 * 3_600_000;
    const today = coordinatorProcess(dir, 2, hour, { pid: 200, baslangic: "B" });
    today.ekip.uyeler = [
      empty("calisan3", hour.t),
      empty("calisan6", hour.t),
      empty("calisan1", hour.t),
    ];
    // Ali iki saat Workspace'i açmıyor: hiçbir mesaj, hiçbir kuyruk işi.
    today.sur(2 * 3_600_000);
    expect(today.ekip.gelen).toEqual([]);
    expect(today.kuyruk()).toBe(0);
    expect(today.interrupted()).toBe(0);
    expect(readStatus(dir)).toMatchObject({ acik: false, sunucu: "200@B" });
    // Devir kaydı kaybolmadı, yalnız bekliyor (ömrü kapı açılınca başlar).
    expect(existsSync(join(dir, CLOSING_CONTINUE_FILE))).toBe(true);
    // Ali pencereyi açar: arayüz damgası.
    writeGateRequest(dir, "masaustu", hour.t);
    const opening = hour.t;
    today.sur(CONTINUE_IDLE_MS + 60_000);
    expect(today.ekip.gelen.map(([id]) => id).sort()).toEqual(["calisan3", "calisan6"]);
    // Aynı tikte ikisi birden değil: aralarında en az bir tik.
    const [a, b] = today.ekip.gelen.map(([, , t]) => t);
    expect(Math.abs(a! - b!)).toBeGreaterThanOrEqual(5_000);
    expect(today.ekip.gelen.every(([, text]) => text.includes("[devam]"))).toBe(true);
    expect(today.interrupted()).toBe(1);
    expect(existsSync(join(dir, CLOSING_CONTINUE_FILE))).toBe(false);
    // Kuyruk devamdan sonra, gecikmesiyle başlar.
    expect(today.kuyruk()).toBeGreaterThan(0);
    expect(readStatus(dir)).toMatchObject({ acik: true, acildi: opening });
    // Tekrar gitmez.
    today.sur(5 * 60_000);
    expect(today.ekip.gelen).toHaveLength(2);
    expect(today.interrupted()).toBe(1);
    // İki saatlik benzetim (~1500 tik, her tikte durum dosyası): tek başına 15–25 sn, tam takımda
    // yük altında 60 sn'yi aşabiliyor (2026-12-04).
  }, 180_000);

  it("önceki oturumdan kalan damga ve açık durum yeni sunucuda kapıyı açmaz", () => {
    const dir = folder();
    const hour = { t: 5_000_000 };
    const dun = coordinatorProcess(dir, 1, hour, { pid: 100, baslangic: "A" });
    writeGateRequest(dir, "tarayici", hour.t);
    dun.sur(4_000, 2_000);
    expect(dun.kapi.acik()).toBe(true);
    // Hızlı yeniden başlatma (1 dk): damga taze ama bu süreçten önce yazıldı.
    hour.t += 60_000;
    const fresh = coordinatorProcess(dir, 2, hour, { pid: 101, baslangic: "A2" });
    fresh.sur(30 * 60_000);
    expect(fresh.kapi.acik()).toBe(false);
  });

  it("uygulama içi yeniden başlatma (aynı terminal sunucusu): kapı hemen açık, güncelleme devamı eskisi gibi", () => {
    const dir = folder();
    const hour = { t: 20_000_000 };
    const old = coordinatorProcess(dir, 1, hour, { pid: 300, baslangic: "C" });
    old.ekip.uyeler = [busy("calisan2"), empty("calisan4")];
    writeGateRequest(dir, "masaustu", hour.t);
    old.sur(6_000, 2_000);
    expect(old.kapi.acik()).toBe(true);
    // Canlı güncelleme: eski süreç işi süren üyeyi kaydeder ve kapanır; terminal sunucusu sürer.
    expect(old.guncellemeDevam.kaydet("abc1234").map((u) => u.id)).toEqual(["calisan2"]);
    hour.t += 20_000;
    const fresh = coordinatorProcess(dir, 2, hour, { pid: 300, baslangic: "C" });
    // İlk tikte henüz bağlı değil: kapı kapalı kalır ama önceki durum unutulmaz.
    fresh.ekip.bagli = false;
    fresh.tik();
    expect(fresh.kapi.acik()).toBe(false);
    fresh.ekip.bagli = true;
    fresh.ekip.uyeler = [empty("calisan2", hour.t), empty("calisan4", hour.t)];
    fresh.tik();
    expect(fresh.kapi.acik()).toBe(true);
    expect(readStatus(dir).neden).toBe("yeniden-baslatma");
    fresh.sur(CONTINUE_IDLE_MS + 10_000);
    expect(fresh.ekip.gelen.map(([id]) => id)).toEqual(["calisan2"]);
    expect(fresh.ekip.gelen[0]![1]).toContain("[devam] The update is finished");
  });

  it("açılma gecikmeleri: devam önce, kuyruk sonra, ağır işler en son", () => {
    const hour = { t: 0 };
    const gate = new WorkGate({
      stateDir: folder(),
      sunucu: () => "1@x",
      baslangic: 0,
      now: () => hour.t,
      pid: 9,
      zorla: "acik",
    });
    expect(gate.acik(GATE_DELAY.devam)).toBe(true);
    expect(gate.acik(GATE_DELAY.kuyruk)).toBe(false);
    hour.t = GATE_DELAY.kuyruk;
    expect(gate.acik(GATE_DELAY.kuyruk)).toBe(true);
    expect(gate.acik(GATE_DELAY.canli)).toBe(false);
    const g = Object.values(GATE_DELAY);
    expect(new Set(g.slice(1)).size).toBe(g.length - 1); // ikisi aynı anda başlamaz
  });

  it("kapı açılmadan bekleyen güncelleme devamı ömrünü kapı açılınca saymaya başlar", () => {
    const dir = folder();
    const hour = { t: 30_000_000 };
    const a = coordinatorProcess(dir, 1, hour, { pid: 1, baslangic: "D" });
    a.ekip.uyeler = [busy("calisan5")];
    a.guncellemeDevam.kaydet("def5678");
    hour.t += CONTINUE_LIFETIME_MS * 3;
    const b = coordinatorProcess(dir, 2, hour, { pid: 2, baslangic: "E" });
    b.ekip.uyeler = [empty("calisan5", 0)];
    b.sur(60_000);
    expect(b.ekip.gelen).toEqual([]);
    writeGateRequest(dir, "tarayici", hour.t);
    b.sur(30_000);
    expect(b.ekip.gelen.map(([id]) => id)).toEqual(["calisan5"]);
  });
});
