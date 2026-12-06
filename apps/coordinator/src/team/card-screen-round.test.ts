// Yeni oturumun ilk mesajı konuşma kaydına ~5 sn geç düşüyor; o arada terminal "Crafting… · esc to
// interrupt" gösterirken kart BOŞTA kalıyordu (2026-11-27 16:48:06–16:48:11, Mochi, canlı izleme:
// veri\gecici\kart-bos-durum\izleme2.ndjson). Kayıttan durum çıkmazsa koordinatör ekrana bakar.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { getTeamActivity, openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { createLogger } from "../logger";
import { screenRunning } from "./permission-screen";
import { resetTeamActivity, writeTeamActivity } from "./queue-dispatcher";
import {
  TOKEN_TITLE,
  infoFile,
  type ServerMessage,
  type MemberStatus,
} from "./terminal-server";
import { RemoteTeam } from "./remote-team";

const LINE = "─".repeat(200);

/** Gerçek ekran (Mochi, 16:48:07): yenilenen oturuma devam mesajı gitti, kayıt henüz yok. */
const NEW_SESSION_SCREEN = [
  " ▐▛███▛█   Claude Code v2.1.332",
  "▝▜██████▀  Fable 5.2 · Claude Max",
  " ▝▝   ▝▝   C:\\workspace",
  "❯ [Workspace] [devam] Oturumun yenilendi. Worktree'nde teslim edilmemiş iş var (calisan6/j3-enkoder-yonu (2 commit), calisan6/kart-3b-renk-poz (1 commit)). Deponun .memory\\status.md dosyasındaki devir notunu ve son commit'leri",
  "  oku; iş yarımsa bitir ve calisma teslim ile birleştir, sonucu koordinatöre yaz. İş onay kartında bekliyorsa ya da yapılacak bir şey yoksa hiçbir şey yapma.",
  "· Crafting… (1s · thinking)",
  `${LINE} calisan6 ─`,
  "❯ ",
  LINE,
  "  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt",
].join("\n");

/** Gerçek ekran (Mochi, 16:32:39): uzun tur, gösterge satırı. */
const LONG_TURN_SCREEN = [
  "✽ Skedaddling… (5m 11s · ↓ 1.9k tokens)",
  "  ⎿  Tip: Use /btw to ask a side question without interrupting Claude",
  `${LINE} calisan6 ─`,
  "❯ ",
  LINE,
].join("\n");

/** Gerçek ekran (Mochi, 16:36:24): tur bitti, giriş kutusunda yazılmış ama gönderilmemiş metin. */
const IDLE_SCREEN = [
  "  İş bitti, açık sürecim yok. Kart #156'dan düzeltme notu ya da yeni iş gelene kadar boştayım.",
  "✻ Cooked for 6s · done 7:36 PM",
  `${LINE} calisan6 ─`,
  "❯ renk geçişi ve komut pozuna devam et",
  LINE,
  "  ⏵⏵ auto mode on (shift+tab to cycle)",
].join("\n");

describe("ekranda süren tur", () => {
  it("gerçek ekranlar: gösterge satırı ve 'esc to interrupt' çalışıyor, biten turun özeti değil", () => {
    expect(screenRunning(NEW_SESSION_SCREEN)).toBe(true);
    expect(screenRunning(LONG_TURN_SCREEN)).toBe(true);
    expect(screenRunning(IDLE_SCREEN)).toBe(false);
    expect(screenRunning("✻ Cogitated for 5m 20s · done 7:32 PM\n❯ \n  ⏵⏵ auto mode on")).toBe(
      false,
    );
  });

  it("gösterge satırının öbür biçimleri, alt bilgi olmadan da (Bolt, 18:16:57–59)", () => {
    // Gerçek ekranların gösterge satırları; alt bilgi satırı çıkarıldı (dar pencerede kırpılabilir).
    expect(screenRunning("❯ [Workspace] [devam] Oturumun yenilendi.\n✻ Ebbing…\n❯ ")).toBe(true);
    expect(
      screenRunning(
        "  Running 1 shell command…\n✻ Ebbing… (running PreToolUse hook · 3s · ↓ 191 tokens · thinking)\n❯ ",
      ),
    ).toBe(true);
    // Araç satırı ("Running 1 shell command…") tek başına gösterge değildir.
    expect(screenRunning("  Running 1 shell command…\n❯ ")).toBe(false);
  });
});

async function wait<T>(fn: () => T | undefined | null | false, ms = 5000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("kayıt yokken ekrandaki tur kartta görünür (koordinatör, uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-kart-ekran-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("yeni oturumun ilk mesajı: kayıt dosyası yokken düşünüyor, tur bitince boşta", async () => {
    resetTeamActivity();
    const key = "anahtar";
    const wss = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
    });
    await new Promise((r) => wss.once("listening", r));
    const port = (wss.address() as { port: number }).port;
    let member: MemberStatus = { id: "calisan6", open: true, lastOutputAt: 0, busy: false };
    let screen = IDLE_SCREEN;
    let flowing = false;
    const status = (): ServerMessage => ({
      t: "durum",
      commit: "eski",
      pid: process.pid,
      members: [member],
      messages: [],
      adresler: [],
    });
    const checks = new Set<WebSocket>();
    wss.on("connection", (ws, req) => {
      if (req.url?.startsWith("/terminal/")) {
        ws.send(JSON.stringify({ t: "boyut", c: 240, r: 32 }));
        ws.send(JSON.stringify({ t: "o", d: screen.replace(/\n/g, "\r\n") }));
        return;
      }
      checks.add(ws);
      ws.send(JSON.stringify(status()));
    });
    // Terminal sunucusu gibi: durum 100 ms'de bir; tur sürerken gösterge sürekli çıktı verir.
    const broadcast = setInterval(() => {
      if (flowing) member = { ...member, lastOutputAt: Date.now() };
      for (const ws of checks) ws.send(JSON.stringify(status()));
    }, 100);
    writeFileSync(
      infoFile(tmp),
      JSON.stringify({ pid: process.pid, port, anahtar: key, commit: "eski", baslangic: "" }),
    );
    const projects = join(tmp, "projects");
    mkdirSync(join(projects, tmp.replace(/[^a-zA-Z0-9]/g, "-")), { recursive: true });
    // Yeni oturum: kimlik kayıtlı, konuşma kaydı dosyası henüz yazılmadı.
    writeFileSync(join(tmp, "oturumlar.json"), JSON.stringify({ calisan6: "yeni-oturum" }));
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
    const write = setInterval(() => writeTeamActivity(db, team), 100);
    const card = () => getTeamActivity(db)?.members.calisan6;
    try {
      await wait(() => team.bagli);
      await wait(() => card());
      expect(card()?.action).toBeUndefined();
      // Ali'nin yazması gibi çıktı (giriş kutusu), tur yok: boşta kalır.
      flowing = true;
      await new Promise((r) => setTimeout(r, 1500));
      expect(card()?.action).toBeUndefined();
      // Mesaj gönderildi: ekranda "Crafting… · esc to interrupt", kayıt henüz yok.
      const submission = Date.now();
      screen = NEW_SESSION_SCREEN;
      const k = await wait(() => (card()?.action?.kind === "dusunuyor" ? card() : null));
      expect(Date.now() - submission).toBeLessThan(2000);
      expect(k.running).toBe(true);
      // Tur bitti, terminal sustu: boşta.
      screen = IDLE_SCREEN;
      flowing = false;
      await wait(() => card() && !card()!.action);
      expect(card()?.running).toBe(false);
    } finally {
      clearInterval(write);
      clearInterval(broadcast);
      team.stop();
      for (const ws of wss.clients) ws.terminate();
      await new Promise((r) => wss.close(r));
      sqlite.close();
    }
  }, 20_000);
});
