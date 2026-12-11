// Yazı kutusunun arka uç karşılıkları: "Derin düşün" oturuma uygulanır ve saklanır, mesaj düzenleme
// konuşmayı o mesajdan öncesine sarar, ws çerçeveleri sunucuda kabul edilir.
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
import { listChatItems, openDatabase, writeSetting, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import {
  COORDINATOR_SETTING_KEY_PREFIX,
  MODEL_IDS,
  teamRoleList,
  type ChatServerMessage,
} from "@workspace/shared";
import type { Logger } from "../logger";
import { CoordinatorSession, type SessionRepo } from "./coordinator-session";
import { parseChatMessage } from "./server";

/** Gizli cevap dili satırı olmadan mesaj (coordinator-session.ts languageLine). */
const withoutLanguageLine = (c: unknown) =>
  String(c).replace(/\n\n\[(Sistem · cevap dili|System · reply language)[^\]]*\]$/, "");

const role = teamRoleList().find((r) => r.id === "koordinator")!;
const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Sahte SDK sorgusu: seçenek listesi verir, model/kip çağrılarını kaydeder. */
function fakeQuery() {
  const calls: {
    options: Options;
    inputs: SDKUserMessage[];
    setModel: ReturnType<typeof vi.fn>;
    setPermissionMode: ReturnType<typeof vi.fn>;
    applyFlagSettings: ReturnType<typeof vi.fn>;
    setMaxThinkingTokens: ReturnType<typeof vi.fn>;
    interrupt: ReturnType<typeof vi.fn>;
    kapandi: boolean;
    push: (m: unknown) => void;
  }[] = [];
  const query = ((params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    const queue: unknown[] = [];
    let wake: (() => void) | null = null;
    let done = false;
    const call = {
      options: params.options,
      inputs: [] as SDKUserMessage[],
      setModel: vi.fn(async () => undefined),
      setPermissionMode: vi.fn(async () => undefined),
      applyFlagSettings: vi.fn(async () => undefined),
      setMaxThinkingTokens: vi.fn(async () => undefined),
      interrupt: vi.fn(async () => undefined),
      kapandi: false,
      push: (m: unknown) => {
        queue.push(m);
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
    return Object.assign(gen, {
      interrupt: call.interrupt,
      setModel: call.setModel,
      setPermissionMode: call.setPermissionMode,
      applyFlagSettings: call.applyFlagSettings,
      setMaxThinkingTokens: call.setMaxThinkingTokens,
      supportedModels: async () => [
        { value: "default", displayName: "Fable 5.2", description: "En yetenekli" },
        {
          value: "opus",
          displayName: "Opus 5.5",
          description: "Dengeli",
          resolvedModel: "claude-opus-5-5",
        },
      ],
      supportedCommands: async () => [
        { name: "compact", description: "Özetle", argumentHint: "", builtin: true },
        { name: "humanizer", description: "Metni düzelt", argumentHint: "<metin>" },
      ],
      close: () => {
        call.kapandi = true;
        done = true;
        wake?.();
      },
    });
  }) as unknown as typeof sdkQuery;
  return { query, calls };
}

describe("sohbet ayarları ve mesaj düzenleme", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let sessions: Record<string, string>;
  let repo: SessionRepo;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-ayar-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    sessions = {};
    repo = {
      workspaceRoot: dir,
      sessionOf: (id) => sessions[id],
      saveSession: (id, s) => (sessions[id] = s),
      writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "ayarlar.json") }),
    };
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function setup(chain: () => { uuid: string }[] = () => []) {
    const { query, calls } = fakeQuery();
    const o = new CoordinatorSession({
      role,
      db,
      log,
      repo: repo,
      extraPath: () => null,
      query,
      sessionMessages: async () => chain(),
    });
    const incoming: ChatServerMessage[] = [];
    o.subscribe((m) => incoming.push(m));
    return { o, calls, gelen: incoming };
  }

  it("açılışta model ve komut listesini okur, ekrana gönderir", async () => {
    const { o, gelen: incoming } = setup();
    o.start();
    await tick();
    const a = incoming.findLast((m) => m.t === "ayarlar");
    expect(a?.t === "ayarlar" && a.settings.models.map((m) => m.value)).toEqual([
      "default",
      "opus",
    ]);
    expect(o.ayarlar.commands).toEqual([
      { name: "compact", description: "Özetle", hint: "", builtin: true },
      { name: "humanizer", description: "Metni düzelt", hint: "<metin>" },
    ]);
    expect(o.ayarlar.deepThink).toBe(false);
    expect(o.gecmis().settings?.session).toBe(sessions.koordinator);
    o.stop();
  });

  it("koordinatör Opus 5.5, .env kipi ve medium effort ile açılır; eski model/kip kaydı yok sayılır", () => {
    vi.stubEnv("WORKSPACE_PERMISSION_MODE", "auto");
    writeSetting(
      db,
      COORDINATOR_SETTING_KEY_PREFIX + "koordinator",
      JSON.stringify({ model: "default", mode: "plan" }),
    );
    const { o, calls } = setup();
    o.start();
    expect(calls[0]!.options.model).toBe(MODEL_IDS.opus);
    expect(calls[0]!.options.permissionMode).toBe("auto");
    expect(calls[0]!.options.effort).toBe("medium");
    // Düşünme adaptive kalır (kapatılmaz).
    expect(calls[0]!.options.thinking).toEqual({ type: "adaptive", display: "summarized" });
    expect(o.ayarlar).toMatchObject({ mode: "auto", deepThink: false });
    o.stop();
    vi.unstubAllEnvs();
  });

  it("Derin düşün süren oturuma high uygular, saklanır ve yeniden açılışta --effort high olur", async () => {
    const { o, calls, gelen: incoming } = setup();
    o.start();
    await tick();
    expect(await o.adjust({ deepThink: true })).toBeNull();
    expect(calls[0]!.applyFlagSettings).toHaveBeenLastCalledWith({ effortLevel: "high" });
    expect(o.ayarlar.deepThink).toBe(true);
    const a = incoming.findLast((m) => m.t === "ayarlar");
    expect(a?.t === "ayarlar" && a.settings.deepThink).toBe(true);
    o.yenile("yeni oturum");
    expect(calls[1]!.options.effort).toBe("high");
    o.stop();

    // Yeniden başlatma: yeni oturum nesnesi aynı veritabanından okur.
    const second = setup();
    second.o.start();
    expect(second.calls[0]!.options.effort).toBe("high");
    expect(second.o.ayarlar.deepThink).toBe(true);
    expect(await second.o.adjust({ deepThink: false })).toBeNull();
    expect(second.calls[0]!.applyFlagSettings).toHaveBeenLastCalledWith({ effortLevel: "medium" });
    second.o.stop();
    const third = setup();
    third.o.start();
    expect(third.calls[0]!.options.effort).toBe("medium");
    third.o.stop();
  });

  it("sesli tur düşünmeyi kapatmaz ve effort'u değiştirmez", async () => {
    const { o, calls } = setup();
    o.start();
    await tick();
    await o.voiceTurn(true);
    await o.voiceTurn(false);
    expect(calls[0]!.setMaxThinkingTokens).not.toHaveBeenCalled();
    expect(calls[0]!.applyFlagSettings).not.toHaveBeenCalled();
    expect(calls[0]!.options.effort).toBe("medium");
    o.stop();
  });

  it("oturum kapalıyken Derin düşün yalnız saklanır, açılışta geçerli olur", async () => {
    const { o, calls } = setup();
    expect(await o.adjust({ deepThink: true })).toBeNull();
    expect(calls).toHaveLength(0);
    o.start();
    expect(calls[0]!.options.effort).toBe("high");
    o.stop();
  });

  it("durdurulan turun sonucu hata yerine sessiz 'Durduruldu' satırı olur", async () => {
    const { o, calls } = setup();
    o.gonder("uzun iş");
    await tick();
    await o.stopTurn();
    calls[0]!.push({ type: "result", subtype: "error_during_execution" });
    await tick();
    const notes = listChatItems(db, 10, null).filter((x) => x.kind === "sistem");
    expect(notes.map((x) => x.text)).toEqual(["Stopped."]);
    expect(notes[0]!.kind === "sistem" && notes[0]!.silent).toBe(true);
    // Durdurulmayan turda hata olduğu gibi görünür.
    o.gonder("başka iş");
    await tick();
    calls[0]!.push({ type: "result", subtype: "error_during_execution" });
    await tick();
    const last = listChatItems(db, 10, null).filter((x) => x.kind === "sistem");
    expect(last.at(-1)!.text).toMatch(/could not be completed/);
    o.stop();
  });

  it("kullanıcı mesajı oturum kimliğini ve zincir kimliğini taşır", async () => {
    const { o, calls } = setup();
    o.gonder("merhaba");
    await tick();
    const item = listChatItems(db, 10, null).find((x) => x.kind === "kullanici")!;
    expect(item.kind === "kullanici" && item.session).toBe(sessions.koordinator);
    expect(calls[0]!.inputs[0]!.uuid).toBe(item.id);
    o.stop();
  });

  it("düzenleme konuşmayı o mesajdan öncesine sarar ve yeni metni gönderir", async () => {
    let chain: { uuid: string }[] = [];
    const { o, calls, gelen: incoming } = setup(() => chain);
    o.gonder("ilk soru");
    o.gonder("ikinci soru");
    await tick();
    const [first, second] = listChatItems(db, 10, null).filter((x) => x.kind === "kullanici");
    chain = [{ uuid: first!.id }, { uuid: "cevap-1" }, { uuid: second!.id }, { uuid: "cevap-2" }];
    const session = sessions.koordinator;

    expect(await o.duzenle(second!.id, "ikinci soru, düzeltilmiş")).toBeNull();
    await tick();

    expect(calls[0]!.kapandi).toBe(true);
    // Aynı oturum, düzenlenen mesajdan önceki kayda kadar sürdürülür.
    expect(calls[1]!.options.resume).toBe(session);
    expect(calls[1]!.options.resumeSessionAt).toBe("cevap-1");
    const remaining = listChatItems(db, 10, null).filter((x) => x.kind === "kullanici");
    expect(remaining.map((x) => x.text)).toEqual(["ilk soru", "ikinci soru, düzeltilmiş"]);
    expect(calls[1]!.inputs.map((m) => withoutLanguageLine(m.message.content))).toEqual([
      "ikinci soru, düzeltilmiş",
    ]);
    // Açık ekranlar kısalan konuşmayı alır.
    const g = incoming.findLast((m) => m.t === "gecmis");
    expect(g?.t === "gecmis" && g.items.map((x) => x.text)).toEqual(["ilk soru"]);
    o.stop();
  });

  it("metin verilmezse aynı mesajı yeniden gönderir; ilk mesajda temiz oturum açar", async () => {
    let chain: { uuid: string }[] = [];
    const { o, calls } = setup(() => chain);
    o.gonder("tek soru");
    await tick();
    const first = listChatItems(db, 10, null).find((x) => x.kind === "kullanici")!;
    chain = [{ uuid: first.id }, { uuid: "cevap" }];
    const oldSession = sessions.koordinator;

    expect(await o.duzenle(first.id)).toBeNull();
    await tick();

    expect(calls[1]!.options.resume).toBeUndefined();
    expect(calls[1]!.options.resumeSessionAt).toBeUndefined();
    expect(sessions.koordinator).not.toBe(oldSession);
    expect(calls[1]!.inputs.map((m) => withoutLanguageLine(m.message.content))).toEqual([
      "tek soru",
    ]);
    o.stop();
  });

  it("önceki oturumdaki ve dökümde olmayan mesajı düzenlemez", async () => {
    const { o, calls } = setup(() => []);
    o.gonder("eski soru");
    await tick();
    const item = listChatItems(db, 10, null).find((x) => x.kind === "kullanici")!;
    // Dökümde yok: oturum dokunulmadan kalır.
    expect(await o.duzenle(item.id, "yeni")).toMatch(/not in the session record/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.kapandi).toBe(false);
    // Yeni oturum açılınca eski mesaj artık o oturuma ait değil.
    o.yenile("yeni oturum");
    expect(await o.duzenle(item.id, "yeni")).toMatch(/earlier session/);
    expect(await o.duzenle("yok", "yeni")).toMatch(/not found/);
    expect(listChatItems(db, 10, null).some((x) => x.text === "eski soru")).toBe(true);
    o.stop();
  });
});

describe("parseSohbetMessage: yazı kutusu çerçeveleri", () => {
  const resolve = (m: unknown) => parseChatMessage(JSON.stringify(m));

  it("ayar çerçevesinde yalnız Derin düşün kabul edilir; model/kip seçimi atılır", () => {
    expect(resolve({ t: "ayar", deepThink: true })).toEqual({ t: "ayar", deepThink: true });
    expect(resolve({ t: "ayar", deepThink: false })).toEqual({ t: "ayar", deepThink: false });
    expect(resolve({ t: "ayar", model: "opus" })).toBeNull();
    expect(resolve({ t: "ayar", mode: "plan" })).toBeNull();
    expect(resolve({ t: "ayar", deepThink: "evet" })).toBeNull();
    expect(resolve({ t: "ayar" })).toBeNull();
  });

  it("dosya araması ve düzenleme çerçevelerini kabul eder", () => {
    expect(resolve({ t: "dosya_ara", requestId: 3, query: "sohbet" })).toEqual({
      t: "dosya_ara",
      requestId: 3,
      query: "sohbet",
    });
    expect(resolve({ t: "dosya_ara", query: "x" })).toBeNull();
    expect(resolve({ t: "duzenle", id: "a", text: "yeni" })).toEqual({
      t: "duzenle",
      id: "a",
      text: "yeni",
    });
    expect(resolve({ t: "duzenle", id: "a" })).toEqual({ t: "duzenle", id: "a" });
    expect(resolve({ t: "duzenle", id: "a", text: 5 })).toBeNull();
  });
});
