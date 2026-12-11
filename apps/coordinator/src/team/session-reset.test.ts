import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { JsonlQueue, sessionSummary } from "./activity";
import {
  WAITING_MS,
  CONTINUE_DELAY_MS,
  HANDOVER_WAITING_MS,
  SessionCleaner,
  CLEANUP_DEFAULT,
  emptyCleanup,
  handoverMessage,
  cleanupDecision,
  type CleanableTeam,
  type MemberMeasurement,
} from "./session-cleanup";
import { resetBlocker, computeResetBlocker, submitPending } from "./reset-guard";
import { openTerminalServer } from "./terminal-server";
import type { TeamTerminals } from "./terminals";
import type { Logger } from "../logger";

const setting = CLEANUP_DEFAULT;
const MIN = 60_000;
const measure = (o: Partial<MemberMeasurement>): MemberMeasurement => ({
  open: true,
  busy: false,
  context: 180_000,
  bostaMs: 4 * MIN,
  pendingHelper: 0,
  resetBlocker: null,
  ...o,
});

describe("otomatik sıfırlama kararı", () => {
  const now = Date.parse("2026-10-18T20:00:00Z");

  it("boşta + 150k üstü + engel yok → önce devir notu, yeniden boşa düşünce sıfırla", () => {
    const a = cleanupDecision(emptyCleanup(), measure({}), setting, now);
    expect(a.action).toEqual({ kind: "devir" });
    expect(a.status.handoverRequested).toBe(now);
    // not yazılırken meşgul: dokunulmaz, devir kaydı kalır
    const b = cleanupDecision(a.status, measure({ busy: true }), setting, now + MIN);
    expect(b.action).toBeNull();
    expect(b.status.handoverRequested).toBe(now);
    // notu yazdı (son etkinlik now+2dk), 3 dk boşta
    const t = now + 5 * MIN;
    const c = cleanupDecision(
      b.status,
      measure({ bostaMs: 3 * MIN, context: 185_000 }),
      setting,
      t,
    );
    expect(c.action).toEqual({ kind: "sifirla" });
    expect(c.status).toEqual({
      warned: false,
      waitingEnd: t + WAITING_MS,
      cleanedContext: 185_000,
      handoverRequested: null,
    });
    // eski ölçümle yeniden sıfırlanmaz
    expect(
      cleanupDecision(c.status, measure({ context: 185_000 }), setting, t + WAITING_MS).action,
    ).toBeNull();
  });

  it("devire hiç yanıt yoksa bekleme süresi sonunda sıfırlar", () => {
    const a = cleanupDecision(emptyCleanup(), measure({ bostaMs: 20 * MIN }), setting, now);
    const b = cleanupDecision(a.status, measure({ bostaMs: 25 * MIN }), setting, now + 5 * MIN);
    expect(b.action).toBeNull();
    const c = cleanupDecision(
      b.status,
      measure({ bostaMs: 30 * MIN }),
      setting,
      now + HANDOVER_WAITING_MS,
    );
    expect(c.action).toEqual({ kind: "sifirla" });
  });

  it("açık iş, kirli worktree, bekleyen yardımcı ya da engel bilinmiyorsa sıfırlamaz", () => {
    for (const o of [
      { resetBlocker: "elinde açık iş var" },
      { resetBlocker: undefined },
      { pendingHelper: 2 },
      { context: 140_000 },
      { bostaMs: MIN },
    ])
      expect(cleanupDecision(emptyCleanup(), measure(o), setting, now).action).toBeNull();
  });

  it("engel varken eski kural geçerli: 250k + 15 dk → /compact", () => {
    const k = cleanupDecision(
      emptyCleanup(),
      measure({ context: 300_000, bostaMs: 16 * MIN, resetBlocker: "commit'lenmemiş değişiklik" }),
      setting,
      now,
    );
    expect(k.action).toEqual({ kind: "temizle" });
  });

  it("devirden sonra yeni iş geldiyse bekleyen devir düşer", () => {
    const a = cleanupDecision(emptyCleanup(), measure({}), setting, now);
    const b = cleanupDecision(
      a.status,
      measure({ resetBlocker: "elinde açık iş var" }),
      setting,
      now + MIN,
    );
    expect(b.status.handoverRequested).toBeNull();
    expect(b.action).toBeNull();
  });

  it("engel metinleri; koordinatör hiç sıfırlanmaz", () => {
    expect(computeResetBlocker({ rol: "koordinator", isler: [], kirli: [] })).toBe("coordinator");
    expect(computeResetBlocker({ rol: "calisan1", isler: null, kirli: [] })).toMatch(
      /could not be read/,
    );
    expect(computeResetBlocker({ rol: "calisan1", isler: [{}], kirli: [] })).toMatch(/open task/);
    expect(computeResetBlocker({ rol: "calisan1", isler: [], kirli: ["x (1 dosya)"] })).toMatch(
      /commit/,
    );
    expect(computeResetBlocker({ rol: "calisan1", isler: [], kirli: [] })).toBeNull();
    expect(handoverMessage(180_000)).toMatch(/180k.*status.md.*Do not write a reply/s);
  });

  it("transcript: son tur sonundaki bekleyen yardımcı sayısı", () => {
    const s = (o: object) => JSON.stringify(o);
    const turn = (n: number) =>
      s({ type: "system", subtype: "turn_duration", pendingBackgroundAgentCount: n });
    expect(sessionSummary([turn(3)]).pendingHelper).toBe(3);
    expect(sessionSummary([turn(3), turn(0)]).pendingHelper).toBe(0);
    expect(sessionSummary([]).pendingHelper).toBe(0);
  });
});

describe("otomatik sıfırlama uçtan uca (gerçek transcript, farkındalık dosyası ve git worktree)", () => {
  const root = mkdtempSync(join(tmpdir(), "oto-sifirla-"));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const git = (cwd: string, ...a: string[]) =>
    execFileSync("git", a, { cwd, windowsHide: true, stdio: "ignore" });
  const line = (o: object) => `${JSON.stringify(o)}\n`;
  const iso = (ms: number) => new Date(ms).toISOString();

  it("açık iş → kirli → bekleyen yardımcı engelleri kalkınca devir, sonra yeni oturum", () => {
    const stateDir = join(root, "veri", "ekip");
    mkdirSync(stateDir, { recursive: true });
    const awareness = (tasks: object[]) =>
      writeFileSync(
        join(stateDir, "farkindalik.json"),
        JSON.stringify({
          uyeler: [
            { id: "calisan2", isler: tasks },
            { id: "koordinator", isler: [] },
          ],
        }),
      );
    const wt = join(root, ".calisma", "calisan2", "sistem");
    mkdirSync(wt, { recursive: true });
    git(wt, "init", "-q");
    git(wt, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-qm", "ilk");

    let now = Date.parse("2026-10-18T20:00:00Z");
    const file = join(root, "oturum.jsonl");
    const assistant = (ms: number, token: number) =>
      line({
        type: "assistant",
        timestamp: iso(ms),
        message: { stop_reason: "end_turn", usage: { input_tokens: token } },
      });
    const turnEnd = (n: number) =>
      line({ type: "system", subtype: "turn_duration", pendingBackgroundAgentCount: n });
    writeFileSync(file, assistant(now - 10 * MIN, 200_000) + turnEnd(1));

    const queue = new JsonlQueue();
    const sent: string[] = [];
    const news: string[] = [];
    const team: CleanableTeam = {
      measurements: (t) =>
        ["calisan2", "koordinator"].map((id) => {
          const o = queue.oku(file);
          return {
            id,
            open: true,
            busy: false,
            context: o?.context ?? null,
            bostaMs: t - (o?.lastRecord ? Date.parse(o.lastRecord) : 0),
            pendingHelper: o?.pendingHelper ?? 0,
          };
        }),
      submit: (id, text) => {
        sent.push(`${id}: ${text.slice(0, 9)}`);
        return true;
      },
      newSession: (id) => {
        news.push(id);
        return true;
      },
    };
    const t = new SessionCleaner(team, {
      settingFile: join(root, "temizlik.json"),
      resetBlocker: resetBlocker(root, stateDir),
    });

    // 1) açık iş + arka planda yardımcı: dokunulmaz (koordinatör de)
    awareness([{ proje: null, ozet: "iş", verildi: iso(now) }]);
    t.tick(now);
    expect(sent).toEqual([]);
    // 2) yardımcı bitti, iş teslim edildi ama worktree kirli
    appendFileSync(file, turnEnd(0));
    awareness([]);
    writeFileSync(join(wt, "a.txt"), "x");
    now += 1000;
    t.tick(now);
    expect(sent).toEqual([]);
    // 3) commit'lendi: devir notu istenir
    git(wt, "add", "-A");
    git(wt, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "is");
    now += 1000;
    t.tick(now);
    expect(sent).toEqual(["calisan2: [Mensyn] "]);
    expect(news).toEqual([]);
    // 4) üye notu yazdı (yeni kayıt), 3 dk boşta → yeni oturum; koordinatör hiç sıfırlanmadı
    appendFileSync(file, assistant(now + MIN, 205_000) + turnEnd(0));
    now += 4 * MIN + 1000;
    t.tick(now);
    expect(news).toEqual(["calisan2"]);
    expect(t.kayitlar.map((k) => `${k.id}:${k.event}`)).toEqual([
      "calisan2:devir",
      "calisan2:sifirlandi",
    ]);
    // 5) eski ölçümle yeniden sıfırlanmaz
    now += WAITING_MS;
    t.tick(now);
    expect(news).toEqual(["calisan2"]);
  });
});

describe("sıfırlama sonrası devam (teslim edilmemiş iş)", () => {
  const root = mkdtempSync(join(tmpdir(), "oto-sifirla-devam-"));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const git = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], {
      cwd,
      stdio: "pipe",
      windowsHide: true,
    });

  it("devir notunu commit'leyip boşa düşen üyenin yeni oturumuna devam mesajı; temiz üyeye yok", () => {
    const stateDir = join(root, "veri", "ekip");
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(
      join(stateDir, "farkindalik.json"),
      JSON.stringify({ uyeler: ["calisan4", "calisan5"].map((id) => ({ id, isler: [] })) }),
    );
    for (const role of ["calisan4", "calisan5"]) {
      const wt = join(root, ".calisma", role, "sistem");
      mkdirSync(wt, { recursive: true });
      git(wt, "init", "-q", "-b", "main");
      git(wt, "commit", "--allow-empty", "-qm", "ilk");
      git(wt, "checkout", "-qb", `${role}/is`);
    }
    // calisan5 (Bolt) devir notunu dalına commit'ledi; calisan4'ün dalı main ile aynı.
    const bolt = join(root, ".calisma", "calisan5", "sistem");
    writeFileSync(join(bolt, "durum.md"), "yarım iş");
    git(bolt, "add", "-A");
    git(bolt, "commit", "-qm", "devir notu");

    let now = Date.parse("2026-10-20T19:44:00Z");
    const busy = new Set<string>();
    const lastActivity: Record<string, number> = {
      calisan4: now - 4 * MIN,
      calisan5: now - 4 * MIN,
    };
    const sent: string[] = [];
    const news: string[] = [];
    const team: CleanableTeam = {
      measurements: (t) =>
        ["calisan4", "calisan5"].map((id) => ({
          id,
          open: true,
          busy: busy.has(id),
          context: 230_000,
          bostaMs: t - lastActivity[id]!,
          pendingHelper: 0,
        })),
      submit: (id, text) => {
        sent.push(`${id}: ${text.slice(0, 19)}`);
        return true;
      },
      newSession: (id) => {
        news.push(id);
        return true;
      },
    };
    const t = new SessionCleaner(team, {
      settingFile: join(root, "temizlik.json"),
      resetBlocker: resetBlocker(root, stateDir),
      submitPending: submitPending(root),
    });

    t.tick(now); // ikisine de devir notu
    expect(sent).toEqual(["calisan4: [Mensyn] You are id", "calisan5: [Mensyn] You are id"]);
    lastActivity.calisan4 = lastActivity.calisan5 = now + MIN; // notu yazdılar
    now += 4 * MIN + 1000;
    t.tick(now);
    expect(news).toEqual(["calisan4", "calisan5"]);

    // Yeni oturum açılırken (meşgul) beklenir; açılıp boşa düşünce yalnız Bolt'a devam.
    busy.add("calisan5");
    now += CONTINUE_DELAY_MS;
    t.tick(now);
    expect(sent).toHaveLength(2);
    busy.delete("calisan5");
    now += 1000;
    t.tick(now);
    expect(sent.slice(2)).toEqual(["calisan5: [Mensyn] [continue]"]);
    expect(t.kayitlar.find((k) => k.event === "devam")?.detail).toBe("calisan5/is (1 commit)");
    now += 10 * MIN;
    t.tick(now);
    expect(sent).toHaveLength(3);
  });
});

describe("otomatik sıfırlama terminal sunucusuna bağlı (kok verilince)", () => {
  const root = mkdtempSync(join(tmpdir(), "oto-sifirla-sunucu-"));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const wait = async <T>(f: () => T, ms = 20_000): Promise<NonNullable<T>> => {
    const last = Date.now() + ms;
    for (;;) {
      const v = f();
      if (v) return v as NonNullable<T>;
      if (Date.now() > last) throw new Error("zaman aşımı");
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  it("boştaki 180k çalışan: devir notu gider, not sonrası boşa düşünce yeni oturum açılır", async () => {
    const stateDir = join(root, "ekip");
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(
      join(stateDir, "farkindalik.json"),
      JSON.stringify({ uyeler: [{ id: "calisan1", isler: [] }] }),
    );
    // Testte kısa boşta süresi (en az 0,1 dk).
    writeFileSync(join(stateDir, "temizlik.json"), JSON.stringify({ sifirlaBostaDk: 0.1 }));
    let lastActivity = Date.now() - 4 * MIN;
    let handoverTime = 0;
    const news: string[] = [];
    const fake = {
      snapshot: () => [{ id: "calisan1", open: true, lastOutputAt: 0, busy: false }],
      measurements: (now: number) => [
        {
          id: "calisan1",
          open: true,
          busy: false,
          context: 180_000,
          bostaMs: now - lastActivity,
          pendingHelper: 0,
        },
      ],
      messages: () => [],
      addressList: () => [],
      submit: (_id: string, text: string) => {
        if (text.startsWith("[Mensyn] You are idle")) handoverTime = Date.now();
        return true;
      },
      newSession: (id: string) => {
        news.push(id);
        return true;
      },
      yenileHepsi: () => {},
      stopAll: () => {},
      get: () => undefined,
    } as unknown as TeamTerminals;
    const silent = { info() {}, warn() {}, error() {} } as unknown as Logger;
    const server = await openTerminalServer(fake, {
      stateDir,
      log: silent,
      commit: null,
      cleanup: { intervalMs: 50 },
      kok: root,
    });
    try {
      await wait(() => handoverTime);
      expect(news).toEqual([]);
      // üye notu yazdı: devirden 5 sn sonra etkinlik, ardından 6 sn boşta
      await new Promise((r) => setTimeout(r, 5_500));
      lastActivity = Date.now();
      await wait(() => news.length > 0);
      expect(news).toEqual(["calisan1"]);
    } finally {
      await server.kapat();
    }
  }, 60_000);
});
