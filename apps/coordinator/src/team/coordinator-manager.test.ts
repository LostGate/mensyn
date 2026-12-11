// Proje başına koordinatör oturumu: seçim → doğru oturum, bağlama yalnız o projenin hafızası, özet yazılıp
// yeni oturuma taşınır, uzman yanıtı (oturum adı) ve onay mesajı doğru oturuma, ws yolu → oturum.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  Options,
  SDKMessage,
  SDKUserMessage,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listChatItems, openDatabase, upsertChatItem, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import {
  CHAT_WS_PATH,
  teamRoleList,
  withProjectPath,
  withProjectPathResolve,
  type ChatServerMessage,
} from "@workspace/shared";
import { WebSocket } from "ws";
import type { Logger } from "../logger";
import type { TaskOwner } from "./task-owner";
import type { SessionRepo } from "./coordinator-session";
import { startTerminalServer } from "./server";
import {
  CONTEXT_THRESHOLD,
  MANUAL_NOTE,
  CoordinatorManager,
  SUMMARY_MAX,
  readSummary,
  writeSummary,
  type ProjectInfo,
} from "./coordinator-manager";
import { readArchive } from "./chat-archive";

/** Gizli cevap dili satırı olmadan mesaj (coordinator-session.ts languageLine). */
const withoutLanguageLine = (c: unknown) =>
  String(c).replace(/\n\n\[(Sistem · cevap dili|System · reply language)[^\]]*\]$/, "");

const role = teamRoleList().find((r) => r.id === "koordinator")!;
const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
const wait = () => new Promise((r) => setTimeout(r, 0));

/** Elle sürülen sahte SDK sorgusu (koordinator-oturumu.test.ts ile aynı düzen). */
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

const append = (o: Options) => (o.systemPrompt as { append: string }).append;
const name = (o: Options) => (o.extraArgs as Record<string, string>).name;

describe("KoordinatorYoneticisi", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let sessions: Record<string, string>;
  let repo: SessionRepo;
  let projects: ProjectInfo[];
  let owners: Record<string, TaskOwner>;
  let summaryPrompts: string[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-yonetici-"));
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
    projects = [];
    owners = {};
    for (const [slug, name, color, hidden] of [
      ["eski-oyun", "Roblox Oyunu", "green", "ROBLOX-GIZLI-AYRINTI"],
      ["video-projesi", "Video Studio", "orange", "TIKTOK-GIZLI-AYRINTI"],
    ] as const) {
      const repoPath = join(dir, "projeler", slug === "video-projesi" ? "video-deposu" : slug);
      mkdirSync(join(repoPath, ".hafiza"), { recursive: true });
      writeFileSync(join(repoPath, ".hafiza", "kimlik.md"), `# ${name}\nKimlik: ${hidden}\n`);
      writeFileSync(join(repoPath, ".hafiza", "durum.md"), `Durum: ${name} sürüyor\n`);
      writeFileSync(join(repoPath, ".hafiza", "kararlar.md"), `- karar ${name}\n`);
      writeFileSync(join(repoPath, ".hafiza", "teknik.md"), `Teknik ${hidden} (bağlama girmez)\n`);
      projects.push({ slug, ad: name, renk: color, repoPath });
    }
    summaryPrompts = [];
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function manager(query: ReturnType<typeof fakeQuery>["query"], summary = "- Özet maddesi") {
    return new CoordinatorManager({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: () => null,
      projects: () => projects,
      taskOwner: (role) => owners[role] ?? null,
      generalFolder: join(dir, "veri", "koordinator"),
      summarizer: async (prompt) => {
        summaryPrompts.push(prompt);
        return summary;
      },
    });
  }

  it("proje seçimi → ayrı oturum: ayrı kayıt, ayrı ad (uzman yanıtı oraya), ayrı geçmiş; bilinmeyen → genel", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    const roblox = y.session("eski-oyun");
    expect(y.session("eski-oyun")).toBe(roblox); // aynı oturum
    expect(y.session("yok")).toBe(y.general);
    expect(y.session(null)).toBe(y.general);
    expect(y.session("video-deposu")).toBe(y.session("video-projesi")); // onay kartındaki depo adı

    roblox.gonder("Roblox'ta envanter ne durumda?");
    y.general.gonder("Genel soru");
    await wait();
    const [general, project] = [calls[0]!, calls[1]!];
    expect(name(general.options)).toBe("koordinator");
    expect(name(project.options)).toBe("koordinator-eski-oyun");
    expect(sessions["koordinator@eski-oyun"]).toBeDefined();
    expect(sessions["koordinator@eski-oyun"]).not.toBe(sessions.koordinator);
    expect(project.inputs.map((m) => withoutLanguageLine(m.message.content))).toEqual([
      "Roblox'ta envanter ne durumda?",
    ]);
    expect(general.inputs.map((m) => withoutLanguageLine(m.message.content))).toEqual([
      "Genel soru",
    ]);

    // geçmiş ve bağlam bağlantıya göre
    expect(roblox.gecmis().items.map((o) => o.text)).toEqual(["Roblox'ta envanter ne durumda?"]);
    expect(roblox.gecmis().context).toEqual({
      project: "eski-oyun",
      name: "Roblox Oyunu",
      color: "green",
    });
    expect(y.general.gecmis().items.map((o) => o.text)).toEqual(["Genel soru"]);
    expect(y.general.gecmis().context).toEqual({ project: null, name: "Genel", color: null });

    // uzmanın yanıtı (SendMessage → oturum adı) proje oturumuna düşer
    project.push({
      type: "user",
      parent_tool_use_id: null,
      message: {
        role: "user",
        content: '<cross-session-message from-name="arge">rapor hazır</cross-session-message>',
      },
    });
    await wait();
    expect(listChatItems(db, 300, "eski-oyun").length).toBeGreaterThan(1);
    expect(listChatItems(db, 300, null).map((o) => o.text)).toEqual(["Genel soru"]);
    y.stop();
  });

  it("genel koordinatör Opus 5.5, proje koordinatörü Opus 5.5; etiket oturumun gerçek modelinden", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    const roblox = y.session("eski-oyun");
    roblox.gonder("Roblox sorusu");
    y.general.gonder("Genel soru");
    await wait();
    const [general, project] = [calls[0]!, calls[1]!];
    expect(general.options.model).toBe("claude-opus-5-5");
    expect(project.options.model).toBe("claude-opus-5-5");
    // Oturum mesaj yazana dek açılış modeli; sonra SDK'nın bildirdiği gerçek model.
    expect(y.modeller()).toEqual({ genel: "claude-opus-5-5", "eski-oyun": "claude-opus-5-5" });
    project.push({ type: "system", subtype: "init", model: "claude-sonnet-5-5", session_id: "s" });
    await wait();
    expect(y.modeller()["eski-oyun"]).toBe("claude-sonnet-5-5");
    general.push({
      type: "assistant",
      parent_tool_use_id: "yardimci",
      message: { id: "a1", model: "claude-haiku-4-5", content: [] },
    });
    await wait();
    expect(y.snapshot().model).toBe("claude-opus-5-5"); // yardımcının modeli sayılmaz
    y.stop();
  });

  it("bağlama yalnız o projenin hafızası (kimlik, durum, kararlar) girer; diğerleri tek satır", () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.session("eski-oyun").start();
    const text = append(calls[0]!.options);
    expect(text).toContain("Context of this session: project Roblox Oyunu");
    expect(text).toContain("ROBLOX-GIZLI-AYRINTI");
    expect(text).toContain("Durum: Roblox Oyunu sürüyor");
    expect(text).toContain("- karar Roblox Oyunu");
    expect(text).toContain("`[eski-oyun]`"); // uzmana proje etiketi
    expect(text).not.toContain("TIKTOK-GIZLI-AYRINTI"); // diğer projenin ayrıntısı yok
    expect(text).not.toContain("bağlama girmez"); // teknik.md girmez
    expect(text).toContain("- video-projesi — Video Studio"); // yalnız ad
    expect(text).toMatch(/## (Rolün: koordinatör|Your role: coordinator)/); // rol istemi korunur (kural klasörü TR ya da EN)

    const general = y.baglamMetni(null);
    expect(general).toContain("Context of this session: General");
    expect(general).not.toContain("ROBLOX-GIZLI-AYRINTI");
    expect(general).toContain("- eski-oyun — Roblox Oyunu");
    y.stop();
  });

  it("özet: sohbet özetlenip .memory/chat-summary.md'ye yazılır, yeni oturum özetle açılır; ikinci özet yalnız yenileri alır ve öncekini birleştirir", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query, "- Envanter sistemi yarım; @yazilim2 sürüyor");
    const o = y.session("eski-oyun");
    o.gonder("Envanteri bitirelim");
    await wait();
    const firstSession = sessions["koordinator@eski-oyun"];

    expect(await y.summarizeAndRefresh(o, "Yeni gün · oturumlar yenilendi")).toBe(true);
    const path = join(projects[0]!.repoPath, ".hafiza", "sohbet-ozeti.md");
    const file = readFileSync(path, "utf8");
    expect(file).toMatch(/^<!-- koordinator-ozet son=\S+ -->/);
    expect(file).toContain("Envanter sistemi yarım");
    expect(summaryPrompts[0]).toContain("Ali: Envanteri bitirelim");
    expect(summaryPrompts[0]).toContain("Previous summary:\n(none)");

    // yeni oturum: farklı kimlik, istemde özet; sohbette ayıraç notu
    expect(sessions["koordinator@eski-oyun"]).not.toBe(firstSession);
    const fresh = calls.at(-1)!;
    expect(fresh.options.resume).toBeUndefined();
    expect(append(fresh.options)).toContain("### Latest chat summary\n- Envanter sistemi yarım");
    expect(o.gecmis().items.at(-1)).toMatchObject({
      kind: "sistem",
      text: "Yeni gün · oturumlar yenilendi",
    });

    // ikinci tur: yalnız özetten sonraki öğeler + önceki özet (sıkıştırılarak birleşir)
    await new Promise((r) => setTimeout(r, 5));
    o.gonder("Kaydetme hatası çözüldü mü?");
    await wait();
    await y.summarizeAndRefresh(o, "not");
    const second = summaryPrompts[1]!;
    expect(second).toContain("Kaydetme hatası");
    expect(second).not.toContain("Ali: Envanteri bitirelim");
    expect(second).toContain("Previous summary:\n- Envanter sistemi yarım");
    // genel oturumun özeti veri altında; proje dosyasına dokunmaz
    y.general.gonder("genel");
    await wait();
    await y.summarizeAndRefresh(y.general, "not");
    expect(readSummary(join(dir, "veri", "koordinator", "sohbet-ozeti.md")).metin).toContain(
      "Envanter",
    );
    y.stop();
  });

  it("özet üst sınırı korunur; özetçi hata verse de oturum yenilenir", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query, "x".repeat(SUMMARY_MAX * 3));
    const o = y.session("eski-oyun");
    o.gonder("uzun");
    await wait();
    await y.summarizeAndRefresh(o, "not");
    expect(readSummary(y.summaryPath("eski-oyun")).metin.length).toBeLessThanOrEqual(
      SUMMARY_MAX + 2,
    );

    const faulty = new CoordinatorManager({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: () => null,
      projects: () => projects,
      generalFolder: join(dir, "veri", "koordinator"),
      summarizer: async () => {
        throw new Error("model yok");
      },
    });
    const h = faulty.session("video-projesi");
    h.gonder("a");
    await wait();
    const before = calls.length;
    expect(await faulty.summarizeAndRefresh(h, "not")).toBe(true);
    expect(calls.length).toBe(before + 1); // yine de yeni oturum
    y.stop();
    faulty.stop();
  });

  it("bağlam eşiği: boştaki oturum aşınca özetlenip yenilenir; çalışırken beklenir; günlük yenileme hepsine", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    const o = y.session("eski-oyun");
    o.gonder("merhaba");
    await wait();
    const sdk = calls.at(-1)!;
    sdk.push({
      type: "assistant",
      parent_tool_use_id: null,
      message: {
        id: "m1",
        content: [{ type: "text", text: "selam" }],
        usage: { input_tokens: 10, cache_read_input_tokens: CONTEXT_THRESHOLD },
      },
    });
    await wait();
    expect(o.baglamToken).toBeGreaterThan(CONTEXT_THRESHOLD);
    const before = calls.length;
    y.tick(); // hâlâ çalışıyor (result gelmedi)
    await wait();
    expect(calls.length).toBe(before);
    sdk.push({ type: "result", subtype: "success", result: "selam" });
    await wait();
    y.tick();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.length).toBe(before + 1);
    expect(summaryPrompts.length).toBe(1);

    // günlük yenileme: genel + açık proje oturumları
    y.general.gonder("g");
    await wait();
    const number = calls.length;
    y.yenile("Yeni gün");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.length).toBe(number + 2);
    y.stop();
  });

  it("bağlam göstergesi: ölçülen token durum çerçevesiyle yayınlanır, geçmişte de var; eşik 300k", async () => {
    expect(CONTEXT_THRESHOLD).toBe(300_000);
    const { query, calls } = fakeQuery();
    const y = manager(query);
    const o = y.session("eski-oyun");
    const frames: ChatServerMessage[] = [];
    o.subscribe((m) => frames.push(m));
    o.gonder("merhaba");
    await wait();
    calls.at(-1)!.push({
      type: "assistant",
      parent_tool_use_id: null,
      message: {
        id: "m1",
        content: [{ type: "text", text: "selam" }],
        usage: { input_tokens: 2_000, cache_read_input_tokens: 80_000 },
      },
    });
    await wait();
    const states = frames.filter((m) => m.t === "durum");
    expect(states.at(-1)).toMatchObject({ t: "durum", contextTokens: 82_000 });
    expect(o.gecmis().contextTokens).toBe(82_000);
    y.stop();
  });

  it("tercihler profilden: her yeni oturumda profil güncel hâliyle yeniden okunur; özet ayrı liste tutmaz", async () => {
    const profilePath = join(dir, "veri", "owner-profile.md");
    mkdirSync(join(dir, "veri"), { recursive: true });
    writeFileSync(profilePath, "# Profil\n- cevaplar kısa\n");
    const { query, calls } = fakeQuery();
    const y = new CoordinatorManager({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: () => null,
      projects: () => projects,
      generalFolder: join(dir, "veri", "koordinator"),
      profilePath: profilePath,
      summarizer: async (prompt) => {
        summaryPrompts.push(prompt);
        return "- özet";
      },
    });
    const o = y.session("eski-oyun");
    o.gonder("merhaba");
    await wait();
    expect(append(calls.at(-1)!.options)).toContain("- cevaplar kısa");
    expect(y.baglamMetni(null)).toContain("- cevaplar kısa"); // genel oturum da

    writeFileSync(profilePath, "# Profil\n- cevaplar kısa\n- rapor PDF olsun\n"); // profil zenginleşti
    await y.summarizeAndRefresh(o, "not");
    await wait();
    expect(append(calls.at(-1)!.options)).toContain("- rapor PDF olsun");
    const prompt = summaryPrompts.at(-1)!;
    expect(prompt).toMatch(/## Ongoing work/);
    expect(prompt).not.toMatch(/## Ali'nin tercihleri/);
    expect(readSummary(y.summaryPath("eski-oyun")).metin).not.toContain("rapor PDF"); // gömülmez
    y.stop();
  });

  it("eşik yenilemesi: özet yazılırken Ali yazarsa süren tura dokunulmaz", async () => {
    const { query, calls } = fakeQuery();
    let release: (v: string) => void = () => {};
    const y = new CoordinatorManager({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: () => null,
      projects: () => projects,
      generalFolder: join(dir, "veri", "koordinator"),
      summarizer: () => new Promise<string>((r) => (release = r)),
    });
    const o = y.session("eski-oyun");
    o.gonder("ilk");
    await wait();
    calls.at(-1)!.push({
      type: "assistant",
      parent_tool_use_id: null,
      message: {
        id: "m1",
        content: [{ type: "text", text: "tamam" }],
        usage: { input_tokens: CONTEXT_THRESHOLD + 1 },
      },
    });
    calls.at(-1)!.push({ type: "result", subtype: "success", result: "tamam" });
    await wait();
    const before = calls.length;
    y.tick(); // boşta + eşik üstü → özet başlar
    await wait();
    o.gonder("ikinci mesaj"); // özet sürerken yazıldı
    await wait();
    release("- özet");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.length).toBe(before); // yenilenmedi, süren tur kapanmadı
    y.stop();
  });

  it("ws yolu ve onay mesajı doğru oturuma; ekip durumunda tek koordinatör", async () => {
    expect(withProjectPath(CHAT_WS_PATH, "eski-oyun")).toBe("/sohbet?proje=eski-oyun");
    expect(withProjectPath(CHAT_WS_PATH, null)).toBe("/sohbet");
    expect(withProjectPathResolve("/sohbet?proje=eski-oyun")).toEqual({
      path: "/sohbet",
      project: "eski-oyun",
    });
    expect(withProjectPathResolve("/sohbet?proje=../x")).toEqual({
      path: "/sohbet",
      project: null,
    });

    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    expect(y.submit("[Onay #5 · koordinatörde] …", "video-deposu")).toBe(true);
    await wait();
    const tl = calls.find((c) => name(c.options) === "koordinator-video-projesi")!;
    expect(tl.inputs[0]!.message.content).toContain("Onay #5");
    expect(y.submit("kuyruk işi")).toBe(true);
    await wait();
    expect(calls[0]!.inputs.at(-1)!.message.content).toBe("kuyruk işi");

    const s = y.snapshot();
    expect(s).toMatchObject({ id: "koordinator", open: true, busy: true });
    const seen: ChatServerMessage[] = [];
    y.session("video-projesi").subscribe((m) => seen.push(m));
    expect(y.session("video-projesi").gecmis().context?.project).toBe("video-projesi");
    y.stop();
  });

  it("uçtan uca (ws): /sohbet?proje=… bağlantısı o projenin geçmişini ve bağlamını alır, yazılan oraya gider", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    y.general.gonder("genel mesaj");
    const webPort = 45_000 + Math.floor(Math.random() * 1000);
    const wss = startTerminalServer(() => false, {
      port: webPort + 1,
      webPort,
      log,
      coordinator: y,
    });
    await new Promise((r) => wss.once("listening", r));
    const connect = (path: string) =>
      new Promise<{ ws: WebSocket; ilk: ChatServerMessage }>((res, rej) => {
        const ws = new WebSocket(`ws://127.0.0.1:${webPort + 1}${path}`, {
          origin: `http://127.0.0.1:${webPort}`,
        });
        ws.once("message", (d) => res({ ws, ilk: JSON.parse(String(d)) as ChatServerMessage }));
        ws.once("error", rej);
      });
    try {
      const p = await connect(withProjectPath(CHAT_WS_PATH, "eski-oyun"));
      expect(p.ilk).toMatchObject({
        t: "gecmis",
        items: [],
        context: { project: "eski-oyun", name: "Roblox Oyunu" },
      });
      p.ws.send(JSON.stringify({ t: "gonder", text: "Roblox sorusu" }));
      await new Promise((r) => setTimeout(r, 50));
      const roblox = calls.find((c) => name(c.options) === "koordinator-eski-oyun")!;
      expect(roblox.inputs.map((m) => withoutLanguageLine(m.message.content))).toEqual([
        "Roblox sorusu",
      ]);

      const g = await connect(CHAT_WS_PATH);
      if (g.ilk.t !== "gecmis") throw new Error("geçmiş bekleniyordu");
      expect(g.ilk.context?.project).toBeNull();
      expect(g.ilk.items.map((o) => o.text)).toEqual(["genel mesaj"]); // Roblox sorusu yok
      p.ws.close();
      g.ws.close();
    } finally {
      await new Promise((r) => wss.close(r));
      y.stop();
    }
  });
  it("uçtan uca (ws): uzun sohbet açılışta arşive geçer; ekranda son mesajlar + özet, eski sayfalar arşivden gelir, yenilenince özet satırı güncellenir", async () => {
    const { query } = fakeQuery();
    const folder = join(dir, "veri", "koordinator");
    const t0 = Date.UTC(2026, 9, 1);
    const all: string[] = [];
    for (let i = 0; i < 200; i++) {
      const time = new Date(t0 + i * 60_000).toISOString();
      for (const item of [
        { id: `k${i}`, at: time, kind: "kullanici" as const, text: `soru ${i}` },
        { id: `r${i}`, at: time, kind: "arac" as const, name: "Read", summary: "x", text: "" },
        { id: `a${i}`, at: time, kind: "asistan" as const, text: `cevap ${i}`, done: true },
      ]) {
        upsertChatItem(db, item, null);
        all.push(item.id);
      }
    }
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "sohbet-ozeti.md"),
      `<!-- koordinator-ozet son=${new Date(t0 + 150 * 60_000).toISOString()} -->\n# Koordinatör sohbet özeti — Genel\n\n## Süren işler\n- Arşiv işi sürüyor\n`,
    );
    const y = manager(query, "- Yeni özet maddesi");
    y.start();
    // açılışta özetin kapsadığı eski kısım diske taşındı, veritabanında yalnız sonrası kaldı
    const archive = join(folder, "arsiv", "genel.jsonl");
    const countLine = () => readFileSync(archive, "utf8").trim().split("\n").length;
    const archiveLine = countLine();
    expect(archiveLine).toBe(151 * 3);
    expect(listChatItems(db, 10_000, null)).toHaveLength(600 - 151 * 3);

    const webPort = 45_000 + Math.floor(Math.random() * 1000);
    const wss = startTerminalServer(() => false, {
      port: webPort + 1,
      webPort,
      log,
      coordinator: y,
    });
    await new Promise((r) => wss.once("listening", r));
    const ws = new WebSocket(`ws://127.0.0.1:${webPort + 1}${CHAT_WS_PATH}`, {
      origin: `http://127.0.0.1:${webPort}`,
    });
    const incoming: ChatServerMessage[] = [];
    ws.on("message", (d) => incoming.push(JSON.parse(String(d)) as ChatServerMessage));
    const waitT = async (t: ChatServerMessage["t"], n = 1) => {
      for (let i = 0; i < 200 && incoming.filter((m) => m.t === t).length < n; i++)
        await new Promise((r) => setTimeout(r, 10));
      return incoming.filter((m) => m.t === t).at(-1)!;
    };
    try {
      const g = await waitT("gecmis");
      if (g.t !== "gecmis") throw new Error("geçmiş bekleniyordu");
      expect(g.items.filter((o) => o.kind !== "arac")).toHaveLength(30);
      expect(g.items.at(-1)!.id).toBe("a199");
      expect(g.previous).toMatchObject({ hasOlder: true, summaryAt: expect.any(String) });
      expect(g.previous?.summary).toContain("Arşiv işi sürüyor");

      // sayfa sayfa geri: veritabanı + arşiv, tüm sohbet bir kez ve sırasıyla
      let visible = g.items.map((o) => o.id);
      let oldExists = true;
      for (let i = 1; oldExists && i < 20; i++) {
        ws.send(JSON.stringify({ t: "eski", before: visible[0] }));
        const e = await waitT("eski", i);
        if (e.t !== "eski") throw new Error("eski bekleniyordu");
        expect(e.before).toBe(visible[0]);
        visible = [...e.items.map((o) => o.id), ...visible];
        oldExists = e.hasOlder;
      }
      expect(visible).toEqual(all);

      // oturum yenilenince yeni özet açık ekrana gider; ekrandaki öğelere dokunulmaz
      expect(await y.summarizeAndRefresh(y.general, "not")).toBe(true);
      const o = await waitT("onceki");
      expect(o).toMatchObject({ t: "onceki", summary: "- Yeni özet maddesi" });
      expect(countLine()).toBeGreaterThan(archiveLine);
      ws.close();
    } finally {
      await new Promise((r) => wss.close(r));
      y.stop();
    }
  });

  it("uçtan uca (ws): Genel'e düşen [proje] etiketli ekip cevabı kapalı proje oturumunu açar, proje sohbetine ve modeline gider", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    const webPort = 45_000 + Math.floor(Math.random() * 1000);
    const wss = startTerminalServer(() => false, {
      port: webPort + 1,
      webPort,
      log,
      coordinator: y,
    });
    await new Promise((r) => wss.once("listening", r));
    try {
      // Proje sohbeti açık pencere (ws) ama proje oturumu henüz başlamadı.
      const ws = new WebSocket(
        `ws://127.0.0.1:${webPort + 1}${withProjectPath(CHAT_WS_PATH, "eski-oyun")}`,
        { origin: `http://127.0.0.1:${webPort}` },
      );
      const incoming: ChatServerMessage[] = [];
      ws.on("message", (d) => incoming.push(JSON.parse(String(d)) as ChatServerMessage));
      await new Promise((r) => ws.once("open", r));
      await wait();
      expect(calls.map((c) => name(c.options))).toEqual(["koordinator"]);

      const general = calls[0]!;
      const peer = (body: string) =>
        general.push({
          type: "user",
          message: { role: "user", content: body },
          parent_tool_use_id: null,
          origin: { kind: "peer", from: "uds:x", name: "calisan1", body },
        });
      peer("[Kuyruk #3] Aldım"); // etiket değil
      peer("[bilinmeyen-proje] bitti"); // kayıtlı değil
      peer("Genel iş bitti"); // etiketsiz
      peer("[eski-oyun] Envanter bitti, main abc123");
      await new Promise((r) => setTimeout(r, 50));

      // Proje oturumu kendiliğinden açıldı ve cevap modeline iletildi.
      expect(calls.map((c) => name(c.options))).toEqual([
        "koordinator",
        "koordinator-eski-oyun",
      ]);
      const project = calls[1]!;
      expect(project.inputs).toHaveLength(1);
      expect(project.inputs[0]!.message.content).toContain(
        "@calisan1: [eski-oyun] Envanter bitti",
      );
      // Proje sohbetinde (DB + açık pencere) kopya; Genel'de dört cevap da duruyor.
      const projectItem = listChatItems(db, 50, "eski-oyun");
      expect(projectItem.map((o) => [o.kind, o.text])).toEqual([
        ["ekip", "[eski-oyun] Envanter bitti, main abc123"],
      ]);
      expect(incoming.some((m) => m.t === "mesaj" && m.item.kind === "ekip")).toBe(true);
      expect(listChatItems(db, 50, null).filter((o) => o.kind === "ekip")).toHaveLength(4);
      ws.close();
    } finally {
      await new Promise((r) => wss.close(r));
      y.stop();
    }
  });

  it("çift bildirim (2026-10-30): işi Genel verdiyse etiketli cevap proje sohbetine kopyalanmaz; işi proje verdiyse yalnız ona", async () => {
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    await wait();
    const general = calls[0]!;
    const peer = (name: string, body: string) =>
      general.push({
        type: "user",
        message: { role: "user", content: body },
        parent_tool_use_id: null,
        origin: { kind: "peer", from: "uds:x", name, body },
      });
    const owner = (coordinator: string): TaskOwner => ({
      coordinator: coordinator,
      project: null,
      topic: null,
      time: Date.now(),
    });
    try {
      // Hata: Genel'in verdiği işin [proje] etiketli cevabı proje sohbetine de düşüyordu (iki oturum).
      owners.calisan6 = { ...owner("koordinator"), project: "eski-oyun" };
      peer("calisan6", "[eski-oyun] Çift bildirim düzeltildi");
      // Eski uzman adı (arge → calisan6) aynı kayda bakar.
      peer("arge", "[eski-oyun] Ek not");
      // Deneme öneki taşıyan kayıt da Genel'dir.
      owners.calisan3 = owner("deneme-koordinator");
      peer("calisan3", "[video-projesi] Video hazır");
      await new Promise((r) => setTimeout(r, 50));
      expect(calls.map((c) => name(c.options))).toEqual(["koordinator"]);
      expect(listChatItems(db, 50, "eski-oyun")).toEqual([]);
      expect(listChatItems(db, 50, "video-projesi")).toEqual([]);
      expect(listChatItems(db, 50, null).filter((o) => o.kind === "ekip")).toHaveLength(3);

      // İşi Video Studio verdi, cevap Genel'e düştü (oturuma ulaşılamadı): kopya etiketten bağımsız
      // yalnız işi veren projeye gider; etiketin gösterdiği başka projeye gitmez.
      owners.calisan2 = owner("koordinator-video-projesi");
      peer("calisan2", "[eski-oyun] Kurgu bitti");
      await new Promise((r) => setTimeout(r, 50));
      expect(calls.map((c) => name(c.options))).toEqual(["koordinator", "koordinator-video-projesi"]);
      expect(listChatItems(db, 50, "video-projesi").map((o) => o.text)).toEqual([
        "[eski-oyun] Kurgu bitti",
      ]);
      expect(listChatItems(db, 50, "eski-oyun")).toEqual([]);
    } finally {
      y.stop();
    }
  });

  it("tek koordinatör (2026-10-30): Workspace'in ayrı oturumu yok; [workspace] cevabı Genel'e tek kopya, eski sohbet arşive taşınır", async () => {
    const repoPath = join(dir, "sistem");
    mkdirSync(join(repoPath, ".hafiza"), { recursive: true });
    writeSummary(
      join(repoPath, ".hafiza", "sohbet-ozeti.md"),
      "Workspace",
      "2026-10-30T10:00:00.000Z",
      "- arşiv sayfalama bitti",
    );
    projects.push({ slug: "workspace", ad: "Workspace", renk: null, repoPath });
    // Eski Workspace sohbeti: bir kısmı zaten arşivde, kalanı (yakın zamanlı) veritabanında.
    const archive = join(dir, "veri", "koordinator", "arsiv", "workspace.jsonl");
    mkdirSync(join(dir, "veri", "koordinator", "arsiv"), { recursive: true });
    writeFileSync(
      archive,
      `${JSON.stringify({ seq: 1, proje: "workspace", oge: { id: "a0", zaman: "2026-10-01T00:00:00.000Z", tur: "kullanici", metin: "en eski" } })}\n`,
    );
    for (let i = 1; i <= 5; i++)
      upsertChatItem(
        db,
        {
          id: `w${i}`,
          at: new Date(Date.now() - 1000 * (10 - i)).toISOString(),
          kind: "kullanici",
          text: `ws ${i}`,
        },
        "workspace",
      );
    upsertChatItem(
      db,
      { id: "acik", at: new Date().toISOString(), kind: "asistan", text: "yarım", done: false },
      "workspace",
    );

    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    await wait();
    try {
      // Son 24 saatte sohbeti olsa da Workspace oturumu açılmaz; adlar ve depo adı Genel'e çıkar.
      expect(calls.map((c) => name(c.options))).toEqual(["koordinator"]);
      expect(y.session("workspace")).toBe(y.general);
      expect(y.session("sistem")).toBe(y.general);
      expect(y.hepsi()).toEqual([y.general]);

      // Hiçbir mesaj silinmedi: veritabanında kalan 6 öğe (yarım olan dahil) arşivin sonuna eklendi.
      expect(listChatItems(db, 50, "workspace")).toEqual([]);
      expect(readArchive(archive).map((o) => o.id)).toEqual([
        "a0",
        "w1",
        "w2",
        "w3",
        "w4",
        "w5",
        "acik",
      ]);

      // Genel'in bağlamında Workspace işleri, arşiv yolu ve eski özet.
      const context = append(calls[0]!.options);
      expect(context).toContain("### Workspace (`workspace`) work in this session");
      expect(context).toContain(archive);
      expect(context).toContain("- arşiv sayfalama bitti");

      // Onay/kuyruk mesajı Genel'e.
      expect(y.submit("Onay kartı birleşti", "sistem")).toBe(true);
      await wait();
      expect(calls[0]!.inputs.map((m) => m.message.content)).toContain("Onay kartı birleşti");

      const general = calls[0]!;
      const peer = (name: string, body: string) =>
        general.push({
          type: "user",
          message: { role: "user", content: body },
          parent_tool_use_id: null,
          origin: { kind: "peer", from: "uds:x", name, body },
        });
      // Kayıtsız, Genel kayıtlı ve eski Workspace kayıtlı üç cevap: hepsi Genel'de birer kez.
      peer("calisan1", "[workspace] Kenar çubuğu bitti");
      owners.calisan2 = { coordinator: "koordinator", project: "workspace", topic: null, time: 1 };
      peer("calisan2", "[workspace] Test geçti");
      owners.calisan3 = {
        coordinator: "koordinator-workspace",
        project: "workspace",
        topic: null,
        time: 1,
      };
      peer("calisan3", "[workspace] Eski iş bitti");
      await new Promise((r) => setTimeout(r, 50));
      expect(calls.map((c) => name(c.options))).toEqual(["koordinator"]);
      expect(listChatItems(db, 50, "workspace")).toEqual([]);
      const team = listChatItems(db, 50, null).filter((o) => o.kind === "ekip");
      expect(team.map((o) => o.text)).toEqual([
        "[workspace] Kenar çubuğu bitti",
        "[workspace] Test geçti",
        "[workspace] Eski iş bitti",
      ]);
    } finally {
      y.stop();
    }
  });

  it("uçtan uca: servis yeniden başlayınca son 24 saatte kullanılan proje oturumu da açılır; etiketli cevap Genel'e düşmez", async () => {
    // Yeniden başlatmadan önce: Roblox oturumu kullanıldı; Video Studio'in son sohbeti 2 gün önce.
    const before = fakeQuery();
    const y1 = manager(before.query);
    y1.start();
    y1.session("eski-oyun").gonder("Hangar ne durumda?");
    await wait();
    upsertChatItem(
      db,
      {
        id: "eski",
        at: new Date(Date.now() - 48 * 3600_000).toISOString(),
        kind: "kullanici",
        text: "eski",
      },
      "video-projesi",
    );
    const robloxSession = sessions["koordinator@eski-oyun"];
    y1.stop();

    // Yeniden başlatma: proje oturumu kimse yazmadan açılır, eski oturumu sürdürür.
    const { query, calls } = fakeQuery();
    const y = manager(query);
    y.start();
    await wait();
    expect(calls.map((c) => name(c.options))).toEqual(["koordinator", "koordinator-eski-oyun"]);
    expect(calls[1]!.options.resume).toBe(robloxSession);

    // Çalışan proje oturumuna adıyla yazar: cevap yalnız proje sohbetine düşer, Genel'e düşmez.
    const body = "[eski-oyun] Hangar v3 main'de (c3bf620)";
    calls[1]!.push({
      type: "user",
      message: { role: "user", content: body },
      parent_tool_use_id: null,
      origin: { kind: "peer", from: "uds:y", name: "calisan2", body },
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(
      listChatItems(db, 50, "eski-oyun")
        .filter((o) => o.kind === "ekip")
        .map((o) => o.text),
    ).toEqual([body]);
    expect(listChatItems(db, 50, null).filter((o) => o.kind === "ekip")).toHaveLength(0);
    expect(calls[0]!.inputs).toHaveLength(0);
    y.stop();
  });

  it("uçtan uca (ws): Yeni oturum düğmesi → özet + yeni oturum (profil yeniden okunur); çalışırken dokunulmaz", async () => {
    const profilePath = join(dir, "veri", "owner-profile.md");
    mkdirSync(join(dir, "veri"), { recursive: true });
    writeFileSync(profilePath, "- eski tercih\n");
    const { query, calls } = fakeQuery();
    const y = new CoordinatorManager({
      role,
      db,
      log,
      repo: repo,
      query,
      extraPath: () => null,
      projects: () => projects,
      generalFolder: join(dir, "veri", "koordinator"),
      profilePath: profilePath,
      summarizer: async (prompt) => {
        summaryPrompts.push(prompt);
        return "## Süren işler\n- düğme işi";
      },
    });
    const webPort = 46_000 + Math.floor(Math.random() * 1000);
    const wss = startTerminalServer(() => false, {
      port: webPort + 1,
      webPort,
      log,
      coordinator: y,
    });
    await new Promise((r) => wss.once("listening", r));
    const ws = new WebSocket(`ws://127.0.0.1:${webPort + 1}${CHAT_WS_PATH}`, {
      origin: `http://127.0.0.1:${webPort}`,
    });
    const incoming: ChatServerMessage[] = [];
    ws.on("message", (d) => incoming.push(JSON.parse(String(d)) as ChatServerMessage));
    await new Promise((r) => ws.once("open", r));
    const waitMs = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      // Sabit beklemeler yük altında yetmiyordu (paralel test koşusu): koşul beklenir.
      const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 5000, interval: 10 });
      ws.send(JSON.stringify({ t: "gonder", text: "iş var" }));
      await wait(() => expect(y.snapshot().busy).toBe(true));
      const first = calls.length;
      // çalışırken (result gelmedi) düğme: dokunulmaz
      ws.send(JSON.stringify({ t: "yeni_oturum" }));
      await waitMs(50);
      expect(calls.length).toBe(first);
      expect(summaryPrompts).toHaveLength(0);

      calls.at(-1)!.push({ type: "result", subtype: "success", result: "tamam" });
      await wait(() => expect(y.snapshot().busy).toBe(false));
      writeFileSync(profilePath, "- yeni tercih\n");
      ws.send(JSON.stringify({ t: "yeni_oturum" }));
      await wait(() => expect(calls.length).toBe(first + 1));
      expect(summaryPrompts).toHaveLength(1);
      const fresh = append(calls.at(-1)!.options);
      expect(fresh).toContain("- yeni tercih");
      expect(fresh).toContain("- düğme işi");
      await wait(() =>
        expect(
          incoming.some(
            (m) => m.t === "mesaj" && m.item.kind === "sistem" && m.item.text === MANUAL_NOTE,
          ),
        ).toBe(true),
      );
      ws.close();
    } finally {
      await new Promise((r) => wss.close(r));
      y.stop();
    }
  });
});
