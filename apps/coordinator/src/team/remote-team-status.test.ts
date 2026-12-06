// Uçtan uca: "çalışıyor" ve eylem koordinatörde (UzakEkip) konuşma kaydından hesaplanır; eski kodla açık
// terminal sunucusu üyeyi boşta bildirse de kart doğru durumu gösterir. Sunucudan yalnız ekranla
// görülen izin istemi alınır. 2026-10-19: canlıda sunucu günlük yenilemeye dek eski koddaydı; başka
// oturumdan gelen mesaj (isMeta) turu başlatmıyordu, kart iş başında "boşta" görünüyordu.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { getTeamActivity, openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { createLogger } from "../logger";
import { PERMISSION_PROMPT_334 } from "./permission-screen.samples";
import { resetTeamActivity, writeTeamActivity } from "./queue-dispatcher";
import {
  TOKEN_TITLE,
  infoFile,
  type ServerMessage,
  type MemberStatus,
} from "./terminal-server";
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
const cross = (body: string) =>
  `<cross-session-message from="uds:\\\\.\\pipe\\x" from-name="koordinator" from-mode="prompting">\n${body}\n</cross-session-message>`;

describe("çalışıyor durumu eski terminal sunucusunda da doğru", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-durum-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("sıfırlanmış oturum → ekip mesajı (isMeta) → 5 sn içinde çalışıyor; izin istemi sunucudan", async () => {
    resetTeamActivity();
    const key = "anahtar";
    const wss = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
    });
    await new Promise((r) => wss.once("listening", r));
    const port = (wss.address() as { port: number }).port;
    // Eski sunucu: üyeyi her zaman boşta bildirir (ekip mesajıyla başlayan turu görmez).
    let member: MemberStatus = { id: "calisan1", open: true, lastOutputAt: 0, busy: false };
    const status = (): ServerMessage => ({
      t: "durum",
      commit: "eski",
      pid: process.pid,
      members: [member],
      messages: [],
      adresler: [],
    });
    const connections = new Set<WebSocket>();
    wss.on("connection", (ws, req) => {
      // Ekran okuması: koordinatör sunucunun "onay"ını kendi ayrıştırmasıyla doğrular.
      if (req.url?.startsWith("/terminal/")) {
        ws.send(JSON.stringify({ t: "boyut", c: 120, r: 40 }));
        ws.send(JSON.stringify({ t: "o", d: PERMISSION_PROMPT_334.replace(/\n/g, "\r\n") }));
        return;
      }
      connections.add(ws);
      ws.send(JSON.stringify(status()));
    });
    const publish = () => {
      for (const ws of connections) ws.send(JSON.stringify(status()));
    };
    writeFileSync(
      infoFile(tmp),
      JSON.stringify({ pid: process.pid, port, anahtar: key, commit: "eski", baslangic: "" }),
    );

    // Oturum yeni sıfırlandı: kimlik kayıtlı, konuşma dosyası henüz yok (ilk mesajla oluşur).
    const projects = join(tmp, "projects");
    const folder = join(projects, tmp.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    const record = join(folder, "oturum-yeni.jsonl");
    writeFileSync(join(tmp, "oturumlar.json"), JSON.stringify({ calisan1: "oturum-yeni" }));

    const { db, sqlite } = openDatabase({
      path: join(tmp, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const team = new RemoteTeam({
      stateDir: tmp,
      workspaceRoot: tmp,
      projectsFolder: projects,
      log: createLogger(join(tmp, "logs"), "test.log"),
      startServer: () => {
        throw new Error("sunucu zaten açık");
      },
    });
    team.start();
    const memberStatus = () => {
      writeTeamActivity(db, team);
      return getTeamActivity(db)!.members.calisan1!;
    };
    try {
      await wait(() => team.bagli);
      expect(memberStatus().running).toBe(false);

      // Koordinatörden iş gelir: Claude Code kaydı isMeta ile yazar.
      const submission = Date.now();
      writeFileSync(
        record,
        line({
          type: "user",
          isMeta: true,
          timestamp: new Date().toISOString(),
          message: { content: cross("[workspace] Kart düzeltmesi. calisma ac sistem kart") },
        }),
      );
      // index.ts ekip etkinliğini 500 ms'de bir yazar.
      const running = await wait(() => memberStatus().running, 5000);
      expect(running).toBe(true);
      expect(Date.now() - submission).toBeLessThan(5000);
      expect(memberStatus().action?.kind).toBe("dusunuyor");
      expect(memberStatus().task).toMatchObject({ title: "Kart düzeltmesi", project: "workspace" });

      // Tur sürerken gelen ikinci mesaj (queued_command eki): çalışıyor kalır, istem güncellenir.
      appendFileSync(
        record,
        line({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: {
            content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }],
            stop_reason: "tool_use",
          },
        }) +
          line({
            type: "attachment",
            timestamp: new Date().toISOString(),
            attachment: {
              type: "queued_command",
              prompt: cross("[workspace] [devam] Ek bulgu: kök nedeni de yaz"),
            },
          }),
      );
      await wait(() => memberStatus().action?.kind === "test");
      expect(memberStatus().running).toBe(true);

      // Tur biter: boşta.
      appendFileSync(
        record,
        line({
          type: "user",
          timestamp: new Date().toISOString(),
          message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
        }) +
          line({
            type: "assistant",
            timestamp: new Date().toISOString(),
            message: { content: [{ type: "text", text: "Bitti." }], stop_reason: "end_turn" },
          }) +
          line({ type: "system", subtype: "turn_duration", timestamp: new Date().toISOString() }),
      );
      await wait(() => memberStatus().running === false);
      expect(memberStatus().action).toBeUndefined();

      // İzin istemi yalnız ekranda görülür: sunucunun bildirdiği "onay", ekranda gerçek istem
      // okununca kartta kalır, çalışıyor sayılmaz.
      const approval = new Date().toISOString();
      member = { ...member, action: { kind: "onay", time: approval } };
      publish();
      await wait(() => memberStatus().action?.kind === "onay", 5000);
      expect(memberStatus().action?.pending).toMatchObject({ kind: "izin", title: "Bash command" });
      expect(memberStatus().running).toBe(false);
    } finally {
      team.stop();
      wss.close();
      sqlite.close();
    }
  });
});
