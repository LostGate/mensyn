import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { terminalRoleList } from "@workspace/shared";
import { sessionSummary, memberAction } from "./activity";
import {
  AGENT_STALE_MS,
  EVENT_HOOK,
  EventRecord,
  REFRESH_MAX_MS,
  REFRESH_HOOKLESS_MS,
  hookStatus,
  eventFile,
  isRefreshing,
} from "./event-hook";
import { writeRoleFiles } from "./terminals";

const ROLE = terminalRoleList()[0]!;
const T0 = Date.parse("2026-10-22T12:00:00Z");
const line = (o: Record<string, unknown>) => `${JSON.stringify(o)}\n`;

describe("olay kancası kaydı", () => {
  it("yardımcı açılır, biter; dosya baştan yazılınca sıfırlanır", () => {
    const dir = mkdtempSync(join(tmpdir(), "olay-"));
    const path = join(dir, "calisan1.olaylar.ndjson");
    const k = new EventRecord(path);
    expect(k.oku().var).toBe(false);
    writeFileSync(path, line({ o: "SessionStart", sid: "s1", ts: T0, kaynak: "startup" }));
    appendFileSync(path, line({ o: "SubagentStart", sid: "s1", id: "a1", ts: T0 + 1000 }));
    appendFileSync(path, line({ o: "SubagentStart", sid: "s1", id: "a2", ts: T0 + 1100 }));
    let z = k.oku();
    expect(z.session).toEqual({ sid: "s1", ts: T0 });
    expect(hookStatus(z, "s1", null, undefined, T0 + 2000).helpers).toBe(2);
    // Yarım satır: sonraki okumada tamamlanır.
    appendFileSync(path, '{"o":"SubagentStop","sid":"s1",');
    expect(hookStatus(k.oku(), "s1", null, undefined, T0 + 2000).helpers).toBe(2);
    appendFileSync(path, '"id":"a1","ts":1}\n');
    z = k.oku();
    expect(hookStatus(z, "s1", null, undefined, T0 + 3000).helpers).toBe(1);
    // Başka oturumun ajanları sayılmaz; bayat ajan düşer.
    expect(hookStatus(z, "s2", null, undefined, T0 + 3000).helpers).toBe(0);
    expect(hookStatus(z, "s1", null, undefined, T0 + AGENT_STALE_MS + 5000).helpers).toBe(0);
    // Yeni oturum dosyayı baştan yazar.
    writeFileSync(path, line({ o: "SessionStart", sid: "s3", ts: T0 + 9000, kaynak: "clear" }));
    z = k.oku();
    expect(z.session?.sid).toBe("s3");
    expect(z.open.size).toBe(0);
  });

  it("aynı boyutta baştan yazılan dosya da yeni oturum sayılır (yenileme bitişi)", () => {
    const path = join(mkdtempSync(join(tmpdir(), "olay-")), "calisan5.olaylar.ndjson");
    const k = new EventRecord(path);
    writeFileSync(path, line({ o: "SessionStart", sid: "s1", ts: T0, kaynak: "startup" }));
    expect(k.oku().session?.ts).toBe(T0);
    // Yeni oturum: aynı uzunlukta satır (kimlik ve zaman aynı uzunlukta).
    writeFileSync(path, line({ o: "SessionStart", sid: "s2", ts: T0 + 2, kaynak: "startup" }));
    // Gerçekte yeni oturum saniyeler sonra yazılır; iki yazım aynı mtime içine düşmesin (kararsızdı).
    const m = statSync(path).mtimeMs + 2000;
    utimesSync(path, new Date(m), new Date(m));
    expect(k.oku().session).toEqual({ sid: "s2", ts: T0 + 2 });
    expect(isRefreshing({ time: T0 + 1 }, k.oku(), T0 + 3)).toBe(false);
  });

  it("konuşma kaydıyla birleşir: hangisi önce bitti derse", () => {
    const z = new EventRecord(join(tmpdir(), "olmayan-olay.ndjson")).oku();
    const summary = {
      arkaPlan: [
        { id: "a1", kind: "ajan", time: new Date(T0).toISOString() },
        { id: "c1", kind: "komut", time: new Date(T0).toISOString() },
      ],
      finishedTasks: [] as string[],
    };
    expect(hookStatus(z, "s1", summary, undefined, T0 + 1000).helpers).toBe(1);
    expect(hookStatus(z, "s1", { ...summary, finishedTasks: ["a1"] }, undefined, T0).helpers).toBe(
      0,
    );
  });

  it("yenileniyor: yeni oturum açılana dek; kanca yoksa kısa süre", () => {
    const y = { time: T0 };
    const none = { var: false, session: null, open: new Map(), biten: new Set<string>() };
    expect(isRefreshing(y, none, T0 + 1000)).toBe(true);
    expect(isRefreshing(y, none, T0 + REFRESH_HOOKLESS_MS + 1)).toBe(false);
    const old = { ...none, var: true, session: { sid: "s0", ts: T0 - 5000 } };
    expect(isRefreshing(y, old, T0 + 10_000)).toBe(true);
    expect(isRefreshing(y, old, T0 + REFRESH_MAX_MS + 1)).toBe(false);
    const fresh = { ...old, session: { sid: "s1", ts: T0 + 2500 } };
    expect(isRefreshing(y, fresh, T0 + 3000)).toBe(false);
    expect(isRefreshing(undefined, old, T0)).toBe(false);
  });

  it("uyeEylemi: yenileniyor önce; tur başlayınca gerçek iş; yardımcı sayısı bekliyor ayrıntısında", () => {
    const open = { open: true, approvalTime: null };
    expect(memberAction(null, { ...open, yenileniyor: true }, T0)?.kind).toBe("yenileniyor");
    const turn = sessionSummary([
      JSON.stringify({
        type: "user",
        timestamp: new Date(T0).toISOString(),
        message: { content: "iş" },
      }),
    ]);
    expect(memberAction(turn, { ...open, yenileniyor: true }, T0 + 500)?.kind).toBe("dusunuyor");
    expect(memberAction(null, { ...open, helpers: 2 }, T0)).toMatchObject({
      kind: "bekliyor",
      detail: "2 subagents",
    });
    expect(memberAction(null, { ...open, helpers: 0 }, T0)).toBeUndefined();
  });
});

describe("olay kancası betiği (uçtan uca)", () => {
  it("rol ayarına SubagentStart/Stop + SessionStart kancası yazılır; betik olayı dosyaya yazar", () => {
    const dir = mkdtempSync(join(tmpdir(), "olay-rol-"));
    const { settings } = writeRoleFiles(dir, ROLE, { sessionHook: true });
    const setting = JSON.parse(readFileSync(settings, "utf8")) as {
      hooks: Record<string, { hooks: { command: string }[] }[]>;
    };
    expect(Object.keys(setting.hooks).sort()).toEqual([
      "PreToolUse",
      "SessionStart",
      "SubagentStart",
      "SubagentStop",
    ]);
    expect(setting.hooks.SessionStart).toHaveLength(2);
    const command = setting.hooks.SubagentStart![0]!.hooks[0]!.command;
    expect(command).toContain("event-hook.mjs");
    expect(readFileSync(join(dir, "event-hook.mjs"), "utf8")).toBe(EVENT_HOOK);
    // Eski ad tek satırlık yönlendirme: açık terminallerin ayarı onu çağırmaya devam eder.
    expect(readFileSync(join(dir, "olay-kancasi.mjs"), "utf8")).toBe(
      'import "./event-hook.mjs"' + ";" + String.fromCharCode(10),
    );
    expect(readFileSync(join(dir, "oturum-kancasi.mjs"), "utf8")).toBe(
      'import "./session-hook.mjs"' + ";" + String.fromCharCode(10),
    );
    expect(readFileSync(join(dir, "is-sahibi-kancasi.mjs"), "utf8")).toBe(
      'import "./task-owner-hook.mjs"' + ";" + String.fromCharCode(10),
    );
    const viaOld = join(dir, "olay-kancasi.mjs");
    execFileSync(process.execPath, [viaOld, join(dir, "shim-test.ndjson")], {
      input: JSON.stringify({ hook_event_name: "SubagentStart", session_id: "s0", agent_id: "a0" }),
      windowsHide: true,
    });
    expect(readFileSync(join(dir, "shim-test.ndjson"), "utf8")).toContain("a0");
    // Kancayı Claude Code gibi çalıştır: girdi stdin'den JSON.
    const [node, script, target] = [...command.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    const run = (input: object) =>
      execFileSync(node!, [script!, target!], { input: JSON.stringify(input), windowsHide: true });
    run({ hook_event_name: "SessionStart", session_id: "s1", source: "startup" });
    run({ hook_event_name: "SubagentStart", session_id: "s1", agent_id: "a1" });
    const path = eventFile(dir, ROLE.id);
    expect(existsSync(path)).toBe(true);
    const z = new EventRecord(path).oku();
    expect(z.session?.sid).toBe("s1");
    expect(hookStatus(z, "s1", null, undefined, Date.now()).helpers).toBe(1);
    run({ hook_event_name: "SubagentStop", session_id: "s1", agent_id: "a1" });
    expect(hookStatus(new EventRecord(path).oku(), "s1", null, undefined, Date.now()).helpers).toBe(
      0,
    );
  });

  it("ağır iş kancası: Bash/PowerShell PreToolUse, nazik'siz tam test koşusunu reddeder", () => {
    const dir = mkdtempSync(join(tmpdir(), "olay-agir-"));
    const { settings } = writeRoleFiles(dir, ROLE, { sessionHook: true });
    const setting = JSON.parse(readFileSync(settings, "utf8")) as {
      hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]>;
    };
    const [entry] = setting.hooks.PreToolUse!;
    expect(entry!.matcher).toBe("Bash|PowerShell");
    const [node, script] = [...entry!.hooks[0]!.command.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    expect(existsSync(script!)).toBe(true);
    const run = (command: string) =>
      execFileSync(node!, [script!], {
        input: JSON.stringify({
          hook_event_name: "PreToolUse",
          tool_name: "Bash",
          tool_input: { command },
        }),
        windowsHide: true,
        encoding: "utf8",
      });
    const reject = JSON.parse(run("npx vitest run")) as {
      hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
    };
    expect(reject.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(reject.hookSpecificOutput.permissionDecisionReason).toContain(
      "throttle run -- npx vitest run",
    );
    expect(run("npx vitest run src/a.test.ts")).toBe("");
    expect(run("nazik calistir -- npx vitest run")).toBe("");
    expect(run("throttle run -- npx vitest run")).toBe("");
  });
});
