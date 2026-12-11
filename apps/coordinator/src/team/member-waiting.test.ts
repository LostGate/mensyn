import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SiraDurumGirisi } from "@workspace/nazik/queue.mjs";
import type { TeamWaiting } from "@workspace/db";
import { teamRoleList } from "@workspace/shared";
import {
  TASK_WAIT_MAX_MS,
  WAITING_READ_MS,
  WaitingReader,
  jobKind,
  memberDelivered,
  memberOpenTask,
  memberWaiting,
  type WaitingMember,
  type WaitingTask,
} from "./member-waiting";
import { assignTask, writeStatus } from "./task-ledger";
import {
  Awareness,
  IDLE_DELAY_MS,
  NOT_FROZEN_MS,
  REVIEW_REMINDER_MS,
  type LedgerEntry,
  type MemberInput,
} from "./awareness";
import { AwarenessLoop, readStatus, type MemberInstant, type SessionLike } from "./awareness-run";
import { deliveredText, resetDecision, statusText, waitingText } from "../cli/team";
import { taskChangeDecision } from "./task-change";

const T0 = Date.parse("2026-12-04T10:00:00Z");
const min = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

const idle = (o: Partial<WaitingMember> = {}): WaitingMember => ({
  id: "calisan5",
  open: true,
  busy: false,
  ...o,
});
const job = (o: Partial<SiraDurumGirisi> = {}): SiraDurumGirisi => ({
  dosya: "x.json",
  pid: 23044,
  cmd: "npx vitest run",
  rol: "calisan5",
  calisiyor: true,
  basladi: iso(T0 - 4 * min),
  sirayaGiris: iso(T0 - 5 * min),
  ...o,
});
const task = (o: Partial<WaitingTask> = {}): WaitingTask => ({
  no: 12,
  role: "calisan5",
  status: "calisiyor",
  givenAt: T0 - 30 * min,
  updatedAt: T0 - 10 * min,
  topic: "bekleme-durumu",
  title: "Bekliyor durumu",
  steps: [
    { text: "a", status: "bitti" },
    { text: "b", status: "suruyor" },
    { text: "c", status: "bekliyor" },
  ],
  deliveredAt: null,
  followUpAt: null,
  questionAnsweredAt: null,
  interimStatus: "a bitti",
  ...o,
});
const decide = (member: WaitingMember, heavy: SiraDurumGirisi[] = [], tasks: WaitingTask[] = []) =>
  memberWaiting({ member, heavy, tasks, now: T0 });

describe("bekliyor kuralı (memberWaiting)", () => {
  it("kendi ağır işi çalışan, turu bitmiş üye: ağır iş bekliyor", () => {
    expect(decide(idle(), [job()])).toEqual<TeamWaiting>({
      kind: "heavy",
      job: "test",
      detail: "npx vitest run",
      since: iso(T0 - 4 * min),
    });
  });

  it("başkasının işi sayılmaz; sıradaki kendi işi 'sırada' olarak bekler", () => {
    expect(decide(idle(), [job({ rol: "calisan4" })])).toBeUndefined();
    const w = decide(idle(), [
      job({ calisiyor: false, etiket: "cad run motor.py", cmd: "cad run motor.py" }),
    ]);
    expect(w).toMatchObject({
      kind: "heavy",
      job: "render",
      queued: true,
      since: iso(T0 - 5 * min),
    });
  });

  it("tur sürerken çalışıyor; izin/cevap/yenileme ve kapalı terminal beklemeye girmez", () => {
    expect(
      decide(
        idle({ busy: true, action: { kind: "komut", time: iso(T0) }, turnStartedAt: iso(T0) }),
        [job()],
      ),
    ).toBeUndefined();
    for (const tur of ["onay", "cevap", "yenileniyor"] as const)
      expect(
        decide(idle({ action: { kind: tur, time: iso(T0) } }), [job()], [task()]),
      ).toBeUndefined();
    expect(decide(idle({ open: false }), [job()], [task()])).toBeUndefined();
  });

  it("tur bittikten sonra arka plan komutu ya da yardımcı: arka plan bekliyor (meşgul olsa da)", () => {
    const back = decide(
      idle({
        busy: true,
        action: { kind: "arkaplan", detail: "npm run render", time: iso(T0 - min) },
      }),
    );
    expect(back).toEqual({
      kind: "background",
      job: "render",
      detail: "npm run render",
      since: iso(T0 - min),
    });
    const helper = decide(
      idle({ busy: true, action: { kind: "bekliyor", detail: "2 subagents", time: iso(T0) } }),
    );
    expect(helper).toMatchObject({ kind: "background", job: "helper" });
    // ön plandaki yardımcı (tur sürüyor): çalışıyor
    expect(
      decide(
        idle({
          busy: true,
          action: { kind: "bekliyor", time: iso(T0) },
          turnStartedAt: iso(T0 - min),
        }),
      ),
    ).toBeUndefined();
    // arka plan komutu throttle işiyse ağır iş önce gelir (doğru ad ve süre)
    expect(
      decide(idle({ busy: true, action: { kind: "arkaplan", time: iso(T0) } }), [job()])?.kind,
    ).toBe("heavy");
  });

  it("cevapsız soru görev beklemesidir; açık görev bekleme değil, boşta + açık görev ibaresi", () => {
    expect(decide(idle(), [], [task({ status: "bekliyor" })])).toEqual({
      kind: "task",
      job: "other",
      detail: "#12 · Bekliyor durumu",
      task: "question",
      since: iso(T0 - 10 * min),
    });
    // Pixel (2026-12-11): turu bitmiş, terminali boş istemde; kart "meşgul" demesin
    expect(decide(idle(), [], [task()])).toBeUndefined();
    expect(
      decide(idle(), [], [task({ status: "bekliyor", questionAnsweredAt: T0 - min })]),
    ).toBeUndefined();
    // teslim edip incelemeyi bekleyen üye bekliyor değil, boştadır (2026-12-06: kart takılı görünüyordu)
    expect(
      decide(idle(), [], [task({ status: "teslim", deliveredAt: T0 - 2 * min })]),
    ).toBeUndefined();
    expect(decide(idle(), [], [task({ status: "yarida" })])).toBeUndefined();
    expect(decide(idle(), [], [task({ role: "calisan4" })])).toBeUndefined();
  });

  it("açık görev ibaresi: başladı/başlamadı, adımlar; çalışan, soru, kapalı ve eski işte yok", () => {
    const open = (member: WaitingMember, tasks: WaitingTask[], heavy: SiraDurumGirisi[] = []) =>
      memberOpenTask({ member, heavy, tasks, now: T0 });
    expect(open(idle(), [task()])).toEqual({
      no: 12,
      title: "Bekliyor durumu",
      started: true,
      done: 1,
      total: 3,
      since: iso(T0 - 10 * min),
    });
    // verildi, ara durum yok, adım bitmedi: başlamadı (ilk adımın "suruyor" olması ilerleme değil)
    const fresh = task({
      status: "verildi",
      interimStatus: null,
      steps: [
        { text: "a", status: "suruyor" },
        { text: "b", status: "bekliyor" },
      ],
    });
    expect(open(idle(), [fresh])).toMatchObject({ started: false, done: 0, total: 2 });
    const noSteps = (o: Partial<WaitingTask>) => {
      const t = task(o);
      delete t.steps;
      return t;
    };
    expect(open(idle(), [noSteps({ status: "verildi" })])).toMatchObject({ started: true });
    expect(open(idle(), [noSteps({ status: "verildi", interimStatus: null })])).toEqual({
      no: 12,
      title: "Bekliyor durumu",
      started: false,
      since: iso(T0 - 10 * min),
    });
    expect(
      open(idle(), [task({ status: "bekliyor", questionAnsweredAt: T0 - min })])?.started,
    ).toBe(true);
    expect(open(idle({ busy: true }), [task()])).toBeUndefined();
    expect(open(idle({ open: false }), [task()])).toBeUndefined();
    expect(open(idle({ action: { kind: "onay", time: iso(T0) } }), [task()])).toBeUndefined();
    expect(open(idle(), [task()], [job()])).toBeUndefined();
    expect(open(idle(), [task({ status: "bekliyor" })])).toBeUndefined();
    for (const status of ["teslim", "onay", "yarida", "kapatildi"] as const)
      expect(open(idle(), [task({ status })])).toBeUndefined();
    expect(open(idle(), [task({ updatedAt: T0 - TASK_WAIT_MAX_MS - 1 })])).toBeUndefined();
    // son görev sayılır: eski açık kayıt yeni onaylı işin önüne geçmez
    expect(open(idle(), [task({ no: 11 }), task({ no: 12, status: "onay" })])).toBeUndefined();
  });

  it("teslim edilmiş iş: boşta + teslim ibaresi; onay kartı açıksa kart; devam/onay/eski değil", () => {
    const delivered = task({ status: "teslim", deliveredAt: T0 - 2 * min });
    expect(memberDelivered("calisan5", [delivered], [], T0)).toEqual({
      no: 12,
      title: "Bekliyor durumu",
      since: iso(T0 - 2 * min),
    });
    // aynı rolün, görev verildikten sonra açılmış kartı: "Onayında"
    expect(
      memberDelivered("calisan5", [delivered], [{ role: "calisan5", createdAt: T0 - min }], T0)
        ?.card,
    ).toBe(true);
    // başka rolün kartı ya da görevden önce açılmış eski kart sayılmaz
    expect(
      memberDelivered("calisan5", [delivered], [{ role: "calisan4", createdAt: T0 - min }], T0)
        ?.card,
    ).toBeUndefined();
    expect(
      memberDelivered("calisan5", [delivered], [{ role: "calisan5", createdAt: T0 - 40 * min }], T0)
        ?.card,
    ).toBeUndefined();
    expect(
      memberDelivered("calisan5", [task({ status: "teslim", followUpAt: T0 - min })], [], T0),
    ).toBeUndefined();
    expect(memberDelivered("calisan5", [task({ status: "onay" })], [], T0)).toBeUndefined();
    expect(memberDelivered("calisan5", [task()], [], T0)).toBeUndefined();
    expect(
      memberDelivered(
        "calisan5",
        [task({ status: "teslim", updatedAt: T0 - TASK_WAIT_MAX_MS - 1 })],
        [],
        T0,
      ),
    ).toBeUndefined();
    // son görev sayılır: yeni açık iş eski teslimi örter
    expect(memberDelivered("calisan5", [delivered, task({ no: 13 })], [], T0)).toBeUndefined();
  });

  it("iş türü komuttan", () => {
    expect(jobKind("work land")).toBe("test");
    expect(jobKind("npm run typecheck")).toBe("test");
    expect(jobKind("blender -b scene.blend")).toBe("render");
    expect(jobKind("next build")).toBe("build");
    expect(jobKind("python veri.py")).toBe("other");
    expect(jobKind("x", "test")).toBe("test");
    expect(jobKind("x", undefined, "gpu")).toBe("render");
  });
});

describe("kaynak okuyucu (WaitingReader)", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("sıra klasörü + iş defterinden okur, önbellekli; ölü süreç sayılmaz", () => {
    dir = mkdtempSync(join(tmpdir(), "bekleme-"));
    const queue = join(dir, "sira");
    mkdirSync(queue);
    const alive = new Set([111]);
    let now = T0;
    const r = new WaitingReader({
      stateDir: dir,
      queueDir: queue,
      alive: (p) => alive.has(p),
      now: () => now,
    });
    expect(r.forMember(idle())).toBeUndefined();
    writeFileSync(
      join(queue, `${T0}-111.json`),
      JSON.stringify({
        pid: 111,
        cmd: "throttle run -- npx vitest run",
        etiket: "vitest",
        rol: "calisan5",
        sirayaGiris: iso(T0),
        basladi: iso(T0),
      }),
    );
    // önbellek süresi dolmadan yeni giriş görülmez
    expect(r.forMember(idle())).toBeUndefined();
    now += WAITING_READ_MS;
    expect(r.forMember(idle())).toMatchObject({ kind: "heavy", job: "test", detail: "vitest" });
    // iş bitti (süreç öldü): açık görev bekleme değildir, boştaki üyenin ibaresidir
    alive.clear();
    assignTask(dir, {
      role: "calisan5",
      coordinator: "koordinator",
      project: null,
      topic: "x",
      repo: "system",
      followUp: false,
      time: now,
    });
    now += WAITING_READ_MS;
    expect(r.forMember(idle())).toBeUndefined();
    expect(r.openTask(idle())).toMatchObject({ no: 1, started: false });
    writeStatus(dir, { role: "calisan5", status: "teslim", text: "Done: x", time: now });
    now += WAITING_READ_MS;
    expect(r.forMember(idle())).toBeUndefined();
    expect(r.openTask(idle())).toBeUndefined();
    expect(r.delivered("calisan5")).toMatchObject({ no: 1, since: iso(now - WAITING_READ_MS) });
    expect(r.delivered("calisan5")?.card).toBeUndefined();
  });
});

describe("farkındalık: bekleyen üye boşta sayılmaz", () => {
  const empty = { assignments: [], memberMessages: [], guncelleme: null, uyarilar: [] };
  const m = (o: Partial<MemberInput> = {}): MemberInput => ({
    id: "calisan5",
    label: "Bolt",
    open: true,
    busy: false,
    onay: false,
    lastOutputAt: T0,
    ...o,
  });

  it("tur biter, ağır iş sürer: 'boşta' yok; iş bitince gecikmeyle 'boşta' düşer", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [m({ busy: true })] });
    expect(f.tick({ ...empty, now: T0 + 1000, uyeler: [m({ waiting: "heavy" })] })).toEqual([]);
    expect(f.tick({ ...empty, now: T0 + 30 * min, uyeler: [m({ waiting: "heavy" })] })).toEqual([]);
    // ağır iş bitti: hemen değil, IDLE_DELAY_MS sonra
    expect(f.tick({ ...empty, now: T0 + 31 * min, uyeler: [m()] })).toEqual([]);
    const out = f.tick({ ...empty, now: T0 + 31 * min + IDLE_DELAY_MS, uyeler: [m()] });
    expect(out.map((o) => [o.tur, o.metin])).toEqual([["bosta", "Bolt went idle."]]);
  });

  it("turu bitmiş açık görev boşta sayılır: 'boşta' bildirimi görev numarasıyla", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [m({ busy: true })] });
    expect(f.tick({ ...empty, now: T0 + 1000, uyeler: [m({ openTask: 244 })] })).toEqual([]);
    const out = f.tick({
      ...empty,
      now: T0 + 1000 + IDLE_DELAY_MS,
      uyeler: [m({ openTask: 244 })],
    });
    expect(out.map((o) => o.metin)).toEqual(["Bolt went idle with open task #244 not submitted."]);
  });

  it("ağır iş sürerken 'dönmedi' tahmini yapılmaz; açık görevle tur bitince yapılır", () => {
    const f = new Awareness();
    const assignment = {
      proje: null,
      mesaj: {
        id: "1",
        sender: "koordinator",
        recipient: "calisan5",
        time: iso(T0),
        summary: "teslim kontrolü",
      },
    };
    f.tick({ ...empty, assignments: [assignment], now: T0, uyeler: [m({ waiting: "task" })] });
    f.tick({ ...empty, now: T0 + 1000, uyeler: [m({ busy: true })] });
    f.tick({ ...empty, now: T0 + 2000, uyeler: [m({ waiting: "heavy" })] });
    expect(f.tick({ ...empty, now: T0 + 20 * min, uyeler: [m({ waiting: "heavy" })] })).toEqual([]);
    // ağır iş bitti, görev hâlâ açık: dönmedi tahmini turun bitişinden (işin bitişinden) sayılır
    expect(f.tick({ ...empty, now: T0 + 21 * min, uyeler: [m({ waiting: "task" })] })).toEqual([]);
    const late = f.tick({
      ...empty,
      now: T0 + 21 * min + NOT_FROZEN_MS,
      uyeler: [m({ waiting: "task" })],
    });
    expect(late.map((o) => o.tur)).toEqual(["donmedi"]);
    // görev beklemesi de boşta değildir
    expect(late.some((o) => o.tur === "bosta")).toBe(false);
  });

  it("durum dosyası ve `team status`: bekliyor ayrı satır, iş bitince boşta", () => {
    const dir = mkdtempSync(join(tmpdir(), "bekleme-durum-"));
    try {
      const file = join(dir, "farkindalik.json");
      const roles = teamRoleList()
        .filter((r) => r.id === "calisan5")
        .map((r) => ({ id: r.id, label: r.label }));
      const waiting: TeamWaiting = {
        kind: "heavy",
        job: "test",
        detail: "vitest",
        since: iso(T0 - 4 * min),
      };
      const members: MemberInstant[] = [
        { id: "calisan5", open: true, busy: false, lastOutputAt: T0, waiting },
      ];
      const session: SessionLike = {
        project: null,
        open: true,
        messages: () => [],
        notify: () => true,
      };
      let now = T0;
      const loop = new AwarenessLoop({
        dosya: file,
        roles,
        bagli: () => true,
        members: () => members,
        memberMessages: () => [],
        oturumlar: () => [session],
        guncelleme: () => null,
        depolar: () => [],
        log: { warn: () => {}, error: () => {} },
        now: () => now,
      });
      loop.tick();
      const view = readStatus(file)!;
      expect(view.uyeler[0]).toMatchObject({ durum: "waiting", waiting });
      const text = statusText(view, () => null);
      expect(text).toContain("waiting (turn ended, work not finished; not idle)");
      expect(text).toContain("waiting: heavy job running: test · vitest");
      // arka plan eylemi bekleme satırında: ayrıca "arkaplan · …" yazılmaz
      members[0] = {
        ...members[0]!,
        busy: true,
        action: { kind: "arkaplan", detail: "vitest", time: iso(T0) },
      };
      now += 5000;
      loop.tick();
      expect(readStatus(file)!.uyeler[0]).not.toHaveProperty("eylem");
      members[0] = { id: "calisan5", open: true, busy: false, lastOutputAt: T0 };
      now += 5000;
      loop.tick();
      expect(readStatus(file)!.uyeler[0]!.durum).toBe("bosta");
      // teslim edip incelemede: boşta, takılı görünmez; tek ibare
      members[0] = {
        id: "calisan5",
        open: true,
        busy: false,
        lastOutputAt: T0,
        delivered: { no: 12, title: "x", since: iso(T0) },
      };
      now += 5000;
      loop.tick();
      const deliveredView = readStatus(file)!;
      expect(deliveredView.uyeler[0]).toMatchObject({ durum: "bosta", delivered: { no: 12 } });
      const deliveredLine = statusText(deliveredView, () => null);
      expect(deliveredLine).toContain("(@calisan5): idle · delivered #12, awaiting review");
      expect(deliveredLine).not.toMatch(/waiting \(|waiting:/);
      // turu bitmiş açık görev: boşta + açık görev ibaresi (Pixel, 2026-12-11)
      members[0] = {
        id: "calisan5",
        open: true,
        busy: false,
        lastOutputAt: T0,
        openTask: { no: 244, title: "x", started: false, done: 0, total: 5, since: iso(T0) },
      };
      now += 5000;
      loop.tick();
      const openView = readStatus(file)!;
      expect(openView.uyeler[0]).toMatchObject({ durum: "bosta", openTask: { no: 244 } });
      expect(statusText(openView, () => null)).toContain(
        "(@calisan5): idle · open task #244 not started (0/5), not submitted",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("bekleyen üyeyle kararlar", () => {
  const heavy: TeamWaiting = { kind: "heavy", job: "test", detail: "vitest", since: iso(T0) };

  it("bekleme metni", () => {
    expect(waitingText(heavy, T0 + 4 * min)).toBe("heavy job running: test · vitest · 4 min");
    expect(waitingText({ ...heavy, queued: true }, T0)).toBe(
      "heavy job queued: test · vitest · 0 min",
    );
    expect(
      waitingText(
        { kind: "task", job: "other", detail: "#12", task: "question", since: iso(T0) },
        T0,
      ),
    ).toBe("asked the coordinator a question: #12 · 0 min");
    expect(deliveredText({ no: 12, title: "x", since: iso(T0) })).toBe(
      "delivered #12, awaiting review",
    );
    expect(deliveredText({ no: 12, title: "x", since: iso(T0), card: true })).toBe(
      "delivered #12, approval card open, awaiting approval",
    );
  });

  it("ağır işi süren üye sıfırlanmaz; açık görevi bekleyenden devir notu istenir", () => {
    const base = { id: "calisan5", label: "Bolt", sonEtkinlik: iso(T0), isler: [] };
    const clean = { kirli: [], handoverRequested: null };
    expect(resetDecision({ ...base, durum: "waiting", waiting: heavy }, clean).tur).toBe("reddet");
    const open: TeamWaiting = {
      kind: "task",
      job: "other",
      detail: "#12",
      task: "open",
      since: iso(T0),
    };
    expect(resetDecision({ ...base, durum: "waiting", waiting: open }, clean).tur).toBe("devir");
    // turu bitmiş açık görev artık boşta sayılır ama yine devir notu istenir (bağlam gitmesin)
    const openTask = { no: 12, title: "x", started: false, since: iso(T0) };
    expect(resetDecision({ ...base, durum: "bosta", openTask }, clean).tur).toBe("devir");
    expect(resetDecision({ ...base, durum: "bosta" }, clean).tur).toBe("sifirla");
  });

  it("yeni iş: ağır işi süren üyenin oturumu sıfırlanmaz (iş kapanırdı)", () => {
    const fresh = {
      project: "robot",
      depo: "robot",
      konu: "yeni",
      devam: false,
      continueLabel: false,
    };
    const last = {
      project: "workspace",
      depo: "system",
      konu: "eski",
      devam: false,
      continueLabel: false,
      time: T0 - min,
    };
    const member = { open: true, busy: false, context: 120_000, lastDelivery: iso(T0) };
    expect(taskChangeDecision(last, fresh, member).kind).toBe("sifirla");
    expect(taskChangeDecision(last, fresh, { ...member, waiting: heavy })).toEqual({
      kind: "ilet",
      neden: "worker waiting on a running job",
    });
  });
});

describe("incelenmeyen teslim: koordinatöre tek seferlik hatırlatma", () => {
  const empty = { assignments: [], memberMessages: [], guncelleme: null, uyarilar: [] };
  const member: MemberInput = {
    id: "calisan7",
    label: "Kiwi",
    open: true,
    busy: false,
    onay: false,
    lastOutputAt: T0,
  };
  const entry = (o: Partial<LedgerEntry> = {}): LedgerEntry => ({
    no: 190,
    role: "calisan7",
    status: "teslim",
    givenAt: T0 - 60 * min,
    updatedAt: T0,
    deliveredAt: T0,
    followUpAt: null,
    coordinator: "koordinator-workspace",
    project: "workspace",
    title: "Kart görünümü",
    ...o,
  });
  const tick = (
    f: Awareness,
    now: number,
    ledger: LedgerEntry[],
    cards: { role: string | null; createdAt: number }[] = [],
  ) =>
    f
      .tick({ ...empty, now, uyeler: [member], ledger, cards })
      .filter((o) => o.tur === "inceleme_bekliyor");

  it("30 dk dolmadan yok; dolunca işi veren koordinatöre bir kez, acil", () => {
    const f = new Awareness();
    expect(tick(f, T0 + REVIEW_REMINDER_MS - 1, [entry()])).toEqual([]);
    const out = tick(f, T0 + REVIEW_REMINDER_MS, [entry()]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ acil: true, target: ["workspace"] });
    expect(out[0]!.metin).toContain("Kiwi delivered task #190");
    expect(out[0]!.metin).toContain("task approve 190");
    // tekrar etmez; kalıcı durumla yeniden başlatmada da etmez
    expect(tick(f, T0 + 2 * REVIEW_REMINDER_MS, [entry()])).toEqual([]);
    const restarted = new Awareness(f.durum());
    expect(tick(restarted, T0 + 3 * REVIEW_REMINDER_MS, [entry()])).toEqual([]);
    // başka iş ayrıca hatırlatılır
    expect(
      tick(restarted, T0 + 3 * REVIEW_REMINDER_MS, [entry(), entry({ no: 191 })]),
    ).toHaveLength(1);
  });

  it("onay kartı açık, devam mesajı gelmiş, onaylanmış ya da çok eski işte hatırlatma yok", () => {
    const late = T0 + REVIEW_REMINDER_MS + min;
    expect(
      tick(new Awareness(), late, [entry()], [{ role: "calisan7", createdAt: T0 + min }]),
    ).toEqual([]);
    // eski uzman adıyla açılmış kart da sayılır; başka rolün kartı sayılmaz
    expect(
      tick(new Awareness(), late, [entry()], [{ role: "calisan4", createdAt: T0 + min }]),
    ).toHaveLength(1);
    expect(tick(new Awareness(), late, [entry({ followUpAt: T0 + min })])).toEqual([]);
    expect(tick(new Awareness(), late, [entry({ status: "onay" })])).toEqual([]);
    expect(tick(new Awareness(), T0 + 25 * 60 * min, [entry()])).toEqual([]);
  });

  it("genel koordinatörün verdiği iş genel oturuma gider", () => {
    const out = tick(new Awareness(), T0 + REVIEW_REMINDER_MS, [
      entry({ coordinator: "koordinator", project: null }),
    ]);
    expect(out[0]!.target).toEqual([null]);
  });
});
