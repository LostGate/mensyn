import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  Options,
  SDKMessage,
  SDKUserMessage,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase, type Db, type TeamDelivered } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { teamRoleList } from "@workspace/shared";
import type { Logger } from "../logger";
import { CoordinatorSession } from "./coordinator-session";
import { AwarenessLoop, LIVE_VIEW_MAX_AGE_MS, type StatusView } from "./awareness-run";
import type { HeavyTaskStatus } from "./heavy-job-status";
import { TEAM_LINE_UNCHANGED, liveTeamLineBody, nextTeamLine, teamLineBody } from "./team-line";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;

function view(over: Partial<StatusView> = {}): StatusView {
  return {
    guncellendi: "2026-12-07T10:00:00.000Z",
    bagli: true,
    uyeler: [
      {
        id: "calisan1",
        label: "Pixel",
        durum: "calisiyor",
        sonEtkinlik: "2026-12-07T09:59:00.000Z",
        isler: [
          {
            proje: "workspace",
            ozet: "Koordinatör derin düşün seçicisi",
            verildi: "2026-12-07T09:00:00.000Z",
          },
          { proje: "robot-projesi", ozet: "Kalibrasyon raporu", verildi: "2026-12-07T09:30:00.000Z" },
        ],
      },
      { id: "calisan2", label: "Byte", durum: "bosta", sonEtkinlik: null, isler: [] },
      {
        id: "calisan3",
        label: "Nova",
        durum: "bosta",
        delivered: { no: 12, card: false } as TeamDelivered,
        sonEtkinlik: null,
        isler: [],
      },
      { id: "calisan4", label: "Luna", durum: "onay", sonEtkinlik: null, isler: [] },
    ],
    uyarilar: [],
    sonGuncelleme: null,
    sonOlaylar: [{ tur: "x", metin: "eski olay", zaman: "2026-12-07T09:00:00.000Z" }],
    kalici: {} as StatusView["kalici"],
    ...over,
  };
}

const heavy = (over: Partial<HeavyTaskStatus> = {}): HeavyTaskStatus =>
  ({ sira: [], birakilan: [], slot: 1, odak: { acik: false }, ...over }) as HeavyTaskStatus;

describe("canlı ekip satırı (gövde)", () => {
  it("üye başına tek satır: boşta/meşgul, iş, kuyruk, teslim; son olay ve zaman yok", () => {
    const b = teamLineBody(view(), heavy())!;
    const lines = b.split("\n");
    expect(lines).toEqual([
      "- Pixel @calisan1: meşgul · workspace: Koordinatör derin düşün seçicisi · kuyruk +1",
      "- Byte @calisan2: boşta",
      "- Nova @calisan3: boşta · #12 teslim etti, inceleme bekliyor",
      "- Luna @calisan4: meşgul · ONAY BEKLİYOR",
    ]);
    expect(b).not.toContain("eski olay");
    expect(b).not.toContain("Ağır iş");
    expect(b).not.toContain("Uyarı");
  });

  it("turu bitmiş açık görev: boşta, başlamadı/durdu ibaresi (meşgul değil)", () => {
    const base = view().uyeler[1]!;
    const b = teamLineBody(
      view({
        uyeler: [
          {
            ...base,
            id: "calisan1",
            label: "Pixel",
            openTask: {
              no: 244,
              title: "Yaşam döngüsü",
              started: false,
              done: 0,
              total: 5,
              since: "",
            },
          },
          { ...base, openTask: { no: 245, title: "Aletler", started: true, since: "" } },
        ],
      }),
      heavy(),
    )!;
    expect(b.split("\n")).toEqual([
      "- Pixel @calisan1: boşta · #244 görev açık, başlamadı 0/5, teslim yok",
      "- Byte @calisan2: boşta · #245 görev açık, durdu, teslim yok",
    ]);
  });

  it("ağır iş sırası ve uyarı varsa eklenir; uzun özet tek satıra kesilir", () => {
    const v = view({ uyarilar: ["Claude Code sürümü eski"] });
    v.uyeler[1]!.isler = [{ proje: null, ozet: "a".repeat(200), verildi: "" }];
    const b = teamLineBody(
      v,
      heavy({
        sira: [
          { calisiyor: true, pid: 1, etiket: "test", rol: "calisan5", proje: "workspace" },
          { calisiyor: false, pid: 2, cmd: "npm run build" },
        ] as unknown as HeavyTaskStatus["sira"],
      }),
    )!;
    expect(b).toMatch(/^- Byte @calisan2: boşta · genel: a{89}…$/m);
    expect(b).toMatch(/^Ağır iş: çalışıyor test \(.+, workspace\) · 1 sırada$/m);
    expect(b).toContain("Uyarı: Claude Code sürümü eski");
  });

  it("terminal sunucusuna bağlı değilse üye listesi yerine tek uyarı; durum yoksa null", () => {
    expect(teamLineBody(view({ bagli: false }), null)).toContain("bağlı değil");
    expect(teamLineBody(null, heavy())).toBeNull();
  });

  it("değişmediyse tek kelime; durum kaybolursa satır yok ve sonraki tam gider", () => {
    const a = nextTeamLine("X", null, "14:05");
    expect(a.text).toBe("[Ekip · 14:05 · canlı durum, `team status` gerekmez]\nX");
    const b = nextTeamLine("X", a.lastSent, "14:06");
    expect(b.text).toBe(TEAM_LINE_UNCHANGED);
    const c = nextTeamLine(null, b.lastSent, "14:07");
    expect(c).toEqual({ text: null, lastSent: null });
    expect(nextTeamLine("X", c.lastSent, "14:08").text).toContain("X");
  });

  it("canlı gövde: bayat durumda null; ağır iş okunamazsa satır yine gelir", () => {
    expect(liveTeamLineBody(null, log)).toBeNull();
    expect(liveTeamLineBody({ liveView: () => null }, log)).toBeNull();
    const b = liveTeamLineBody({ liveView: () => view() }, log, () => {
      throw new Error("yok");
    });
    expect(b).toContain("- Byte @calisan2: boşta");
  });
});

describe("farkındalık döngüsünün canlı durumu", () => {
  it("tikten sonra bellekte; döngü durunca bayat sayılır (satır gitmez, team status çalıştırılır)", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-canli-durum-"));
    let now = Date.parse("2026-12-07T10:00:00Z");
    const loop = new AwarenessLoop({
      dosya: join(dir, "farkindalik.json"),
      roles: [{ id: "calisan2", label: "Byte" }],
      bagli: () => true,
      members: () => [{ id: "calisan2", open: true, busy: false, lastOutputAt: now }],
      memberMessages: () => [],
      oturumlar: () => [],
      guncelleme: () => null,
      depolar: () => [],
      log: { warn: () => {}, error: () => {} },
      now: () => now,
    });
    try {
      expect(loop.liveView()).toBeNull();
      loop.tick();
      expect(teamLineBody(loop.liveView(), null)).toBe("- Byte @calisan2: boşta");
      now += LIVE_VIEW_MAX_AGE_MS + 1;
      expect(loop.liveView()).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** Elle sürülen sahte SDK sorgusu (coordinator-session.test.ts ile aynı). */
function fakeQuery() {
  const calls: { options: Options; inputs: SDKUserMessage[]; end: () => void }[] = [];
  const query = ((params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    let done = false;
    let wake: (() => void) | null = null;
    const call = {
      options: params.options,
      inputs: [] as SDKUserMessage[],
      end: () => {
        done = true;
        wake?.();
      },
    };
    calls.push(call);
    void (async () => {
      for await (const m of params.prompt) call.inputs.push(m);
    })();
    const gen = (async function* () {
      while (!done) await new Promise<void>((r) => (wake = r));
      yield* [] as SDKMessage[];
    })();
    return Object.assign(gen, { interrupt: vi.fn(async () => undefined), close: () => call.end() });
  }) as unknown as typeof sdkQuery;
  return { query, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("koordinatöre giden mesajda canlı ekip satırı", () => {
  let dir: string;
  let db: Db;
  let close: () => void;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-ekip-satiri-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function session(query: typeof sdkQuery, line: () => string | null) {
    const sessions: Record<string, string> = {};
    return new CoordinatorSession({
      role: teamRoleList().find((r) => r.id === "koordinator")!,
      db,
      log,
      repo: {
        workspaceRoot: "C:/workspace",
        sessionOf: (id) => sessions[id],
        saveSession: (id, s) => (sessions[id] = s),
        writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "a.json") }),
      },
      query,
      extraPath: () => null,
      teamLine: line,
    });
  }

  it("kullanıcı mesajına güncel satır; aynı durumda 'değişmedi'; değişince yeniden tam; dil satırı en sonda", async () => {
    const { query, calls } = fakeQuery();
    let current = teamLineBody(view(), heavy());
    const o = session(query, () => current);
    o.start();
    o.gonder("Byte'a bir iş ver");
    o.gonder("tamam");
    current = teamLineBody(view({ uyarilar: ["yeni uyarı"] }), heavy());
    o.gonder("şimdi ne durumda?");
    await tick();
    const c = calls[0]!.inputs.map((m) => m.message.content as string);
    expect(c[0]).toMatch(/^Byte'a bir iş ver\n\n\[Ekip · \d\d:\d\d · canlı durum/);
    expect(c[0]).toContain("- Byte @calisan2: boşta");
    expect(c[0]!.indexOf("[Ekip")).toBeLessThan(c[0]!.indexOf("[Sistem · cevap dili"));
    expect(c[1]).toContain(TEAM_LINE_UNCHANGED);
    expect(c[1]).not.toContain("@calisan2");
    expect(c[2]).toContain("Uyarı: yeni uyarı");
    o.stop();
  });

  it("sistem/kuyruk mesajına eklenmez; durum yoksa satır yok", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query, () => null);
    o.start();
    o.gonder("merhaba");
    await tick();
    expect(calls[0]!.inputs[0]!.message.content as string).not.toContain("[Ekip");
    o.stop();

    const second = fakeQuery();
    const p = session(second.query, () => "- Byte @calisan2: boşta");
    p.start();
    p.submit("[Queue] next task: fix the build");
    await tick();
    expect(second.calls[0]!.inputs[0]!.message.content as string).not.toContain("[Ekip");
    p.stop();
  });

  it("yeni oturumda 'değişmedi' değil tam satır gider", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query, () => "- Byte @calisan2: boşta");
    o.start();
    o.gonder("bir");
    o.gonder("bir daha");
    await tick();
    expect(calls[0]!.inputs[1]!.message.content as string).toContain(TEAM_LINE_UNCHANGED);
    o.yenile("bağlam eşiği");
    o.gonder("iki");
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.inputs[0]!.message.content as string).toContain("- Byte @calisan2: boşta");
    o.stop();
  });
});
