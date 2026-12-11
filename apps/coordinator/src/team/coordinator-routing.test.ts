import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  HookCallback,
  Options,
  SDKMessage,
  SDKUserMessage,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listChatItems, openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { teamRoleList } from "@workspace/shared";
import type { Logger } from "../logger";
import { SILENT_MARKER } from "../voice/sentence";
import { COORDINATOR_HOLDING_MS, type SessionRepo } from "./coordinator-session";
import { CoordinatorManager, type ProjectInfo } from "./coordinator-manager";
import { redirectCoordinator, approvalTargetProject } from "./coordinator-routing";

describe("koordinatorYonlendir (karar)", () => {
  const projectExists = (s: string) =>
    ["video-projesi", "magaza-projesi", "robot-projesi", "workspace"].includes(s);
  const k = (source: string | null, to: string, message: string, prefix = "") =>
    redirectCoordinator({
      kaynak: source,
      to,
      message,
      projectExists: projectExists,
      prefix: prefix,
    });

  it("Video Studio'den `koordinator`a yazılmış [magaza-projesi] işi Shop oturumuna gider (etiket adresten önce)", () => {
    expect(k("video-projesi", "koordinator", "[magaza-projesi] Higgsfield denemesi")).toEqual({
      tur: "ilet",
      target: "magaza-projesi",
    });
  });

  it("proje koordinatörü adresi ve etiketsiz mesaj: adresteki proje", () => {
    expect(k("video-projesi", "koordinator-robot-projesi", "şunu yap")).toEqual({
      tur: "ilet",
      target: "robot-projesi",
    });
  });

  it("[workspace] (genel koordinatöre katılan proje) ve bilinmeyen etiket genel oturuma", () => {
    expect(k("video-projesi", "koordinator-workspace", "x")).toEqual({ tur: "ilet", target: null });
    expect(k("video-projesi", "koordinator", "[workspace] [#94] x")).toEqual({
      tur: "ilet",
      target: null,
    });
    expect(k("video-projesi", "koordinator", "[devam] x")).toEqual({ tur: "ilet", target: null });
  });

  it("[#no] / [devam] gibi ön etiketlerin ardındaki proje etiketi de sayılır", () => {
    expect(k(null, "koordinator", "[devam] [magaza-projesi] ek")).toEqual({
      tur: "ilet",
      target: "magaza-projesi",
    });
  });

  it("çalışana, uds: adresine ve kendi oturumuna giden mesaja dokunmaz", () => {
    expect(k("video-projesi", "calisan2", "[magaza-projesi] iş")).toEqual({ tur: "dokunma" });
    expect(k("video-projesi", "uds:\\\\.\\pipe\\x", "[magaza-projesi] iş")).toEqual({
      tur: "dokunma",
    });
    expect(k("video-projesi", "koordinator-video-projesi", "not")).toEqual({ tur: "dokunma" });
    expect(k(null, "koordinator", "[workspace] not")).toEqual({ tur: "dokunma" });
  });

  it("gönderenin kendi etiketi hedef sayılmaz: Video Studio'in `[video-projesi]` notu Genel'e (bekletmeli) gider", () => {
    expect(k("video-projesi", "koordinator", "[video-projesi] Genel'e not")).toEqual({
      tur: "ilet",
      target: null,
    });
    expect(k("video-projesi", "koordinator-video-projesi", "[video-projesi] kendime")).toEqual({
      tur: "dokunma",
    });
  });

  it("deneme yığını öneki ve ` [ref]` eki ayıklanır", () => {
    expect(k("video-projesi", "dnm-koordinator [3fa9c1]", "[magaza-projesi] iş", "dnm-")).toEqual({
      tur: "ilet",
      target: "magaza-projesi",
    });
  });
});

describe("onayHedefProjesi", () => {
  const owner = (coordinator: string) => ({ coordinator, project: null, topic: null, time: 1 });
  it("kartı açanın işini veren koordinatör kartın deposundan önce gelir", () => {
    expect(
      approvalTargetProject("calisan2", "sistem", { calisan2: owner("koordinator-robot-projesi") }),
    ).toBe("robot-projesi");
    expect(
      approvalTargetProject("yazilim2", "sistem", { calisan2: owner("koordinator") }),
    ).toBeNull();
  });
  it("iş sahibi kaydı yoksa kartın projesi", () => {
    expect(approvalTargetProject("calisan2", "robot-projesi", {})).toBe("robot-projesi");
    expect(approvalTargetProject(null, null, {})).toBeNull();
  });
});

// --- Uçtan uca: yönetici + oturumlar (sahte SDK) ---

const role = teamRoleList().find((r) => r.id === "koordinator")!;
const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;

interface Call {
  options: Options;
  inputs: SDKUserMessage[];
  push: (m: unknown) => void;
}

function fakeQuery() {
  const calls: Call[] = [];
  const query = ((params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    const queue: unknown[] = [];
    let wake: (() => void) | null = null;
    let done = false;
    const call: Call = {
      options: params.options,
      inputs: [],
      push: (m) => {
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
      interrupt: vi.fn(async () => undefined),
      close: () => {
        done = true;
        wake?.();
      },
    });
  }) as unknown as typeof sdkQuery;
  return { query, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const name = (c: Call) => (c.options.extraArgs as Record<string, unknown>).name;
const texts = (c: Call | undefined) =>
  (c?.inputs ?? []).map((m) => String(m.message.content)).join("\n---\n");

function sendMessageHook(c: Call): HookCallback {
  const h = c.options.hooks?.PreToolUse?.find((m) => m.matcher === "SendMessage");
  if (!h) throw new Error("SendMessage kancası yok");
  return h.hooks[0]!;
}

async function send(c: Call, to: string, message: string) {
  return sendMessageHook(c)(
    {
      hook_event_name: "PreToolUse",
      tool_name: "SendMessage",
      tool_input: { to, message },
      tool_use_id: "t1",
      session_id: "s",
      transcript_path: "",
      cwd: "",
    } as never,
    "t1",
    { signal: new AbortController().signal },
  );
}

describe("koordinatörler arası mesaj (2026-11-30 olayı)", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let projects: ProjectInfo[];
  let repo: SessionRepo;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-yonlendirme-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    const sessions: Record<string, string> = {};
    repo = {
      workspaceRoot: dir,
      sessionOf: (id) => sessions[id],
      saveSession: (id, s) => (sessions[id] = s),
      writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "ayarlar.json") }),
    };
    projects = [];
    for (const [slug, name] of [
      ["video-projesi", "Video Studio"],
      ["magaza-projesi", "Shop Project"],
      ["workspace", "Workspace"],
    ] as const) {
      const repoPath = join(dir, "projeler", slug);
      mkdirSync(join(repoPath, ".hafiza"), { recursive: true });
      writeFileSync(join(repoPath, ".hafiza", "kimlik.md"), `# ${name}\n`);
      projects.push({ slug, ad: name, renk: null, repoPath });
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function manager(query: ReturnType<typeof fakeQuery>["query"]) {
    return new CoordinatorManager({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: () => null,
      projects: () => projects,
      generalFolder: join(dir, "veri", "koordinator"),
      summarizer: async () => "",
    });
  }

  it("Video Studio koordinatörüne Shop işi gelir → genel koordinatörün sohbetine düşmez, Shop oturumuna tek kez gider", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.general.voiceMode(true); // Ali Genel'le sesli konuşuyor
    y.session("video-projesi").start();
    await tick();
    const tl = calls.find((c) => name(c) === "koordinator-video-projesi")!;

    const result = (await send(tl, "koordinator", "[magaza-projesi] Higgsfield denemesi yap")) as {
      hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
    };
    await tick();

    // SendMessage durduruldu (oturumlar arası kanala hiç çıkmadı), model teslim bilgisini görür
    expect(result.hookSpecificOutput?.permissionDecision).toBe("deny");
    expect(result.hookSpecificOutput?.permissionDecisionReason).toContain("Shop Project");
    // Genel'in modeline de sohbetine de hiçbir şey düşmedi
    const general = calls.find((c) => name(c) === "koordinator");
    expect(texts(general)).not.toContain("Higgsfield");
    expect(
      listChatItems(db, 300, null)
        .map((o) => JSON.stringify(o))
        .join(),
    ).not.toContain("Higgsfield");
    // Shop oturumu açıldı ve işi bir kez aldı
    const magaza = calls.filter((c) => name(c) === "koordinator-magaza-projesi");
    expect(magaza).toHaveLength(1);
    expect(texts(magaza[0]).match(/Higgsfield/g)).toHaveLength(1);
    expect(texts(magaza[0])).toContain("@koordinator-video-projesi");
    expect(listChatItems(db, 300, "magaza-projesi").some((o) => o.kind === "ekip")).toBe(true);
  });

  it("Genel'e giden koordinatör mesajı süren turu ve sesli konuşmayı bölmez: bekletilir, sonra teslim edilir", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.session("video-projesi").start();
    await vi.advanceTimersByTimeAsync(0);
    const general = calls.find((c) => name(c) === "koordinator")!;
    const tl = calls.find((c) => name(c) === "koordinator-video-projesi")!;

    y.general.voiceMode(true);
    y.general.gonder("paket konusunu konuşalım", [], { sesli: true }); // Ali'nin turu sürüyor
    await vi.advanceTimersByTimeAsync(0);
    const result = (await send(tl, "koordinator", "[workspace] Video Studio'den not")) as {
      hookSpecificOutput?: { permissionDecisionReason?: string };
    };
    expect(result.hookSpecificOutput?.permissionDecisionReason).toContain("when its turn ends");
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(general)).not.toContain("Video Studio'den not");

    // Tur bitti ama sesli konuşma sürüyor: hâlâ bekler
    general.push({ type: "result", subtype: "success", result: "", session_id: "g" });
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(general)).not.toContain("Video Studio'den not");

    // Sesli mod kapanınca teslim edilir, sesli bildirim istenmez
    y.general.voiceMode(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(general)).toContain("Video Studio'den not");
    expect(texts(general)).toContain("Ali did not write it in this chat");
  });

  it("sesli konuşma uzun sürerse en çok KOORDINATOR_BEKLETME_MS sonra sessiz teslim edilir", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.session("video-projesi").start();
    await vi.advanceTimersByTimeAsync(0);
    const general = calls.find((c) => name(c) === "koordinator")!;
    const tl = calls.find((c) => name(c) === "koordinator-video-projesi")!;
    y.general.voiceMode(true);

    await send(tl, "koordinator", "acil olmayan not");
    await vi.advanceTimersByTimeAsync(COORDINATOR_HOLDING_MS - 1000);
    expect(texts(general)).not.toContain("acil olmayan not");
    await vi.advanceTimersByTimeAsync(2000);
    expect(texts(general)).toContain("acil olmayan not");
    expect(texts(general)).toContain(SILENT_MARKER);
  });

  it("bekleyen mesaj servis yeniden başlayınca kaybolmaz; oturum yenilenirken temiz oturum açılır", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.general.voiceMode(true);
    y.session("video-projesi").start();
    await tick();
    const tl = calls.find((c) => name(c) === "koordinator-video-projesi")!;
    await send(tl, "koordinator", "kalıcı not");
    await tick();
    expect(texts(calls.find((c) => name(c) === "koordinator"))).not.toContain("kalıcı not");
    for (const o of y.hepsi()) o.stop();

    // Yeni süreç: aynı veritabanı, sesli mod kapalı → açılışta teslim
    const second = fakeQuery();
    const y2 = manager(second.query);
    y2.start();
    await tick();
    await tick();
    const general2 = second.calls.filter((c) => name(c) === "koordinator");
    expect(texts(general2.at(-1))).toContain("kalıcı not");
    // Bir kez teslim edildi; tekrar açılışta yinelenmez
    for (const o of y2.hepsi()) o.stop();
    const third = fakeQuery();
    manager(third.query).start();
    await tick();
    expect(texts(third.calls.find((c) => name(c) === "koordinator"))).not.toContain("kalıcı not");
  });

  it("yenile(): bekleyen mesaj varken de temiz (fresh) oturum açılır, mesaj yeni oturuma gider", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.session("video-projesi").start();
    await tick();
    const tl = calls.find((c) => name(c) === "koordinator-video-projesi")!;
    y.general.gonder("uzun tur");
    await tick();
    await send(tl, "koordinator", "yenileme notu");
    const before = calls.length;
    y.general.yenile("yeni oturum");
    await tick();
    const fresh = calls.slice(before).filter((c) => name(c) === "koordinator");
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.options.resume).toBeUndefined();
    expect(texts(fresh[0])).toContain("yenileme notu");
  });

  it("sistem bildirimi ve ekip kopyası süren turun ortasına düşmez, tur bitince gider", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    await tick();
    const general = calls.find((c) => name(c) === "koordinator")!;
    const listened: string[] = [];
    y.general.subscribe((m) => {
      if (m.t === "mesaj" && m.item.kind === "sistem") listened.push(m.item.text);
    });
    y.general.gonder("Ali konuşuyor");
    await tick();
    expect(y.general.notify("Byte onayda takıldı")).toBe(true);
    y.general.teamCopy({
      id: "e1",
      at: new Date().toISOString(),
      kind: "ekip",
      from: "calisan2",
      text: "[x] bitti",
    });
    await tick();
    expect(texts(general)).not.toContain("Byte onayda takıldı");
    expect(texts(general)).not.toContain("[x] bitti");
    expect(listened).toEqual([]); // sohbete (ve sesli tura) de düşmedi

    general.push({ type: "result", subtype: "success", result: "", session_id: "g" });
    await tick();
    expect(texts(general)).toContain("Byte onayda takıldı");
    expect(texts(general)).toContain("[x] bitti");
    expect(listened).toEqual(["Byte onayda takıldı"]);
  });

  it("boştaki oturuma sistem bildirimi hemen gider", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    await tick();
    y.general.notify("hemen");
    await tick();
    expect(texts(calls.find((c) => name(c) === "koordinator"))).toContain("hemen");
  });

  it("çalışana giden SendMessage'a dokunulmaz", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.session("video-projesi").start();
    await tick();
    const tl = calls.find((c) => name(c) === "koordinator-video-projesi")!;
    expect(await send(tl, "calisan2", "[video-projesi] video işi")).toEqual({});
  });
});
