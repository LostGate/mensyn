// Kart halkasının kendiliğinden /context'i (2026-12-04): boştaki çalışana hemen gider, döküm gelince
// istek kapanır; meşgul (süren tur) ya da giriş kutusunda taslağı olan çalışana gönderilmez, boşalınca
// bir kez gider; arka arkaya istekte tekrar gönderilmez. /context kaydı model çağrısı değildir: tur
// açmaz, asistan kaydı yoktur, boşta süresini sıfırlamaz.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Terminal as HeadlessTerminal } from "@xterm/headless";
import { afterAll, describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { sessionSummary } from "./activity";
import { inputDraft } from "./input-draft";
import { TeamTerminals } from "./terminals";

const windows = process.platform === "win32";
const testProcessDir = join(import.meta.dirname, "test-process");

async function wait<T>(fn: () => T | undefined | null | false, ms = 10_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

function screen(text: string, cols = 60, rows = 12): Promise<HeadlessTerminal> {
  const t = new HeadlessTerminal({ cols, rows, allowProposedApi: true });
  return new Promise((r) => t.write(text, () => r(t)));
}

describe("giriş kutusu taslağı", () => {
  const RULE = "─".repeat(40);
  it("boş kutu, taslak, soluk öneri ve kutusuz ekran", async () => {
    const empty = await screen(`önceki çıktı\r\n${RULE}\r\n❯ \r\n${RULE}\r\n  ⏵⏵ auto mode on`);
    expect(inputDraft(empty.buffer.active, 12)).toBe("");
    const draft = await screen(`${RULE}\r\n❯ land bitince\r\n  devam et\r\n${RULE}\r\n`);
    expect(inputDraft(draft.buffer.active, 12)).toBe("land bitince devam et");
    // Claude Code'un önerisi soluk yazılır (ESC[2m): taslak değildir.
    const hint = await screen(
      `${RULE}\r\n❯ \x1b[2mland bitince aşama 2'ye başla\x1b[22m\r\n${RULE}\r\n`,
    );
    expect(inputDraft(hint.buffer.active, 12)).toBe("");
    // Kutu yok (izin istemi): bilinmiyor.
    const none = await screen(" Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n");
    expect(inputDraft(none.buffer.active, 12)).toBeNull();
    // Konuşmada geçen "❯" satırı (üstünde çizgi yok) kutu sayılmaz; en alttaki kutu esas.
    const quote = await screen(`❯ eski istem metni\r\n${RULE}\r\n❯ \r\n${RULE}\r\n`);
    expect(inputDraft(quote.buffer.active, 12)).toBe("");
  });
});

describe.skipIf(!windows)("halkanın /context isteği (uçtan uca, sahte Claude)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-baglam-olc-"));
  const projects = join(tmp, "projects");
  const old = { ...process.env };
  afterAll(async () => {
    process.env = old;
    await new Promise((r) => setTimeout(r, 500));
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // geçici klasör
    }
  });

  it("boşta hemen, meşgulken boşalınca bir kez, taslakta hiç; tekrar istekte gönderilmez", async () => {
    process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
    process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([
      join(testProcessDir, "fake-claude.mjs"),
    ]);
    process.env.FAKE_CLAUDE_PROJECTS = projects;
    process.env.FAKE_CLAUDE_BOX = "1";
    const root = join(tmp, "kok");
    mkdirSync(root, { recursive: true });
    const log = createLogger(join(tmp, "logs"), "t.log");
    const team = new TeamTerminals(root, join(tmp, "veri"), log, projects);
    const out = new Map<string, string>();
    const sent = (id: string) => (out.get(id) ?? "").split("YANKI:/context").length - 1;
    const dumpTime = (id: string) =>
      team.measurements().find((m) => m.id === id)?.dump?.context?.time;
    try {
      for (const id of ["calisan1", "calisan2", "calisan3"]) {
        const t = team.get(id)!;
        t.connect((e) => {
          if (e.t === "o") out.set(id, (out.get(id) ?? "") + e.d);
        });
        t.start(true);
      }
      await wait(() =>
        ["calisan1", "calisan2", "calisan3"].every((id) => out.get(id)?.includes("❯")),
      );

      // 1) Boştaki çalışan: hemen gönderilir, döküm gelince istek kapanır.
      // İlk istem oturum kaydını açar (sahte Claude kaydı ilk Enter'da yazar); turu kapatır.
      const a = team.get("calisan1")!;
      a.submit("[kapanis]");
      await wait(
        () =>
          team.snapshot().find((u) => u.id === "calisan1")?.busy === false &&
          sent("calisan1") === 0 &&
          (out.get("calisan1") ?? "").includes("YANKI:[kapanis]"),
      );
      await new Promise((r) => setTimeout(r, 1_000));
      a.lastKeyAt = 0;
      expect(team.requestContext("calisan1")).toBe("olculuyor");
      expect(team.contextState("calisan1")?.status).toBe("olculuyor");
      await wait(() => sent("calisan1") === 1);
      await wait(() => dumpTime("calisan1"));
      team.contextTick();
      expect(team.contextState("calisan1")).toBeUndefined();
      // Arka arkaya istek: 30 sn içinde yeniden gönderilmez.
      expect(team.requestContext("calisan1")).toBe("olculuyor");
      team.contextTick();
      await new Promise((r) => setTimeout(r, 1_000));
      expect(sent("calisan1")).toBe(1);

      // 2) Meşgul çalışan (süren tur): gönderilmez, "bekliyor"; tur bitince bir kez gider.
      const b = team.get("calisan2")!;
      b.submit("bir iş yap");
      await wait(() => team.snapshot().find((u) => u.id === "calisan2")?.busy);
      b.lastKeyAt = 0;
      expect(team.requestContext("calisan2")).toBe("bekliyor");
      expect(team.requestContext("calisan2")).toBe("bekliyor");
      team.contextTick();
      await new Promise((r) => setTimeout(r, 1_000));
      expect(sent("calisan2")).toBe(0);
      expect(team.contextState("calisan2")?.status).toBe("bekliyor");
      b.submit("[kapanis]");
      await wait(() => team.snapshot().find((u) => u.id === "calisan2")?.busy === false);
      b.lastKeyAt = 0;
      await wait(() => (team.contextTick(), sent("calisan2") === 1));
      await wait(() => dumpTime("calisan2"));
      team.contextTick();
      expect(team.contextState("calisan2")).toBeUndefined();
      await new Promise((r) => setTimeout(r, 1_000));
      team.contextTick();
      expect(sent("calisan2")).toBe(1);

      // 3) Giriş kutusunda taslak: gönderilmez (yazılanın sonuna eklenmesin).
      const c = team.get("calisan3")!;
      c.input("yarım kalan mesaj");
      // Yazma beklemesi ayrı sınanır; burada yalnız taslak (ConPTY ekranı yeniden çizer: ekrandan okunur).
      await wait(() => ((c.lastKeyAt = 0), c.contextBlocker() === "draft"));
      expect(team.requestContext("calisan3")).toBe("bekliyor");
      team.contextTick();
      await new Promise((r) => setTimeout(r, 800));
      expect(sent("calisan3")).toBe(0);
      // Az önce yazılmışsa da gönderilmez.
      c.lastKeyAt = Date.now();
      expect(c.contextBlocker()).toBe("typing");
      // Pencerenin odak dizileri tuş sayılmaz.
      c.lastKeyAt = 0;
      c.input("\x1b[I\x1b[O");
      expect(c.lastKeyAt).toBe(0);
      expect(c.contextBlocker()).toBe("draft");
    } finally {
      team.stopAll();
    }

    // /context kaydı model çağrısı değil: asistan kaydı yok, tur açmaz, boşta süresini tazelemez.
    const { readdirSync, readFileSync } = await import("node:fs");
    const folder = join(projects, readdirSync(projects)[0]!);
    // calisan1'in kaydı: [kapanis] turu, sonra yalnız /context kayıtları.
    const one = readdirSync(folder)
      .map((f) => readFileSync(join(folder, f), "utf8").trim().split("\n"))
      .find(
        (l) =>
          l.some((x) => x.includes("Context usage")) && !l.some((x) => x.includes("bir iş yap")),
      )!;
    const ctxIdx = one.findIndex((l) => l.includes("Context usage"));
    expect(ctxIdx).toBeGreaterThan(0);
    expect(one.slice(ctxIdx).every((l) => JSON.parse(l).type !== "assistant")).toBe(true);
    const summary = sessionSummary(["", ...one]);
    expect(summary.kind).toBeNull();
    expect(summary.contextDump?.context?.total).toBe(54_900);
    const metaTime = JSON.parse(one.at(-1)!).timestamp as string;
    expect(summary.lastRecord).not.toBe(metaTime);
  }, 60_000);

  it("sessiz düzeltme: oturumda ölçüm yoksa boşalınca bir kez /context; arayüzde not yok; statusline canlı toplamı", async () => {
    process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
    process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([
      join(testProcessDir, "fake-claude.mjs"),
    ]);
    process.env.FAKE_CLAUDE_PROJECTS = projects;
    process.env.FAKE_CLAUDE_BOX = "1";
    const root = join(tmp, "kok2");
    mkdirSync(root, { recursive: true });
    const log = createLogger(join(tmp, "logs"), "t2.log");
    const team = new TeamTerminals(root, join(tmp, "veri2"), log, projects);
    let out = "";
    const sent = () => out.split("YANKI:/context").length - 1;
    const m = () => team.measurements().find((x) => x.id === "calisan4")!;
    const t = team.get("calisan4")!;
    try {
      t.connect((e) => {
        if (e.t === "o") out += e.d;
      });
      t.start(true);
      await wait(() => out.includes("❯"));
      // Henüz model cevabı yok: canlı toplam yok, düzeltme de yok.
      team.contextTick();
      expect(t.correctionReason()).toBeNull();

      // Meşgul (süren tur): düzeltme istenir ama gönderilmez.
      t.submit("bir iş yap");
      await wait(() => team.snapshot().find((u) => u.id === "calisan4")?.busy);
      await wait(() => m().dump?.live);
      expect(t.correctionReason()).toBe("session");
      team.contextTick();
      expect(team.contextState("calisan4")).toBeUndefined();
      await new Promise((r) => setTimeout(r, 800));
      expect(sent()).toBe(0);

      // Statusline dosyası (bu oturumun): canlı toplam ve pencere ondan.
      const sid = team.sessionOf("calisan4")!;
      const { writeFileSync } = await import("node:fs");
      writeFileSync(
        team.statuslinePath("calisan4"),
        JSON.stringify({
          time: new Date(Date.now() + 1_000).toISOString(),
          sessionId: sid,
          total: 61_000,
          window: 1_000_000,
        }),
      );
      expect(m().context).toBe(61_000);
      expect(m().dump?.live).toMatchObject({ total: 61_000, window: 1_000_000 });
      // Başka oturumun dosyası sayılmaz.
      writeFileSync(
        team.statuslinePath("calisan4"),
        JSON.stringify({
          time: new Date(Date.now() + 2_000).toISOString(),
          sessionId: "baska",
          total: 99_000,
          window: 200_000,
        }),
      );
      expect(m().context).toBe(54_903);

      // Tur bitti: ekran durulmadan gönderilmez; durulunca bir kez.
      t.submit("[kapanis]");
      await wait(() => team.snapshot().find((u) => u.id === "calisan4")?.busy === false);
      t.lastKeyAt = 0;
      team.contextTick();
      expect(sent()).toBe(0);
      await wait(() => ((t.lastOutputAt = Date.now() - 20_000), team.contextTick(), sent() === 1));
      expect(team.contextState("calisan4")).toBeUndefined();
      await wait(() => m().dump?.context && !m().dump?.context?.carried);
      team.contextTick();
      expect(t.correctionReason()).toBeNull();
      t.lastOutputAt = Date.now() - 20_000;
      team.contextTick();
      await new Promise((r) => setTimeout(r, 800));
      expect(sent()).toBe(1);

      // Kaydedilen döküm oturum kimliğini taşır; ölçüm kaydı okunan kuyruktan (256 KB) düşse de bu
      // oturumun ölçümü sayılır, düzeltme istenmez.
      const { appendFileSync, readFileSync, readdirSync } = await import("node:fs");
      expect(JSON.parse(readFileSync(team.contextPath("calisan4"), "utf8")).sessionId).toBe(sid);
      const transcript = readdirSync(projects)
        .map((d) => join(projects, d, `${sid}.jsonl`))
        .find((f) => {
          try {
            return readFileSync(f, "utf8").length > 0;
          } catch {
            return false;
          }
        })!;
      const filler = JSON.stringify({ type: "progress", data: "x".repeat(2_000) });
      appendFileSync(transcript, `${Array(160).fill(filler).join("\n")}\n`);
      const usage = { input_tokens: 3, cache_read_input_tokens: 60_000, output_tokens: 1 };
      const assistant = (time: string) =>
        JSON.stringify({
          type: "assistant",
          timestamp: time,
          message: { role: "assistant", content: [{ type: "text", text: "x" }], usage },
        });
      appendFileSync(transcript, `${assistant(new Date().toISOString())}\n`);
      t.lastOutputAt = Date.now() - 20_000;
      await wait(() => m().context === 60_003);
      expect(m().dump?.context?.carried).toBeUndefined();
      expect(t.correctionReason()).toBeNull();

      // Ölçümden sonra özetleme: döküm "önceki" sayılır, düzeltme istenir.
      const later = new Date(Date.now() + 1_000).toISOString();
      appendFileSync(
        transcript,
        `${JSON.stringify({ type: "system", subtype: "compact_boundary", timestamp: later, compactMetadata: { trigger: "auto" } })}\n${assistant(new Date(Date.now() + 2_000).toISOString())}\n`,
      );
      await wait(() => m().dump?.context?.carried);
      expect(t.correctionReason()).toBe("session");
    } finally {
      team.stopAll();
    }
  }, 60_000);
});
