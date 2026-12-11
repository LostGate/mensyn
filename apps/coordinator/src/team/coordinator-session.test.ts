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
import {
  listChatItems,
  unreadMap,
  openDatabase,
  chatRead,
  writeSetting,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { teamRoleList, UI_LANGUAGE_KEY, type ChatServerMessage } from "@workspace/shared";
import type { Logger } from "../logger";
import { CoordinatorSession, type SessionRepo } from "./coordinator-session";
import { expectClaudeExit, resetExpectedExit } from "../claude/expected-exit";
import { voiceNotificationNote } from "../voice/sentence";
import { VoiceSession } from "../voice/voice-session";

const role = teamRoleList().find((r) => r.id === "koordinator")!;
const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;

/** Elle sürülen sahte SDK sorgusu: testler mesaj iter, girdiyi okur, bitirir. */
function fakeQuery() {
  const calls: {
    options: Options;
    inputs: SDKUserMessage[];
    push: (m: unknown) => void;
    end: () => void;
  }[] = [];
  const query = ((params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    const queue: unknown[] = [];
    let wake: (() => void) | null = null;
    let done = false;
    const call = {
      options: params.options,
      inputs: [] as SDKUserMessage[],
      push: (m: unknown) => {
        queue.push(m);
        wake?.();
      },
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
      for (;;) {
        const m = queue.shift();
        if (m) {
          yield m as SDKMessage;
          continue;
        }
        if (done) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    })();
    return Object.assign(gen, { interrupt: vi.fn(async () => undefined), close: () => call.end() });
  }) as unknown as typeof sdkQuery;
  return { query, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("KoordinatorOturumu", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let sessions: Record<string, string>;
  let repo: SessionRepo;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-koord-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    sessions = { koordinator: "eski-oturum" };
    repo = {
      workspaceRoot: "C:/workspace",
      sessionOf: (id) => sessions[id],
      saveSession: (id, s) => (sessions[id] = s),
      writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "ayarlar.json") }),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function session(query: ReturnType<typeof fakeQuery>["query"]) {
    return new CoordinatorSession({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: (g) => (g.includes("..") ? null : `C:/veri/yuklemeler/${g}`),
    });
  }

  it("kayıtlı oturumu adıyla sürdürür; mesajı ve ekleri gönderir; akışı yayınlar", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    const seen: ChatServerMessage[] = [];
    o.subscribe((m) => seen.push(m));
    o.start();
    const call = calls[0]!;
    expect(call.options.resume).toBe("eski-oturum");
    // Yeni kurulum varsayılanı: izin soran kip (auto yalnızca .env ile açılır).
    expect(call.options.permissionMode).toBe("default");
    expect(call.options.extraArgs).toMatchObject({
      name: "koordinator",
      "strict-mcp-config": null,
    });

    o.gonder("rapor ne durumda?", [
      { name: "a.pdf", path: "x/a.pdf", size: 1, mime: "application/pdf" },
      { name: "kötü", path: "../sir", size: 1, mime: "text/plain" },
    ]);
    await tick();
    const content = call.inputs[0]!.message.content as string;
    expect(content).toContain("rapor ne durumda?");
    expect(content).toContain("C:/veri/yuklemeler/x/a.pdf");
    expect(content).not.toContain("sir");
    expect(o.calisiyor).toBe(true);

    call.push({
      type: "stream_event",
      parent_tool_use_id: null,
      event: { type: "message_start", message: { id: "m1" } },
    });
    call.push({
      type: "stream_event",
      parent_tool_use_id: null,
      event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    });
    call.push({
      type: "stream_event",
      parent_tool_use_id: null,
      event: {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "Hazır" },
      },
    });
    await tick();
    // Akış sürerken bağlanan pencere yarım metni görür.
    const g = o.gecmis();
    expect(g.items.map((x) => x.kind)).toEqual(["kullanici", "asistan"]);
    expect(g.items[1]).toMatchObject({ text: "Hazır", done: false });
    expect(seen.some((m) => m.t === "parca" && m.text === "Hazır")).toBe(true);

    call.push({ type: "system", subtype: "session_state_changed", state: "idle" });
    await tick();
    expect(o.calisiyor).toBe(false);
    o.stop();
  });

  /** Akışlı tek metin bloğu: parçalar sırayla gelir, blok kapanır. */
  function textFlow(
    call: ReturnType<typeof fakeQuery>["calls"][number],
    id: string,
    parts: string[],
  ) {
    const home = (event: unknown) =>
      call.push({ type: "stream_event", parent_tool_use_id: null, event });
    home({ type: "message_start", message: { id } });
    home({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    for (const text of parts)
      home({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
    home({ type: "content_block_stop", index: 0 });
  }

  it("yalnız [[sesli-sessiz]] olan cevap sohbete düşmez, kaydedilmez, sesli moda bildirilir", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    const seen: ChatServerMessage[] = [];
    o.subscribe((m) => seen.push(m));
    const silent = vi.fn();
    o.listenSilent(silent);
    o.start();
    const call = calls[0]!;
    o.gonder("ya şunu bir kenara koy", [], { sesli: true });
    await tick();
    textFlow(call, "m1", ["[[ses", "li-ses", "siz]]"]);
    call.push({ type: "system", subtype: "session_state_changed", state: "idle" });
    await tick();
    expect(silent).toHaveBeenCalledOnce();
    const assistant = seen.filter(
      (m) => (m.t === "mesaj" && m.item.kind === "asistan") || m.t === "parca",
    );
    expect(assistant).toEqual([]);
    // Ali'nin sözü sohbette kalır; cevap ne kayıtta ne geçmişte.
    expect(listChatItems(db).map((x) => x.kind)).toEqual(["kullanici"]);
    expect(o.gecmis().items.map((x) => x.kind)).toEqual(["kullanici"]);
    o.stop();
  });

  it("işaretin başı gibi başlayıp ayrılan cevap bütün olarak yayımlanır", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    // Yayımlanan öğe nesnesi akışta güncellenir; o anki metin saklanır.
    const flow: string[] = [];
    o.subscribe((m) => {
      if (m.t === "parca") flow.push(m.text);
      else if (m.t === "mesaj" && m.item.kind === "asistan") flow.push(`oge:${m.item.text}`);
    });
    const silent = vi.fn();
    o.listenSilent(silent);
    o.start();
    const call = calls[0]!;
    o.gonder("bak", []);
    await tick();
    textFlow(call, "m1", ["[[", "x]] tamam", " oldu."]);
    await tick();
    expect(silent).not.toHaveBeenCalled();
    // Akış olayları korunur: önce boş öğe, sonra tutulan parçalar tek parça, sonra kalan.
    expect(flow).toEqual(["oge:", "[[x]] tamam", " oldu.", "oge:[[x]] tamam oldu."]);
    expect(listChatItems(db).at(-1)).toMatchObject({
      kind: "asistan",
      text: "[[x]] tamam oldu.",
    });
    o.stop();
  });

  describe("cevap dili satırı", () => {
    const TR = "[Sistem · cevap dili: Türkçe";
    const EN = "[System · reply language: English";
    const contents = (call: { inputs: SDKUserMessage[] }) =>
      call.inputs.map((m) => m.message.content as string);

    it("her kullanıcı mesajına dil satırı; belirsiz mesaj önceki dili alır; satır en sonda", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      o.gonder("darboğaz geçtimi şimdi");
      o.gonder("fix the login bug");
      o.gonder("👍");
      o.gonder("Olur");
      await tick();
      const c = contents(calls[0]!);
      expect(c[0]).toMatch(
        /^darboğaz geçtimi şimdi\n\n\[Sistem · cevap dili: Türkçe — .+ Türkçe yazdı;/,
      );
      expect(c[1]).toContain(EN);
      expect(c[2]).toContain(EN); // belirsiz: önceki mesaj İngilizceydi
      expect(c[3]).toContain(TR);
      expect(c.every((x) => x.trimEnd().endsWith("]"))).toBe(true);
      o.stop();
    });

    it("ilk mesaj belirsizse arayüz dili; sesli mod talimatıyla birlikte de eklenir", async () => {
      writeSetting(db, UI_LANGUAGE_KEY, "tr");
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      o.gonder("👍");
      o.gonder("ni", [], { gizli: "[sesli mod talimatı]", sesli: true });
      await tick();
      const c = contents(calls[0]!);
      expect(c[0]).toContain(TR);
      expect(c[0]).toContain("Türkçe konuşuyor");
      expect(c[1]).toContain("[sesli mod talimatı]");
      expect(c[1]!.indexOf(TR)).toBeGreaterThan(c[1]!.indexOf("[sesli mod talimatı]"));
      o.stop();
    });

    it("kuyruk/sistem mesajına (submit) ve sistem bildirimine eklenmez", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      o.submit("[Queue] next task: fix the build");
      await tick();
      calls[0]!.push({ type: "result", subtype: "success", result: "", session_id: "s" });
      await tick();
      o.notify("calisan3 işi bitirdi.");
      await tick();
      const c = contents(calls[0]!);
      expect(c).toHaveLength(2);
      expect(c.some((x) => x.includes(TR) || x.includes(EN))).toBe(false);
      o.stop();
    });
  });

  describe("sesli bildirim ([[sesli-bildir: …]])", () => {
    /** Bu sohbete bağlı sesli mod oturumu (gerçek SesOturumu; seslendirme sahte). */
    function voiceMode(o: CoordinatorSession) {
      const voiced: string[] = [];
      const voice = new VoiceSession({
        beyin: o,
        log,
        sendChunk: () => {},
        sendVoice: () => {},
        soz: () => ({ gonder() {}, bitir: async () => "", kapat() {} }),
        voice: async (m, part) => {
          voiced.push(m);
          part(Buffer.alloc(4));
          return 4;
        },
        kredi: async () => null,
      });
      return { ses: voice, seslendirilen: voiced };
    }
    const peer = (call: ReturnType<typeof fakeQuery>["calls"][number], body: string) =>
      call.push({
        type: "user",
        parent_tool_use_id: null,
        origin: { kind: "peer", name: "calisan1", body },
        message: { role: "user", content: body },
      });

    it("çalışan mesajına verilen bildirimli cevap seslendirilir; işaret sohbette ve kayıtta yok", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      const { ses: voice, seslendirilen: voiced } = voiceMode(o);
      o.start();
      const call = calls[0]!;
      peer(call, "[workspace] Envanter bitti · Kanıt: npm test → 42/42");
      textFlow(call, "m1", [
        "Envanter tamam, testler geçti. ",
        "[[sesli-bildir: Envanter işi bitti ",
        "efendim.]]",
      ]);
      call.push({ type: "system", subtype: "session_state_changed", state: "idle" });
      await tick();
      await tick();
      await tick();
      expect(voiced).toEqual(["Envanter işi bitti efendim."]);
      const last = listChatItems(db).at(-1)!;
      expect(last).toMatchObject({ kind: "asistan", text: "Envanter tamam, testler geçti." });
      expect(o.gecmis().items.map((x) => x.kind)).toEqual(["ekip", "asistan"]);
      voice.kapat();
      o.stop();
    });

    it("bildirimsiz iç cevap sessiz geçer", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      const { ses: voice, seslendirilen: voiced } = voiceMode(o);
      o.start();
      const call = calls[0]!;
      peer(call, "[workspace] Ara durum: ilk taslak hazır.");
      textFlow(call, "m1", ["Tamam, devam etsin."]);
      call.push({ type: "system", subtype: "session_state_changed", state: "idle" });
      await tick();
      await tick();
      expect(voiced).toEqual([]);
      voice.kapat();
      o.stop();
    });

    it("başka sohbetin bildirimi bu sohbetin sesli modunda seslendirilmez", async () => {
      const a = fakeQuery();
      const b = fakeQuery();
      const general = session(a.query);
      const project = session(b.query);
      const { ses: voice, seslendirilen: voiced } = voiceMode(general);
      general.start();
      project.start();
      const call = b.calls[0]!;
      peer(call, "[cad-projesi] Dişli bitti.");
      textFlow(call, "m1", ["Dişli tamam. [[sesli-bildir: Dişli bitti efendim.]]"]);
      await tick();
      await tick();
      expect(voiced).toEqual([]);
      voice.kapat();
      general.stop();
      project.stop();
    });

    it("sesli mod açıkken sistem bildirimine sesli bildirim notu eklenir, kapalıyken eklenmez", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      const call = calls[0]!;
      // Her bildirim bir tur açar; sonraki bildirim tur bitince gider (süren turu bölmez).
      const turnDone = async () => {
        call.push({ type: "result", subtype: "success", result: "", session_id: "s" });
        await tick();
      };
      o.notify("calisan2 işi bitirdi.");
      await turnDone();
      const { ses: voice } = voiceMode(o);
      o.notify("calisan3 işi bitirdi.");
      await turnDone();
      voice.kapat();
      o.notify("calisan4 işi bitirdi.");
      await tick();
      const content = call.inputs.map((m) => m.message.content as string);
      expect(content.map((c) => c.includes(voiceNotificationNote()))).toEqual([false, true, false]);
      o.stop();
    });

    it("sessiz sistem bildirimine (terminal yenilendi) sesli bildirim notu eklenmez", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      const { ses: voice } = voiceMode(o);
      o.notify("Nova terminali yenilendi (Ali).", true);
      await tick();
      calls[0]!.push({ type: "result", subtype: "success", result: "", session_id: "s" });
      await tick();
      o.notify("calisan3 işi bitirdi.");
      await tick();
      const content = calls[0]!.inputs.map((m) => m.message.content as string);
      expect(content.map((c) => c.includes(voiceNotificationNote()))).toEqual([false, true]);
      voice.kapat();
      o.stop();
    });
  });

  it("işaretle birlikte metin varsa metin işaretsiz gösterilir", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    const silent = vi.fn();
    o.listenSilent(silent);
    o.start();
    const call = calls[0]!;
    o.gonder("bak", []);
    await tick();
    textFlow(call, "m1", ["[[sesli-sessiz]]", " Tamamdır."]);
    await tick();
    expect(silent).not.toHaveBeenCalled();
    expect(listChatItems(db).at(-1)).toMatchObject({ kind: "asistan", text: " Tamamdır." });
    o.stop();
  });

  it("izin kartı düşürür, cevabı bekler ve girdiyle izin verir", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    const seen: ChatServerMessage[] = [];
    o.subscribe((m) => seen.push(m));
    o.start();
    const canUseTool = calls[0]!.options.canUseTool!;
    const input = { command: "git push" };
    const p = canUseTool("Bash", input, { signal: new AbortController().signal } as never);
    const card = seen.find((m) => m.t === "izin");
    expect(card).toMatchObject({
      permission: { tool: "Bash", summary: "git push", status: "bekliyor" },
    });
    expect(o.gecmis().permissions).toHaveLength(1);
    expect(o.snapshot().busy).toBe(true);
    const id = card!.t === "izin" ? card!.permission.id : "";
    expect(o.permissionAnswer(id, true)).toBe(true);
    await expect(p).resolves.toEqual({ behavior: "allow", updatedInput: input });
    expect(o.gecmis().permissions).toHaveLength(0);
    expect(o.permissionAnswer(id, false)).toBe(false);
    o.stop();
  });

  it("süreç hemen düşerse yeni oturumla yeniden başlar", async () => {
    vi.useFakeTimers();
    const { query, calls } = fakeQuery();
    const o = session(query);
    o.start();
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(10);
    expect(o.open).toBe(false);
    await vi.advanceTimersByTimeAsync(6000);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBeUndefined();
    expect(calls[1]!.options.sessionId).toBe(sessions.koordinator);
    o.stop();
  });
  it("başlatma cevaplanmadan geç düşen resume da bozuk sayılır: döngü yok, yeni oturum (2026-12-11 05:57–06:07)", async () => {
    vi.useFakeTimers();
    const { query, calls } = fakeQuery();
    // Sahte sorgu seçenek okumasını destekler; süreç cevap vermeden ölür (initialize yanıtsız).
    const failing = ((p: Parameters<typeof query>[0]) => {
      const q = query(p) as unknown as Record<string, unknown>;
      const call = calls.at(-1)!;
      return Object.assign(q, {
        supportedModels: () =>
          new Promise((_, reject) => {
            const end = call.end;
            call.end = () => {
              reject(new Error("Claude Code exited before answering the control request"));
              end();
            };
          }),
        supportedCommands: () => new Promise(() => {}),
      });
    }) as unknown as typeof query;
    const o = session(failing);
    o.start();
    expect(calls[0]!.options.resume).toBe("eski-oturum");
    // Yük altında: süreç 25 sn sonra düşer (eski 8 sn hızlı çıkış eşiğinin üstünde).
    await vi.advanceTimersByTimeAsync(25_000);
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(6000);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBeUndefined();
    expect(calls[1]!.options.sessionId).toBe(sessions.koordinator);
    o.stop();
  });

  it("kayıtsız oturumda hata sonucu (num_turns 0) gelip geç düşen resume bozuk sayılır: yeni oturum (2026-12-11 18:00)", async () => {
    vi.useFakeTimers();
    const { query, calls } = fakeQuery();
    const o = session(query);
    o.start();
    expect(calls[0]!.options.resume).toBe("eski-oturum");
    await vi.advanceTimersByTimeAsync(20_000);
    calls[0]!.push({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      num_turns: 0,
    });
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(6000);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBeUndefined();
    expect(calls[1]!.options.sessionId).toBe(sessions.koordinator);
    o.stop();
  });

  it("art arda üç başlamama: yeniden deneme durur, Genel'e haber gider, yeni mesaj yeni oturum açar", async () => {
    vi.useFakeTimers();
    const { query, calls } = fakeQuery();
    const notify = vi.fn();
    const o = new CoordinatorSession({
      role,
      db,
      log,
      repo,
      query,
      notifyGeneral: notify,
      extraPath: () => null,
    });
    o.start();
    // Her oturum açılır açılmaz düşer (hızlı çıkış); yeniden açılma 5 sn, yeni oturumda 30 sn sonra.
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(5500);
    calls[1]!.end();
    await vi.advanceTimersByTimeAsync(30_500);
    calls[2]!.end();
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toHaveLength(3);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toContain("3 times in a row");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(3);
    o.gonder("tekrar dene");
    expect(calls).toHaveLength(4);
    expect(calls[3]!.options.resume).toBeUndefined();
    o.stop();
  });

  it("başlatması cevaplanmış resume geç düşerse aynı oturumla yeniden açılır", async () => {
    vi.useFakeTimers();
    const { query, calls } = fakeQuery();
    const healthy = ((p: Parameters<typeof query>[0]) =>
      Object.assign(query(p) as object, {
        supportedModels: async () => [],
        supportedCommands: async () => [],
      })) as unknown as typeof query;
    const o = session(healthy);
    o.start();
    await vi.advanceTimersByTimeAsync(25_000);
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(6000);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBe("eski-oturum");
    o.stop();
  });

  it("yenile: süren oturum yeniden açılmadan kapanır, yeni oturum açılır; geçmiş kalır, ayıraç düşer", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    o.start();
    o.gonder("dünkü konu");
    await tick();
    o.yenile("Yeni gün · oturumlar yenilendi");
    await tick();
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBeUndefined();
    expect(calls[1]!.options.sessionId).toBe(sessions.koordinator);
    expect(sessions.koordinator).not.toBe("eski-oturum");
    const items = listChatItems(db);
    expect(items.map((x) => [x.kind, x.text])).toEqual([
      ["kullanici", "dünkü konu"],
      ["sistem", "Yeni gün · oturumlar yenilendi"],
    ]);
    expect(o.calisiyor).toBe(false);
    // Eski oturumun kapanması üçüncü bir (yeniden başlatma) oturumu açmaz.
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(2);
    o.stop();
  });

  describe("oturum yaşam döngüsü satırları bildirim çıkarmaz", () => {
    it("yenileme ve kapanma notu görünür ama okunmamış göstergesi çıkarmaz", async () => {
      vi.useFakeTimers();
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      o.gonder("selam");
      await vi.advanceTimersByTimeAsync(10);
      chatRead(db, null);
      o.yenile("Bağlam doldu · oturum özetlenip yenilendi");
      await vi.advanceTimersByTimeAsync(10);
      calls.at(-1)!.end();
      await vi.advanceTimersByTimeAsync(10);
      o.notify("Nova terminali yenilendi (Ali).", true);
      textFlow(calls.at(-1)!, "m1", ["Not aldım."]);
      await vi.advanceTimersByTimeAsync(10);
      const system = listChatItems(db).filter((x) => x.kind === "sistem");
      expect(system.map((x) => [x.text, x.kind === "sistem" && x.silent])).toEqual([
        ["Bağlam doldu · oturum özetlenip yenilendi", true],
        ["Coordinator session closed; restarting.", true],
        ["Nova terminali yenilendi (Ali).", true],
      ]);
      expect(listChatItems(db).at(-1)).toMatchObject({ kind: "asistan", text: "Not aldım." });
      expect(unreadMap(db)).toEqual({});
      o.stop();
    });

    it("beklenmedik kapanış uyarı, güncelleme penceresindeki kapanış bilgi düzeyinde loglanır", async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(log, "warn");
      const info = vi.spyOn(log, "info");
      const closedIn = (spy: typeof warn) =>
        spy.mock.calls.filter((c) => c[1] === "coordinator session closed").length;
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      await vi.advanceTimersByTimeAsync(10);
      calls.at(-1)!.end();
      await vi.advanceTimersByTimeAsync(10);
      expect([closedIn(warn), closedIn(info)]).toEqual([1, 0]);
      o.stop();

      expectClaudeExit();
      const o2 = session(query);
      o2.start();
      await vi.advanceTimersByTimeAsync(10);
      calls.at(-1)!.end();
      await vi.advanceTimersByTimeAsync(10);
      expect([closedIn(warn), closedIn(info)]).toEqual([1, 1]);
      o2.stop();
      resetExpectedExit();
      warn.mockRestore();
      info.mockRestore();
    });

    it("gerçek sistem bildirimi ve koordinatör cevabı göstergeyi yine çıkarır", async () => {
      const { query, calls } = fakeQuery();
      const o = session(query);
      o.start();
      chatRead(db, null);
      o.yenile("Yeni gün · oturumlar yenilendi");
      await tick();
      expect(unreadMap(db)).toEqual({});
      o.notify("Arge dönmedi.");
      await tick();
      expect(unreadMap(db)).toEqual({ "": "yeni" });
      chatRead(db, null);
      textFlow(calls.at(-1)!, "m2", ["calisan3 işi bitirdi."]);
      await tick();
      expect(unreadMap(db)).toEqual({ "": "yeni" });
      o.stop();
    });
  });
});
