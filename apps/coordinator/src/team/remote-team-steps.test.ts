// Uçtan uca: terminal sunucusu eski kodla (adım akışı olmadan) çalışırken bile kartın adımları
// konuşma kaydından → koordinatör (UzakEkip) → ekip etkinliği kaydına (arayüzün okuduğu) gelir.
// 2026-10-19: canlıda sunucu günlük yenilemeyi beklediği için kartlarda yalnız "Düşünüyor" vardı.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { getTeamActivity, openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Logger } from "../logger";

// Sessiz logger: gerçek dosya logger'ı (pino/file) geçici klasör silindikten sonra yazıp yakalanmamış
// ENOENT veriyordu (2026-12-02 teslim). Test günlüğü okumuyor.
const silent = {
  info() {},
  warn() {},
  debug() {},
  error() {},
  child() {
    return silent;
  },
} as unknown as Logger;
import { resetTeamActivity, writeTeamActivity } from "./queue-dispatcher";
import { TOKEN_TITLE, infoFile, type ServerMessage } from "./terminal-server";
import { RemoteTeam } from "./remote-team";

async function wait<T>(fn: () => T | undefined | null | false, ms = 10_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

const line = (o: object) => `${JSON.stringify(o)}\n`;
const time = (s: number) => new Date(Date.now() - 60_000 + s * 1000).toISOString();

describe("kart adımları eski terminal sunucusunda da akar", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-adim-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

  it("konuşma kaydındaki adımlar ekip etkinliğine yazılır, yeni adım geldikçe yenilenir", async () => {
    resetTeamActivity();
    const key = "anahtar";
    const wss = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
    });
    await new Promise((r) => wss.once("listening", r));
    const port = (wss.address() as { port: number }).port;
    // Eski sunucu: üye çalışıyor ama adım alanı yok.
    const status: ServerMessage = {
      t: "durum",
      commit: "eski",
      pid: process.pid,
      members: [{ id: "calisan1", open: true, lastOutputAt: 0, busy: true }],
      messages: [],
      adresler: [],
    };
    wss.on("connection", (ws) => ws.send(JSON.stringify(status)));
    writeFileSync(
      infoFile(tmp),
      JSON.stringify({ pid: process.pid, port, anahtar: key, commit: "eski", baslangic: "" }),
    );

    // calisan1'in oturumu ve Claude Code konuşma kaydı.
    const projects = join(tmp, "projects");
    const record = join(projects, "kok", "oturum-1.jsonl");
    mkdirSync(join(projects, "kok"), { recursive: true });
    writeFileSync(join(tmp, "oturumlar.json"), JSON.stringify({ calisan1: "oturum-1" }));
    const headTurn = time(0);
    writeFileSync(
      record,
      line({ type: "user", timestamp: headTurn, message: { content: "Yeni iş: kartı düzelt" } }) +
        line({
          type: "assistant",
          timestamp: time(1),
          message: {
            content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }],
            stop_reason: "tool_use",
          },
        }),
    );

    const { db, sqlite } = openDatabase({
      path: join(tmp, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const team = new RemoteTeam({
      stateDir: tmp,
      workspaceRoot: tmp,
      projectsFolder: projects,
      log: silent,
      startServer: () => {
        throw new Error("sunucu zaten açık");
      },
    });
    team.start();
    try {
      await wait(() => team.bagli);
      expect(writeTeamActivity(db, team)).toBe(true);
      const first = getTeamActivity(db)!.members.calisan1!.steps!;
      expect(first.map((a) => [a.kind, a.text, a.done])).toEqual([
        ["baslangic", "Started working", true],
        ["komut", "Command: npm test", false],
      ]);

      // Komut biter, dosya düzenlenir: kart bir sonraki yazımda yeni satırı görür.
      appendFileSync(
        record,
        line({
          type: "user",
          timestamp: time(2),
          message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
        }) +
          line({
            type: "assistant",
            timestamp: time(3),
            message: {
              content: [
                {
                  type: "tool_use",
                  id: "t2",
                  name: "Edit",
                  input: { file_path: "C:/w/kart.tsx", old_string: "a", new_string: "b\nc" },
                },
              ],
              stop_reason: "tool_use",
            },
          }),
      );
      expect(writeTeamActivity(db, team)).toBe(true);
      const later = getTeamActivity(db)!.members.calisan1!.steps!;
      expect(later.at(-1)).toMatchObject({ kind: "dosya", text: "kart.tsx", added: 2, removed: 1 });
      expect(later.find((a) => a.id === "t1")?.done).toBe(true);

      // Kartın çalışma süresi sayacı: turun başladığı an (ilk istem) sabit kalır; tur bitince kalkar.
      expect(getTeamActivity(db)!.members.calisan1!.turnStartedAt).toBe(headTurn);
      appendFileSync(
        record,
        line({
          type: "user",
          timestamp: time(4),
          message: { content: [{ type: "tool_result", tool_use_id: "t2", content: "ok" }] },
        }) +
          line({
            type: "assistant",
            timestamp: time(5),
            message: { content: [{ type: "text", text: "Bitti." }], stop_reason: "end_turn" },
          }) +
          line({ type: "system", subtype: "turn_duration", timestamp: time(5) }),
      );
      expect(writeTeamActivity(db, team)).toBe(true);
      expect(getTeamActivity(db)!.members.calisan1!.turnStartedAt).toBeUndefined();
    } finally {
      team.stop();
      wss.close();
      sqlite.close();
    }
  });
});
