// Gece otomatik özetleme (2026-10-18 olayı): bilgisayar son işten 3 dk sonra uyudu, 15 dk boşta şartı
// hiç dolmadı, 400k'lık oturumlar sabaha kadar özetlenmedi. Özetlenmeyi bekleyen oturum varken uyku
// engellenir; "Conversation compacted" kaydından sonra eski bağlam sayılmaz ve engel kalkar.
// Uçtan uca: gerçek transcript (jsonl) → terminal sunucusu (sahte ekip) → koordinatör istemcisi (UzakEkip).
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Logger } from "../logger";
import { JsonlQueue, sessionSummary } from "./activity";
import {
  WAITING_MS,
  CLEANUP_DEFAULT,
  emptyCleanup,
  cleanupWaiting,
  type MemberMeasurement,
} from "./session-cleanup";
import { openTerminalServer } from "./terminal-server";
import type { TeamTerminals } from "./terminals";
import { RemoteTeam } from "./remote-team";

const MIN = 60_000;
const setting = CLEANUP_DEFAULT;
const line = (o: object) => `${JSON.stringify(o)}\n`;
const assistant = (time: string, token: number) =>
  line({
    type: "assistant",
    timestamp: time,
    message: { stop_reason: "end_turn", usage: { input_tokens: token } },
  });
const summaryLimit = (time: string) =>
  line({
    type: "system",
    subtype: "compact_boundary",
    timestamp: time,
    content: "Conversation compacted",
  });
const measure = (o: Partial<MemberMeasurement>): MemberMeasurement => ({
  open: true,
  busy: false,
  context: 400_000,
  bostaMs: 3 * MIN,
  ...o,
});

async function wait<T>(fn: () => T | undefined | null | false, ms = 10_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("özetleme sınırı ve bekleyen oturum", () => {
  it("compact_boundary'den sonra eski bağlam sayılmaz; yeni asistan kaydı yeniden ölçülür", () => {
    const s = (t: string) => t.trimEnd();
    expect(sessionSummary([s(assistant("2026-10-18T01:49:00Z", 405_000))]).context).toBe(405_000);
    const summary = sessionSummary([
      s(assistant("2026-10-18T01:49:00Z", 405_000)),
      s(summaryLimit("2026-10-18T12:48:35Z")),
    ]);
    expect(summary.context).toBeNull();
    expect(
      sessionSummary([
        s(assistant("2026-10-18T01:49:00Z", 405_000)),
        s(summaryLimit("2026-10-18T12:48:35Z")),
        s(assistant("2026-10-18T12:50:00Z", 64_000)),
      ]).context,
    ).toBe(64_000);
  });

  it("boşta + eşik üstü: 15 dk dolmadan da bekliyor (uyku engellenir); meşgul, küçük, kapalı ya da kapalı ayar beklemez", () => {
    expect(cleanupWaiting(emptyCleanup(), measure({}), setting, 0)).toBe(true);
    expect(cleanupWaiting(emptyCleanup(), measure({ busy: true }), setting, 0)).toBe(false);
    expect(cleanupWaiting(emptyCleanup(), measure({ context: 100_000 }), setting, 0)).toBe(false);
    expect(cleanupWaiting(emptyCleanup(), measure({ context: null }), setting, 0)).toBe(false);
    expect(cleanupWaiting(emptyCleanup(), measure({ open: false }), setting, 0)).toBe(false);
    expect(cleanupWaiting(emptyCleanup(), measure({}), { ...setting, open: false }, 0)).toBe(false);
    // özetlendi: eski ölçüm ve bekleme süresi boyunca uyku engellenmez
    const summarized = { warned: false, waitingEnd: WAITING_MS, cleanedContext: 400_000 };
    expect(cleanupWaiting(summarized, measure({}), setting, 1000)).toBe(false);
    expect(cleanupWaiting(summarized, measure({ context: 300_000 }), setting, 1000)).toBe(false);
    expect(cleanupWaiting(summarized, measure({ context: 300_000 }), setting, WAITING_MS)).toBe(
      true,
    );
  });
});

describe("otomatik özetleme uçtan uca (jsonl → terminal sunucusu → koordinatör)", () => {
  const root = mkdtempSync(join(tmpdir(), "otomatik-ozet-"));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  it("büyük boştaki oturum: önce uyku engellenir, 15 dk dolunca /compact gider, özetten sonra engel kalkar", async () => {
    const stateDir = join(root, "ekip");
    mkdirSync(stateDir, { recursive: true });
    const file = join(root, "oturum.jsonl");
    writeFileSync(file, assistant(new Date(Date.now() - 3 * MIN).toISOString(), 405_000));

    // Sahte ekip: tek rol; ölçüm gerçek transcript'ten, boşta süresi test tarafından ilerletilir.
    const queue = new JsonlQueue();
    let idleMs = 3 * MIN;
    const sent: string[] = [];
    const fake = {
      snapshot: () => [{ id: "calisan1", open: true, lastOutputAt: 0, busy: false }],
      measurements: () => [
        {
          id: "calisan1",
          open: true,
          busy: false,
          context: queue.oku(file)?.context ?? null,
          bostaMs: idleMs,
        },
      ],
      messages: () => [],
      addressList: () => [],
      submit: (_id: string, text: string) => {
        sent.push(text);
        // Claude Code /compact'ı işler: transcript'e özet sınırı düşer.
        if (text === "/compact") appendFileSync(file, summaryLimit(new Date().toISOString()));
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
      intervalMs: 50,
      cleanup: { intervalMs: 50 },
    });
    const team = new RemoteTeam({
      stateDir,
      workspaceRoot: root,
      log: silent,
      startServer: () => {
        throw new Error("sunucu zaten açık; yenisi başlatılmamalı");
      },
    });
    try {
      team.start();
      await wait(() => team.bagli);

      // 3 dk boşta, 405k: henüz özetlenmez ama koordinatör uykuyu engeller (gecenin hatası buydu).
      await wait(() => team.cleanupWaiting());
      expect(sent).toEqual([]);
      expect(team.recentlyActive()).toBe(false); // eski kural tek başına uykuyu engellemezdi

      // 15 dk boşta: /compact gider; özet sınırından sonra bağlam bilinmiyor, engel kalkar.
      idleMs = 16 * MIN;
      await wait(() => sent.length > 0);
      expect(sent).toEqual(["/compact"]);
      await wait(() => !team.cleanupWaiting());
      const member = await wait(() =>
        team.snapshot().find((u) => u.id === "calisan1" && u.context === null),
      );
      expect(member.contextLevel).toBe("normal");

      // Yeniden özetlenmez.
      await new Promise((r) => setTimeout(r, 300));
      expect(sent).toEqual(["/compact"]);
    } finally {
      team.stop();
      await server.kapat();
    }
  }, 60_000);
});
