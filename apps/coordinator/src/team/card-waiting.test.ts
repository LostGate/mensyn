// Ali'yi bekleyen terminal kartta hemen "bekliyor" görünür (2026-10-30). Gerçek Claude Code 2.1.283
// terminalinde ölçüldü (veri\gecici\kart-soru-bekliyor): soru kartı (AskUserQuestion) cevaplanana dek
// konuşma kaydına yazılmaz, kayıttan hesaplanan durum "düşünüyor" kalır; kart ekrandan okunmalı.
// Koordinatör (UzakEkip) eski sunucuda ekranı kendisi okur; yeni sunucunun ekrandan bulduğu kartı alır.
// Üç durum: soru kartı, izin istemi, düz metinle soru. Cevap verilince kart yeniden çalışıyor olur.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { getTeamActivity, openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { createLogger } from "../logger";
import { QuestionCardWatcher, extractQuestionCard } from "./permission-screen";
import { PERMISSION_PROMPT_334, FAKE_PROMPT_TEXT_334 } from "./permission-screen.samples";
import { resetTeamActivity, writeTeamActivity } from "./queue-dispatcher";
import { TOKEN_TITLE, infoFile, type ServerMessage, type MemberStatus } from "./terminal-server";
import { RemoteTeam } from "./remote-team";

const LINE = "─".repeat(120);

/** Gerçek terminal ekranı: soru kartı açık (deneme oturumu, 2026-10-30 16:05). */
const QUESTION_SCREEN = [
  " ▝▝   ▝▝   C:\\workspace",
  "❯ AskUserQuestion aracıyla bana tek soru sor: soru 'Hangi renk?', başlık 'Renk'.",
  LINE,
  " ☐ Renk ",
  "Hangi renk?",
  "❯ 1. Kırmızı",
  "     Kırmızı",
  "  2. Mavi",
  "     Mavi",
  "  3. Type something.",
  LINE,
  "  4. Chat about this",
  "Enter to select · ↑/↓ to navigate · Esc to cancel",
].join("\n");

/** Cevaptan sonraki ekran: kart kalktı, model çalışıyor. */
const RUNNING_SCREEN = [
  " ▝▝   ▝▝   C:\\workspace",
  "● User answered Claude's questions:",
  "  ⎿  · Hangi renk? → Kırmızı",
  "",
  "✻ Thinking…",
].join("\n");

/**
 * "Hemen": kart, sıradaki yavaş yoldan (boşta sayma 60 sn, farkindalik BOSTA_GECIKME_MS) çok önce
 * değişmeli. Sınır makine yükte (teslimde tam takım + render) de geçecek genişlikte; 1 sn yük altında
 * düşüyordu (2026-12-02).
 */
const INSTANTLY_MS = 5000;

async function wait<T>(fn: () => T | undefined | null | false, ms = 15_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 20));
  }
}

const line = (o: object) => `${JSON.stringify(o)}\n`;
const now = () => new Date().toISOString();

describe("soru kartı izleyicisi (terminal sunucusu)", () => {
  it("kart çizildiği çıktıda görünür, sessizlik beklemez; ekran yalnız yeni çıktıda taranır", () => {
    const k = new QuestionCardWatcher();
    let reading = 0;
    let screen = RUNNING_SCREEN;
    const read = () => (reading++, screen);
    expect(k.oku(1000, read, 1000)).toBeNull();
    // Kart çizildi: aynı anda (çıktıdan 0 ms sonra) görünür.
    screen = QUESTION_SCREEN;
    const sk = k.oku(2000, read, 2000);
    expect(sk?.kart.question?.text).toBe("Hangi renk?");
    expect(sk?.time).toBe(new Date(2000).toISOString());
    // Çıktı yoksa ekran yeniden okunmaz, kart ve ilk görülme anı korunur.
    const before = reading;
    expect(k.oku(2000, read, 9000)?.time).toBe(new Date(2000).toISOString());
    expect(reading).toBe(before);
    // Seçenekte gezinmek (yeni çıktı, kart duruyor) zamanı değiştirmez.
    expect(k.oku(2500, read, 2500)?.time).toBe(new Date(2000).toISOString());
    // Cevap: kart kalkar.
    screen = RUNNING_SCREEN;
    expect(k.oku(3000, read, 3000)).toBeNull();
  });

  it("hiç çıktı vermemiş terminalin ekranı okunmaz", () => {
    const k = new QuestionCardWatcher();
    let read = false;
    expect(
      k.oku(
        0,
        () => {
          read = true;
          return QUESTION_SCREEN;
        },
        1,
      ),
    ).toBeNull();
    expect(read).toBe(false);
  });

  it("gerçek ekrandaki kart ayrıştırılır", () => {
    expect(extractQuestionCard(QUESTION_SCREEN)).toMatchObject({
      kind: "ekran-anket",
      tabs: [],
      question: { text: "Hangi renk?", title: "Renk", multi: false, otherNo: 3 },
    });
  });
});

describe("kart Ali'yi bekleyince hemen bekliyor (koordinatör, uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-kart-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("soru kartı, izin istemi ve düz metinle soru → bekliyor; cevapla → çalışıyor", async () => {
    resetTeamActivity();
    const key = "anahtar";
    const wss = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
    });
    await new Promise((r) => wss.once("listening", r));
    const port = (wss.address() as { port: number }).port;
    let member: MemberStatus = {
      id: "calisan1",
      open: true,
      lastOutputAt: Date.now(),
      busy: false,
    };
    let screen = RUNNING_SCREEN;
    let screenReading = 0;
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
      // Ekran okuması (terminal penceresi gibi): boyut + ekranın serileştirilmiş hâli.
      if (req.url?.startsWith("/terminal/")) {
        screenReading++;
        ws.send(JSON.stringify({ t: "boyut", c: 120, r: 32 }));
        ws.send(JSON.stringify({ t: "o", d: screen.replace(/\n/g, "\r\n") }));
        return;
      }
      checks.add(ws);
      ws.send(JSON.stringify(status()));
    });
    // Terminal sunucusu gibi: durum 100 ms'de bir.
    const broadcast = setInterval(() => {
      for (const ws of checks) ws.send(JSON.stringify(status()));
    }, 100);
    /** Terminal yeni çıktı verdi (ekran değişti). */
    const output = (fresh: string) => {
      screen = fresh;
      member = { ...member, lastOutputAt: Date.now() };
    };
    writeFileSync(
      infoFile(tmp),
      JSON.stringify({ pid: process.pid, port, anahtar: key, commit: "eski", baslangic: "" }),
    );
    const projects = join(tmp, "projects");
    const folder = join(projects, tmp.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    const record = join(folder, "oturum.jsonl");
    writeFileSync(join(tmp, "oturumlar.json"), JSON.stringify({ calisan1: "oturum" }));
    writeFileSync(
      record,
      line({ type: "user", timestamp: now(), message: { content: "Renk sor" } }),
    );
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
    // index.ts gibi: ekip etkinliği 100 ms'de bir yazılır; kart bunu okur.
    const write = setInterval(() => writeTeamActivity(db, team), 100);
    const card = () => getTeamActivity(db)?.members.calisan1;
    try {
      await wait(() => team.bagli);
      await wait(() => card()?.action?.kind === "dusunuyor");
      expect(card()?.running).toBe(true);

      // 1) Soru kartı: konuşma kaydında yok, yalnız ekranda. Eski sunucu bildirmez; koordinatör okur.
      const question = Date.now();
      output(QUESTION_SCREEN);
      const sk = await wait(() => (card()?.action?.kind === "cevap" ? card() : null));
      expect(Date.now() - question).toBeLessThan(INSTANTLY_MS);
      expect(sk.running).toBe(false);
      expect(sk.action?.pending).toMatchObject({ kind: "ekran-anket" });
      // Kart açıkken terminal susar: bekliyor kalır.
      await new Promise((r) => setTimeout(r, 600));
      expect(card()?.action?.kind).toBe("cevap");

      // Cevap: kart kalkar, konuşma kaydına soru + cevap yazılır, model çalışır.
      const answer = Date.now();
      output(RUNNING_SCREEN);
      // Yeni çıktıdan sonra terminal susunca koordinatör ekranı bir kez okur (eski sunucu yolu).
      const readBeforeAnswer = screenReading;
      appendFileSync(
        record,
        line({
          type: "assistant",
          timestamp: now(),
          message: {
            content: [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: {} }],
            stop_reason: "tool_use",
          },
        }) +
          line({
            type: "user",
            timestamp: now(),
            message: { content: [{ type: "tool_result", tool_use_id: "q1", content: "Kırmızı" }] },
          }),
      );
      await wait(() => card()?.running);
      expect(Date.now() - answer).toBeLessThan(INSTANTLY_MS);
      expect(card()?.action?.kind).toBe("dusunuyor");

      // Yeni sunucu kartı ekrandan kendisi bulur: koordinatör ekranı okumadan alır. Önce son çıktının
      // tetiklediği okuma bitsin; yoksa yük altında gecikip bu pencereye düşer (zamanlamaya bağlı olmasın).
      // (Okuma sürerken yenisi başlamaz; bitince "okundu" son çıktıdan yeni olur, çıktı gelene dek okunmaz.)
      await wait(() => screenReading > readBeforeAnswer);
      const readingBefore = screenReading;
      const newServer = Date.now();
      const survey = extractQuestionCard(QUESTION_SCREEN)!;
      member = { ...member, action: { kind: "cevap", time: now(), pending: survey } };
      await wait(() => card()?.action?.kind === "cevap");
      expect(Date.now() - newServer).toBeLessThan(INSTANTLY_MS);
      expect(screenReading).toBe(readingBefore);
      member = { ...member, action: { kind: "dusunuyor", time: now() }, lastOutputAt: Date.now() };
      await wait(() => card()?.running);

      // 2) İzin istemi: sunucu ekranda görür ("onay"); kart bekliyor, çalışmıyor.
      const permission = Date.now();
      appendFileSync(
        record,
        line({
          type: "assistant",
          timestamp: now(),
          message: {
            content: [{ type: "tool_use", id: "b1", name: "Bash", input: { command: "echo x" } }],
            stop_reason: "tool_use",
          },
        }),
      );
      // Eski sunucu ajanın yazdığı "❯ 1. Yes" metnini de istem sanar: koordinatör ekranı kendisi
      // okur, gerçek istem çerçevesi yoksa kart "onay"a geçmez (hayalet izin, 2026-12-03).
      output(FAKE_PROMPT_TEXT_334);
      const fakeBefore = screenReading;
      member = { ...member, action: { kind: "onay", time: now() } };
      await wait(() => screenReading > fakeBefore);
      await new Promise((r) => setTimeout(r, 400));
      expect(card()?.action?.kind).not.toBe("onay");
      expect(card()?.running).toBe(true);
      // Aynı sunucu "onay"ı sürerken gerçek istem çizilir: yeni çıktıyla ekran yeniden okunur.
      output(PERMISSION_PROMPT_334);
      await wait(() => card()?.action?.kind === "onay");
      expect(Date.now() - permission).toBeLessThan(INSTANTLY_MS);
      expect(card()?.running).toBe(false);
      // Kartta İzin ver çıkabilsin: seçenekler koordinatörün okumasından gelir.
      const b = card()?.action?.pending;
      expect(b?.kind === "izin" && b.options.map((s) => s.text)).toContain("Yes");
      // Onaylandı: istem kalkar, komut çalışır.
      const approval = Date.now();
      const { action: action, ...unpermitted } = member;
      void action; // istem alanı bilerek atılır
      member = { ...unpermitted, lastOutputAt: Date.now() };
      await wait(() => card()?.running);
      expect(Date.now() - approval).toBeLessThan(INSTANTLY_MS);
      expect(card()?.action?.kind).toBe("komut");

      // 3) Düz metinle question: tur soruyla biter → bekliyor.
      const text = Date.now();
      appendFileSync(
        record,
        line({
          type: "user",
          timestamp: now(),
          message: { content: [{ type: "tool_result", tool_use_id: "b1", content: "x" }] },
        }) +
          line({
            type: "assistant",
            timestamp: now(),
            message: {
              content: [
                { type: "text", text: "Devam edeyim mi, yoksa önce testleri mi çalıştırayım?" },
              ],
              stop_reason: "end_turn",
            },
          }) +
          line({ type: "system", subtype: "turn_duration", timestamp: now() }),
      );
      await wait(() => card()?.action?.kind === "cevap");
      expect(Date.now() - text).toBeLessThan(INSTANTLY_MS);
      expect(card()?.running).toBe(false);
      // Ali cevap yazar: yeniden çalışıyor.
      const reply = Date.now();
      appendFileSync(
        record,
        line({ type: "user", timestamp: now(), message: { content: "Önce testler." } }),
      );
      await wait(() => card()?.running);
      expect(Date.now() - reply).toBeLessThan(INSTANTLY_MS);
      expect(card()?.action?.kind).toBe("dusunuyor");
    } finally {
      clearInterval(write);
      clearInterval(broadcast);
      team.stop();
      wss.close();
      sqlite.close();
    }
  });
});
