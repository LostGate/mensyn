// Uçtan uca: proje koordinatöründen (from-name="koordinator-<proje>") gelen iş ve ardından genel
// koordinatörden gelen "[devam] Elindeki iş bitince incele: …" işi kartta ve ekip durumunda başlık olur.
// 2026-10-20: Haiku ikinci mesajı "yeni iş değil" sanıp YOK dedi; başlık önceki (koordinatör yeniden
// açıldıysa hiç olmayan) işe döndü, Luna'nın kartında "iş:" satırı çıkmadı.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { getTeamActivity, openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { createLogger } from "../logger";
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
const cross = (name: string, body: string) =>
  `Another Claude session sent a message:\n<cross-session-message from="uds:\\\\.\\pipe\\x" from-name="${name}" from-mode="prompting">\n${body}\n</cross-session-message>`;
const teamMessage = (name: string, body: string) =>
  line({
    type: "user",
    isMeta: true,
    timestamp: new Date().toISOString(),
    message: { content: cross(name, body) },
  });
const turnDone = () =>
  line({
    type: "assistant",
    timestamp: new Date().toISOString(),
    message: { content: [{ type: "text", text: "Bitti." }], stop_reason: "end_turn" },
  }) + line({ type: "system", subtype: "turn_duration", timestamp: new Date().toISOString() });

describe("iş başlığı: proje koordinatörü ve art arda gelen işler", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-baslik-uc-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("proje koordinatörünün işi → başlık; ardından [devam] işi → başlık güncellenir", async () => {
    resetTeamActivity();
    const key = "anahtar";
    const wss = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
    });
    await new Promise((r) => wss.once("listening", r));
    const port = (wss.address() as { port: number }).port;
    const status = (): ServerMessage => ({
      t: "durum",
      commit: "eski",
      pid: process.pid,
      members: [{ id: "calisan4", open: true, lastOutputAt: 0, busy: false }],
      messages: [],
      adresler: [],
    });
    wss.on("connection", (ws: WebSocket) => ws.send(JSON.stringify(status())));
    writeFileSync(
      infoFile(tmp),
      JSON.stringify({ pid: process.pid, port, anahtar: key, commit: "eski", baslangic: "" }),
    );
    const projects = join(tmp, "projects");
    const folder = join(projects, tmp.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    const record = join(folder, "oturum-luna.jsonl");
    writeFileSync(join(tmp, "oturumlar.json"), JSON.stringify({ calisan4: "oturum-luna" }));

    // Haiku'nun canlıdaki davranışı: "[devam] Elindeki iş bitince…" mesajına YOK der; belirgin
    // görev olarak sorulunca başlık verir.
    const questions: { govde: string; distinct: boolean | undefined }[] = [];
    const titleQuery = async (body: string, distinct?: boolean) => {
      questions.push({ govde: body, distinct: distinct });
      if (body.includes("sadeleştir")) return "Sohbet ekranı sadeleştirme";
      return distinct ? "Terminal kapanma incelemesi" : null;
    };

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
      titleQuery: titleQuery,
    });
    team.start();
    const member = () => {
      writeTeamActivity(db, team);
      return getTeamActivity(db)!.members.calisan4!;
    };
    try {
      await wait(() => team.bagli);

      // 1) Proje koordinatörü oturumundan iş: proje adı gönderen adından da çıkar.
      writeFileSync(
        record,
        teamMessage(
          "koordinator-workspace",
          "Sohbet ekranını sadeleştir: üstteki kartı kaldır. calisma ac sistem sohbet-sadelestir",
        ),
      );
      await wait(() => member().task?.title === "Sohbet ekranı sadeleştirme");
      expect(member().task).toMatchObject({ project: "workspace" });

      // 2) Aynı çalışana genel koordinatörden art arda ikinci iş.
      appendFileSync(
        record,
        turnDone() +
          teamMessage(
            "koordinator",
            "[workspace] [devam] Elindeki iş bitince (ya da kısa bir aradan) incele: altı terminal aynı anda kapandı. Kayıtlarla doğrula, düzelt. calisma teslim, 5 satır.",
          ),
      );
      await wait(() => member().task?.title === "Terminal kapanma incelemesi");
      expect(member().task).toMatchObject({ project: "workspace" });
      expect(questions.at(-1)?.distinct).toBe(true);
    } finally {
      team.stop();
      wss.close();
      sqlite.close();
    }
  });
});
