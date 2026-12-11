import { execSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { terminalRoleList } from "@workspace/shared";
import type { Logger } from "../logger";
import { JsonlQueue, sessionFile, sessionSummary } from "./activity";
import {
  WAITING_MS,
  CLEANUP_DEFAULT,
  SessionCleaner,
  contextLevel,
  emptyCleanup,
  readCleanupSetting,
  cleanupDecision,
  type CleanableTeam,
  type MemberMeasurement,
  warningMessage,
} from "./session-cleanup";
import { TeamTerminals, saveSession, readSessions, writeRoleFiles } from "./terminals";

const setting = CLEANUP_DEFAULT;
const MIN = 60_000;
const measure = (o: Partial<MemberMeasurement>): MemberMeasurement => ({
  open: true,
  busy: false,
  context: 300_000,
  bostaMs: 16 * MIN,
  ...o,
});

describe("bağlam ölçümü (transcript)", () => {
  it("son ana zincir asistan kaydının usage toplamı; yan zincir sayılmaz", () => {
    const s = (o: object) => JSON.stringify(o);
    const summary = sessionSummary([
      s({
        type: "assistant",
        timestamp: "2026-10-09T10:00:00Z",
        message: {
          stop_reason: "end_turn",
          usage: {
            input_tokens: 5,
            cache_read_input_tokens: 100_000,
            cache_creation_input_tokens: 2_000,
          },
        },
      }),
      s({
        type: "assistant",
        isSidechain: true,
        timestamp: "2026-10-09T10:01:00Z",
        message: { usage: { input_tokens: 999_999 } },
      }),
      s({ type: "user", timestamp: "2026-10-09T10:02:00Z", message: { content: "selam" } }),
    ]);
    expect(summary.context).toBe(102_005);
    expect(summary.lastRecord).toBe("2026-10-09T10:02:00Z");
  });
});

describe("temizlik kararı", () => {
  it("eşik altında ya da boşta değilken bir şey yapmaz", () => {
    expect(
      cleanupDecision(emptyCleanup(), measure({ context: 100_000 }), setting, 0).action,
    ).toBeNull();
    expect(
      cleanupDecision(emptyCleanup(), measure({ bostaMs: 10 * MIN }), setting, 0).action,
    ).toBeNull();
    expect(cleanupDecision(emptyCleanup(), measure({ open: false }), setting, 0).action).toBeNull();
    expect(
      cleanupDecision(emptyCleanup(), measure({}), { ...setting, open: false }, 0).action,
    ).toBeNull();
  });

  it("boşta + eşik üstü → özetle; eski ölçümle yeniden özetlemez, yeni büyük ölçümde bekleme sonrası yine özetler", () => {
    let r = cleanupDecision(emptyCleanup(), measure({}), setting, 0);
    expect(r.action).toEqual({ kind: "temizle" });
    // sıkıştırmadan sonra yeni asistan kaydı yok: ölçüm eski değerde, bekleme bitse de sayılmaz
    r = cleanupDecision(r.status, measure({}), setting, 5 * MIN);
    expect(r.action).toBeNull();
    r = cleanupDecision(r.status, measure({}), setting, WAITING_MS + 1);
    expect(r.action).toBeNull();
    // yeni kayıt geldi (küçük), sonra yine büyüdü
    r = cleanupDecision(r.status, measure({ context: 30_000 }), setting, WAITING_MS + 2);
    expect(r.status.cleanedContext).toBeNull();
    expect(
      cleanupDecision(r.status, measure({ context: 260_000 }), setting, WAITING_MS + 3).action,
    ).toEqual({
      kind: "temizle",
    });
  });

  it("meşgul + üst eşik → bir kez uyarı; eşik altına inince yeniden uyarılabilir; temizlemez", () => {
    let r = cleanupDecision(emptyCleanup(), measure({ busy: true, context: 460_000 }), setting, 0);
    expect(r.action).toEqual({ kind: "uyar" });
    r = cleanupDecision(r.status, measure({ busy: true, context: 470_000 }), setting, 1000);
    expect(r.action).toBeNull();
    r = cleanupDecision(r.status, measure({ busy: true, context: 20_000 }), setting, 2000);
    expect(r.status.warned).toBe(false);
  });

  it("uyarı notu kendi worktree'sine yazdırır; ana checkout'u adres göstermez", () => {
    const m = warningMessage(320_000);
    expect(m).toMatch(/in your own worktree/);
    expect(m).toMatch(/do not write to the main checkout/);
    expect(m).toMatch(/Keep working/);
    expect(m).not.toMatch(/ dur;/);
    expect(m).not.toMatch(/the repo's deposit/);
  });

  it("seviye ve ayar dosyası", () => {
    expect(contextLevel(100_000, setting)).toBe("normal");
    expect(contextLevel(282_000, setting)).toBe("esik");
    expect(contextLevel(460_000, setting)).toBe("uyari");
    const dir = mkdtempSync(join(tmpdir(), "temizlik-ayar-"));
    const f = join(dir, "temizlik.json");
    writeFileSync(f, JSON.stringify({ esik: 120_000, bostaDk: "x", acik: false }));
    expect(readCleanupSetting(f)).toEqual({ ...setting, esik: 120_000, open: false });
    expect(readCleanupSetting(join(dir, "yok.json"))).toEqual(setting);
    rmSync(dir, { recursive: true, force: true });
  });
});

// Uçtan uca: sahte transcript (jsonl) + sahte pty + gerçek SessionStart kancası. Rol ayar dosyasındaki
// kanca komutu, Claude Code'un verdiği stdin JSON'uyla çalıştırılır; oturumlar.json güncellenir ve
// bağlam etiketi (TeamTerminals.sessionOf → oturum dosyası) yeni dosyadan ölçülür.
describe("oturum temizliği uçtan uca (sahte jsonl + sahte kanca girdisi)", () => {
  const root = mkdtempSync(join(tmpdir(), "temizlik-e2e-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const projects = join(root, "projects");
  const project = join(projects, "C--workspace");
  mkdirSync(project, { recursive: true });
  const line = (o: object) => `${JSON.stringify(o)}\n`;
  const iso = (ms: number) => new Date(ms).toISOString();
  const assistant = (ms: number, token: number) =>
    line({
      type: "assistant",
      timestamp: iso(ms),
      message: { stop_reason: "end_turn", usage: { input_tokens: token } },
    });

  it("rol ayarında SessionStart kancası (startup|clear|compact) var; ayar dosyası role özel", () => {
    const dir = join(root, "ayar");
    mkdirSync(dir);
    for (const role of terminalRoleList()) {
      const { settings } = writeRoleFiles(dir, role, { sessionHook: true });
      const a = JSON.parse(readFileSync(settings, "utf8"));
      expect(a.crossSessionInbound).toBe("accept");
      expect(a.hooks.SessionStart[0].matcher).toBe("startup|clear|compact");
      expect(a.hooks.SessionStart[0].hooks[0].command).toMatch(new RegExp(` ${role.id}$`));
    }
    const hookless = JSON.parse(
      readFileSync(writeRoleFiles(dir, terminalRoleList()[0]!).settings, "utf8"),
    );
    expect(hookless.hooks).toBeUndefined();
  });

  it("eşik → /compact → eski ölçüm gizlenir, yeniden özetlenmez → yeni kayıttan ölçülür", () => {
    const data = join(root, "veri");
    const stateDir = join(data, "ekip");
    const role = terminalRoleList().find((r) => r.id === "calisan2")!;
    const silent = { info() {}, warn() {}, error() {} } as unknown as Logger;
    const team = new TeamTerminals("C:\\workspace", data, silent);
    const { settings } = team.writeRoleFiles(role);
    const command: string = JSON.parse(readFileSync(settings, "utf8")).hooks.SessionStart[0]
      .hooks[0].command;
    const hook = (source: string, sid: string) =>
      execSync(command, {
        windowsHide: true,
        input: JSON.stringify({ session_id: sid, source, hook_event_name: "SessionStart" }),
        encoding: "utf8",
      });

    let now = Date.parse("2026-10-09T12:00:00Z");
    saveSession(stateDir, "calisan1", "baska-rol"); // diğer rolün satırı korunmalı
    expect(hook("startup", "oturum-1")).toBe(""); // çıktı bağlama eklenir; boş kalmalı
    const file = join(project, "oturum-1.jsonl");
    writeFileSync(file, assistant(now - 20 * MIN, 282_000));

    const queue = new JsonlQueue();
    const sent: string[] = [];
    const cleanable: CleanableTeam = {
      measurements: (t) => {
        const sid = team.sessionOf("calisan2");
        const o = queue.oku(sid ? sessionFile("C:\\workspace", sid, projects) : null);
        const last = o?.lastRecord ? Date.parse(o.lastRecord) : 0;
        return [
          {
            id: "calisan2",
            open: true,
            busy: false,
            context: o?.context ?? null,
            bostaMs: t - last,
          },
        ];
      },
      submit: (_id, text) => {
        sent.push(text);
        // sahte pty: Claude Code /compact aynı oturumda özetler, SessionStart(compact) kancası çalışır
        if (text === "/compact") hook("compact", "oturum-1");
        return true;
      },
    };
    const t = new SessionCleaner(cleanable, { settingFile: join(root, "temizlik.json") });

    t.tick(now);
    expect(sent).toEqual(["/compact"]); // not mesajı yok
    expect(t.indicator("calisan2").level).toBe("normal"); // eski ölçüm gösterilmez
    expect(readSessions(stateDir)).toEqual({ calisan1: "baska-rol", calisan2: "oturum-1" });

    // yeni asistan kaydı yokken bekleme bitse de yeniden özetlenmez
    now += 40 * MIN;
    t.tick(now);
    expect(sent).toEqual(["/compact"]);

    // özet sonrası ilk yanıt: küçük bağlam ölçülür
    appendFileSync(file, assistant(now - 20 * MIN, 9_000));
    now += 1000;
    t.tick(now);
    expect(t.indicator("calisan2").context).toBe(9_000);
    expect(t.kayitlar.map((k) => k.event)).toEqual(["temizlendi"]);

    // özet yeni oturum kimliği verirse kanca onu da yazar; resume yazmaz
    hook("compact", "oturum-2");
    expect(team.sessionOf("calisan2")).toBe("oturum-2");
    hook("resume", "baska");
    expect(team.sessionOf("calisan2")).toBe("oturum-2");
  });
});
