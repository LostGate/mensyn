import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { TeamAction } from "@workspace/db";
import type { TaskRecord } from "./team/task-ledger";
import { CONTINUE_IDLE_MS, UpdateContinue, type ContinueMember } from "./update-resume";
import {
  SNAPSHOT_FILE,
  SNAPSHOT_LIFETIME_MS,
  MARK_FILE,
  MARK_CANCEL_MS,
  CLOSING_CONTINUE_FILE,
  ClosingWatcher,
  WINDOWS_MARKER,
  generateSnapshot,
  closingDecision,
  closingMessage,
  isClosingBusy,
  coordinatorInfo,
  type Snapshot,
  type MemberInput,
} from "./shutdown";
import type { Logger } from "./logger";

const log = { info() {}, warn() {}, error() {} } as unknown as Logger;
const root = mkdtempSync(join(tmpdir(), "ws-kapanis-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let counter = 0;
const folder = () => {
  const d = join(root, String(++counter));
  mkdirSync(d, { recursive: true });
  return d;
};

const is = (role: string, no: number, status: TaskRecord["status"] = "calisiyor"): TaskRecord => ({
  no,
  role: role,
  coordinator: "koordinator-workspace",
  project: "workspace",
  topic: "kapanis",
  repo: "sistem",
  status: status,
  givenAt: no,
  updatedAt: no,
  result: null,
  interimStatus: null,
  handoverNote: null,
});

describe("anlikUret", () => {
  it("çalışan (izin/soru bekleyen dahil) ve boştaki üyeyi, açık işi ve worktree'yi yazar", () => {
    const a = generateSnapshot({
      uyeler: [
        { id: "koordinator", busy: true },
        { id: "calisan1", busy: true },
        { id: "calisan2", busy: false },
        { id: "calisan3", busy: false, action: { kind: "onay" } },
      ],
      isler: [is("calisan1", 4, "teslim"), is("calisan1", 7), is("calisan2", 5, "teslim")],
      worktree: (role, repo) => `W/${role}/${repo}`,
      sunucu: "10@t",
      zaman: 1000,
      pid: 5,
    });
    expect(a.uyeler.map((u) => [u.id, u.calisiyor])).toEqual([
      ["calisan1", true],
      ["calisan2", false],
      ["calisan3", true],
    ]);
    expect(a.uyeler[0]!.is).toMatchObject({
      no: 7,
      proje: "workspace",
      worktree: "W/calisan1/sistem",
    });
    expect(a.uyeler[1]!.is).toBeNull();
  });
});

const snapshot = (members: Snapshot["uyeler"], time = 0, pid = 1): Snapshot => ({
  surum: 1,
  zaman: time,
  koordinatorPid: pid,
  sunucu: "A",
  uyeler: members,
});
const member = (
  id: string,
  running: boolean,
  no: number | null = null,
): Snapshot["uyeler"][number] => ({
  id,
  calisiyor: running,
  eylem: running ? "yaziyor" : null,
  is: no
    ? {
        no,
        proje: "workspace",
        konu: null,
        koordinator: "koordinator",
        depo: "sistem",
        worktree: "W",
      }
    : null,
});

describe("kapanisKarari", () => {
  const base = { isaret: null, windows: null, now: 1000, ayniSurec: false };
  it("sunucu aynıysa (yalnız koordinatör yeniden başladı) karar yok", () => {
    expect(
      closingDecision({ ...base, anlik: snapshot([member("calisan1", true)]), sunucu: "A" }),
    ).toBeNull();
  });
  it("eski görüntü yok sayılır", () => {
    expect(
      closingDecision({
        ...base,
        anlik: snapshot([member("calisan1", true)]),
        sunucu: "B",
        now: SNAPSHOT_LIFETIME_MS + 1,
      }),
    ).toBeNull();
  });
  it("yalnız çalışan üye devam eder; mesaj iş no ve worktree taşır", () => {
    const k = closingDecision({
      ...base,
      anlik: snapshot([member("calisan1", true, 9), member("calisan2", false, 3)]),
      sunucu: "B",
    })!;
    expect(k.neden).toBe("plansiz");
    expect(k.uyeler.map((u) => u.id)).toEqual(["calisan1"]);
    expect(k.uyeler[0]!.mesaj).toContain(
      "[workspace] [devam] The computer was shut down (task #9, worktree W)",
    );
    expect(k.uyeler[0]!.mesaj).toContain("half-done rebase");
  });
  it("koordinatör açıkken yalnız sunucu çöktüyse metin bunu söyler; Windows işareti varsa bilgisayar", () => {
    const g = {
      ...base,
      anlik: snapshot([member("calisan1", true)], 0),
      sunucu: "B",
      ayniSurec: true,
    };
    expect(closingDecision(g)!.uyeler[0]!.mesaj).toContain(
      "The terminal server shut down unexpectedly",
    );
    expect(closingDecision({ ...g, windows: { zaman: 3 } })!.uyeler[0]!.mesaj).toContain(
      "The computer was shut down",
    );
  });
  it("kapanış komutunda hazır olan (artık boşta) devir notundan sürdürür; hazır olmayan plansız metni alır", () => {
    const k = closingDecision({
      ...base,
      anlik: snapshot([
        member("calisan1", false, 4),
        member("calisan2", true),
        member("calisan3", false),
      ]),
      isaret: {
        zaman: 0,
        sunucu: "A",
        uyeler: [
          { id: "calisan1", hazir: true, devirNotu: true },
          { id: "calisan2", hazir: false, devirNotu: false },
        ],
      },
      sunucu: "B",
    })!;
    expect(k.neden).toBe("planli");
    expect(k.uyeler.map((u) => u.id)).toEqual(["calisan1", "calisan2"]);
    expect(k.uyeler[0]!.mesaj).toContain("The computer was restarted");
    expect(k.uyeler[0]!.mesaj).toContain("status.md");
    expect(k.uyeler[1]!.mesaj).toContain("The computer was shut down");
  });
  it("başka sunucuya ait işaret kullanılmaz", () => {
    const k = closingDecision({
      ...base,
      anlik: snapshot([member("calisan1", false)]),
      isaret: { zaman: 0, sunucu: "Z", uyeler: [{ id: "calisan1", hazir: true, devirNotu: true }] },
      sunucu: "B",
    })!;
    expect(k.uyeler).toEqual([]);
  });
});

describe("metinler", () => {
  it("proje etiketi yoksa etiketsiz; koordinatör satırı tek satır", () => {
    expect(closingMessage("bilgisayar", null)).toMatch(/^\[devam\] The computer was shut down\. /);
    const u: ContinueMember = { id: "calisan2", proje: null, isli: true, isNo: 12 };
    expect(coordinatorInfo(u)).toBe(
      "[devam] calisan2 (#12) was cut off when the computer shut down; told to resume where it left off.",
    );
    expect(coordinatorInfo({ ...u, mesaj: closingMessage("planli", null) })).toBe(
      "[devam] calisan2 (#12) left a handoff note before shutdown; told to resume from the note.",
    );
  });
});

/** Uçtan uca: koordinatör + terminal sunucusu benzetimi. */
function environment(dir: string, pid: number, hour: { t: number }) {
  const teamLike = {
    bagli: true,
    sunucu: { pid: 100, baslangic: "A" } as { pid: number; baslangic: string } | null,
    uyeler: [] as (Omit<MemberInput, "action"> & {
      open: boolean;
      lastOutputAt: number;
      action?: { kind: TeamAction["kind"]; time: string };
    })[],
    gelen: [] as [string, string][],
    snapshot() {
      return this.uyeler;
    },
    submit(id: string, text: string) {
      this.gelen.push([id, text]);
      return true;
    },
  };
  const ledger: TaskRecord[] = [is("calisan1", 7)];
  const info: string[] = [];
  const watcher = new ClosingWatcher({
    stateDir: dir,
    ekip: teamLike,
    tasks: () => ledger,
    worktree: () => null,
    log,
    now: () => hour.t,
    pid,
  });
  const resume = new UpdateContinue({
    dosya: join(dir, CLOSING_CONTINUE_FILE),
    ekip: teamLike,
    tasks: (id) => ledger.filter((k) => k.role === id),
    log,
    now: () => hour.t,
    pid,
    isBusy: isClosingBusy,
    sent: (u) => info.push(`${u.koordinator}: ${coordinatorInfo(u)}`),
  });
  const tik = () => {
    watcher.tick();
    resume.tick();
  };
  return { ekip: teamLike, bekci: watcher, devam: resume, tik, bilgi: info };
}

const empty = (id: string, t = 0) => ({ id, busy: false, open: true, lastOutputAt: t });
const busy = (id: string, t = 0) => ({ id, busy: true, open: true, lastOutputAt: t });

describe("KapanisBekcisi", () => {
  it("bilgisayar kapanıp açılınca çalışan üyeye tek [devam], boştakine hiçbir şey; koordinatöre tek satır", () => {
    const dir = folder();
    const hour = { t: 1_000_000 };
    const old = environment(dir, 1, hour);
    old.ekip.uyeler = [busy("calisan1"), empty("calisan2")];
    old.tik();
    const a = JSON.parse(readFileSync(join(dir, SNAPSHOT_FILE), "utf8")) as Snapshot;
    expect(a.sunucu).toBe("100@A");
    // Kapanış: her iki süreç ölür. Açılış: yeni koordinatör, yeni sunucu; oturumlar boşta açılır.
    hour.t += 60_000;
    const fresh = environment(dir, 2, hour);
    fresh.ekip.sunucu = { pid: 200, baslangic: "B" };
    fresh.ekip.uyeler = [empty("calisan1", hour.t), empty("calisan2", hour.t)];
    fresh.tik();
    expect(fresh.ekip.gelen).toEqual([]); // üye henüz sessizleşmedi
    hour.t += CONTINUE_IDLE_MS + 1;
    for (let i = 0; i < 5; i++) {
      fresh.tik();
      hour.t += 5_000;
    }
    expect(fresh.ekip.gelen.map(([id]) => id)).toEqual(["calisan1"]);
    expect(fresh.ekip.gelen[0]![1]).toContain(
      "[workspace] [devam] The computer was shut down (task #7)",
    );
    expect(fresh.bilgi).toEqual([
      "koordinator-workspace: [devam] calisan1 (#7) was cut off when the computer shut down; told to resume where it left off.",
    ]);
    expect(existsSync(join(dir, CLOSING_CONTINUE_FILE))).toBe(false);
    // Aynı açılışta koordinatör bir daha yeniden başlasa da ikinci mesaj yok (sunucu artık aynı).
    const third = environment(dir, 3, hour);
    third.ekip.sunucu = { pid: 200, baslangic: "B" };
    third.ekip.uyeler = [empty("calisan1"), empty("calisan2")];
    for (let i = 0; i < 3; i++) third.tik();
    expect(third.ekip.gelen).toEqual([]);
  });

  it("yalnız koordinatör yeniden başlarsa (sunucu aynı) hiçbir şey gitmez", () => {
    const dir = folder();
    const hour = { t: 1_000_000 };
    const old = environment(dir, 1, hour);
    old.ekip.uyeler = [busy("calisan1")];
    old.tik();
    hour.t += 60_000;
    const fresh = environment(dir, 2, hour);
    fresh.ekip.uyeler = [empty("calisan1")];
    for (let i = 0; i < 3; i++) fresh.tik();
    expect(fresh.ekip.gelen).toEqual([]);
  });

  it("koordinatör açıkken sunucu çöküp yeniden açılırsa aynı süreç devam ettirir", () => {
    const dir = folder();
    const hour = { t: 1_000_000 };
    const o = environment(dir, 1, hour);
    o.ekip.uyeler = [busy("calisan1")];
    o.tik();
    // Bağlantı koptu: görüntü üzerine yazılmaz.
    o.ekip.bagli = false;
    o.ekip.sunucu = null;
    hour.t += 5_000;
    o.tik();
    expect((JSON.parse(readFileSync(join(dir, SNAPSHOT_FILE), "utf8")) as Snapshot).sunucu).toBe(
      "100@A",
    );
    o.ekip.bagli = true;
    o.ekip.sunucu = { pid: 300, baslangic: "C" };
    o.ekip.uyeler = [empty("calisan1")];
    hour.t += CONTINUE_IDLE_MS + 1;
    o.tik();
    o.tik();
    expect(o.ekip.gelen).toHaveLength(1);
    expect(o.ekip.gelen[0]![1]).toContain("The terminal server shut down unexpectedly");
  });

  it("eski (12 saatten eski) görüntü yok sayılır", () => {
    const dir = folder();
    const hour = { t: 1_000_000 };
    environment(dir, 1, hour).tik();
    const old = environment(dir, 1, hour);
    old.ekip.uyeler = [busy("calisan1")];
    old.tik();
    hour.t += SNAPSHOT_LIFETIME_MS + 60_000;
    const fresh = environment(dir, 2, hour);
    fresh.ekip.sunucu = { pid: 200, baslangic: "B" };
    fresh.ekip.uyeler = [empty("calisan1")];
    for (let i = 0; i < 3; i++) fresh.tik();
    expect(fresh.ekip.gelen).toEqual([]);
  });

  it("kapanış işareti: hazır üye devir notundan sürdürür; kapanmayan bilgisayarda işaret silinir", () => {
    const dir = folder();
    const hour = { t: 1_000_000 };
    const old = environment(dir, 1, hour);
    old.ekip.uyeler = [empty("calisan1"), empty("calisan2")];
    old.tik();
    writeFileSync(
      join(dir, MARK_FILE),
      JSON.stringify({
        zaman: hour.t,
        sunucu: "100@A",
        uyeler: [{ id: "calisan1", hazir: true, devirNotu: true }],
      }),
    );
    hour.t += 30_000;
    const fresh = environment(dir, 2, hour);
    fresh.ekip.sunucu = { pid: 200, baslangic: "B" };
    fresh.ekip.uyeler = [empty("calisan1"), empty("calisan2")];
    fresh.tik();
    hour.t += CONTINUE_IDLE_MS + 1;
    fresh.tik();
    expect(fresh.ekip.gelen.map(([id]) => id)).toEqual(["calisan1"]);
    expect(fresh.ekip.gelen[0]![1]).toContain("The computer was restarted");
    expect(existsSync(join(dir, MARK_FILE))).toBe(false);

    // Kapanış komutu çalıştı ama bilgisayar kapatılmadı: 10 dk sonra işaret silinir.
    writeFileSync(
      join(dir, MARK_FILE),
      JSON.stringify({ zaman: hour.t, sunucu: "200@B", uyeler: [] }),
    );
    writeFileSync(join(dir, WINDOWS_MARKER), JSON.stringify({ zaman: hour.t }));
    fresh.tik();
    expect(existsSync(join(dir, MARK_FILE))).toBe(true);
    hour.t += MARK_CANCEL_MS + 1;
    fresh.tik();
    expect(existsSync(join(dir, MARK_FILE))).toBe(false);
    expect(existsSync(join(dir, WINDOWS_MARKER))).toBe(false);
  });
});

describe("kapanisMesgulMu", () => {
  const iso = (t: number) => new Date(t).toISOString();
  const u = (busy: boolean, tur?: string, time?: number) => ({
    id: "calisan1",
    busy,
    open: true,
    lastOutputAt: 0,
    ...(tur ? { action: { kind: tur, time: iso(time ?? 0) } } : {}),
  });
  const record = { zaman: 10 * 60_000 };
  it("kapanmadan kalan yarım tur ve soru kartı meşgul sayılmaz; açılıştan sonraki tur ve izin istemi sayılır", () => {
    expect(isClosingBusy(u(true, "calisiyor", 60_000), record)).toBe(false);
    expect(isClosingBusy(u(false, "cevap", 60_000), record)).toBe(false);
    expect(isClosingBusy(u(true, "calisiyor", 10 * 60_000 + 1), record)).toBe(true);
    expect(isClosingBusy(u(false, "onay", 0), record)).toBe(true);
    expect(isClosingBusy(u(false), record)).toBe(false);
    expect(isClosingBusy(u(true), record)).toBe(true);
  });
  it("uçtan uca: açılışta kayıttan kalma çalışıyor görünen üyeye de devam gider", () => {
    const dir = folder();
    const hour = { t: 100 * 60_000 };
    const old = environment(dir, 1, hour);
    old.ekip.uyeler = [busy("calisan1")];
    old.tik();
    hour.t += 60_000;
    const fresh = environment(dir, 2, hour);
    fresh.ekip.sunucu = { pid: 200, baslangic: "B" };
    const stale = {
      ...busy("calisan1", hour.t),
      action: { kind: "yaziyor" as const, time: iso(hour.t - 120_000) },
    };
    fresh.ekip.uyeler = [stale];
    fresh.tik();
    hour.t += CONTINUE_IDLE_MS + 1;
    fresh.tik();
    expect(fresh.ekip.gelen.map(([id]) => id)).toEqual(["calisan1"]);
  });
});
