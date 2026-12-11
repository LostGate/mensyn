import { mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  JsonlQueue,
  MESSAGE_LIMIT,
  TURN_STALE_MS,
  toolAction,
  isWebTool,
  sessionFile,
  sessionSummary,
  lastMessages,
  memberAction,
} from "./activity";

const T = "2026-09-27T10:00:00.000Z";
const now = Date.parse(T);
const at = (ms: number) => new Date(now + ms).toISOString();

const assistant = (time: string, content: unknown[]) =>
  JSON.stringify({ type: "assistant", timestamp: time, message: { content } });
const result = (time: string, id: string) =>
  JSON.stringify({
    type: "user",
    timestamp: time,
    message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
  });

describe("webAraciMi / araştırma eylemi", () => {
  const T = "2026-10-20T10:00:00Z";
  it("web araması, sayfa, tarayıcı ve indirme komutu araştırmadır", () => {
    expect(toolAction("WebSearch", { query: "esp32 fiyat" }, T)).toEqual({
      kind: "arastiriyor",
      detail: "esp32 fiyat",
      time: T,
    });
    expect(toolAction("WebFetch", { url: "https://docs.x.com/a?b" }, T)).toMatchObject({
      kind: "arastiriyor",
      detail: "docs.x.com",
    });
    expect(
      toolAction("mcp__claude-in-chrome__navigate", { url: "https://a.com" }, T),
    ).toMatchObject({ kind: "arastiriyor", detail: "Browser · navigate" });
    expect(isWebTool("mcp__Claude_Browser__read_page", {})).toBe(true);
    expect(
      toolAction(
        "Bash",
        { command: "yt-dlp -f best https://youtu.be/x", description: "Videoyu indir" },
        T,
      ),
    ).toMatchObject({ kind: "arastiriyor", detail: "Videoyu indir" });
    expect(
      isWebTool("Bash", { command: "cd /tmp && curl -sL https://example.com -o a.html" }),
    ).toBe(true);
    expect(isWebTool("PowerShell", { command: "Invoke-WebRequest https://x.com -OutFile a" })).toBe(
      true,
    );
  });
  it("kod araması, yerel istek ve başka MCP araştırma sayılmaz", () => {
    expect(toolAction("Grep", { pattern: "foo" }, T).kind).toBe("arama");
    expect(isWebTool("Bash", { command: "curl -s http://localhost:4101/api/saglik" })).toBe(false);
    expect(isWebTool("Bash", { command: "curl http://127.0.0.1:3000" })).toBe(false);
    expect(isWebTool("Bash", { command: "npm test" })).toBe(false);
    expect(isWebTool("Bash", { command: "cat curling.txt" })).toBe(false);
    expect(isWebTool("mcp__blender__execute", {})).toBe(false);
    expect(isWebTool("Read", { file_path: "a.ts" })).toBe(false);
  });
});

describe("aracEylemi", () => {
  it("araçları eylem türüne eşler", () => {
    expect(toolAction("Read", { file_path: "C:/a/team-view.tsx" }, T)).toEqual({
      kind: "okuyor",
      detail: "team-view.tsx",
      time: T,
    });
    expect(toolAction("Edit", { file_path: "C:/a/b.ts" }, T).kind).toBe("yaziyor");
    expect(toolAction("Bash", { command: "npm test\nx", description: "" }, T)).toMatchObject({
      kind: "test",
      detail: "npm test",
    });
    expect(toolAction("Grep", { pattern: "foo" }, T)).toMatchObject({
      kind: "arama",
      detail: "foo",
    });
    expect(toolAction("SendMessage", { to: "arge [72ce6b]", summary: "fiyat" }, T)).toMatchObject({
      kind: "mesaj",
      recipient: "arge",
      detail: "fiyat",
    });
    expect(toolAction("Agent", { description: "Kod tara" }, T)).toMatchObject({
      kind: "bekliyor",
      detail: "Kod tara",
    });
  });

  it("işin türü: test, render, belge, görsel, düz komut", () => {
    const bash = (command: string) => toolAction("Bash", { command }, T).kind;
    expect(bash("npm run typecheck")).toBe("test");
    expect(bash("npx vitest run apps/web")).toBe("test");
    expect(bash("cd C:/x && calisma teslim")).toBe("test");
    expect(bash("npm run build")).toBe("test");
    expect(bash("cat test.txt")).toBe("komut");
    expect(bash("git status")).toBe("komut");
    expect(bash("nazik calistir blender -b kol.blend -f 1")).toBe("render");
    expect(bash("cd C:/x; nazik calistir -- cad calistir cekimler.py -- C:/y")).toBe("render");
    // nazik yalnız sıraya sokar: test/derleme render sayılmaz.
    expect(bash("cd C:/x && nazik calistir -- npm run typecheck -w apps/coordinator")).toBe("test");
    expect(bash("nazik calistir -- npx vitest run apps/coordinator")).toBe("test");
    expect(bash("nazik calistir -- node yuk-testi.mjs")).toBe("komut");
    expect(bash('"C:/Program Files/Blender/blender.exe" -b a.blend')).toBe("render");
    expect(bash("python rapor.py -o teslim/rapor.pdf")).toBe("belge");
    expect(toolAction("PowerShell", { command: "npm test" }, T).kind).toBe("test");
    expect(toolAction("Write", { file_path: "C:/t/rapor.docx" }, T).kind).toBe("belge");
    expect(toolAction("Write", { file_path: "C:/t/logo.svg" }, T).kind).toBe("gorsel");
    expect(toolAction("Skill", { skill: "anthropic-skills:pdf" }, T).kind).toBe("belge");
    expect(toolAction("Skill", { skill: "humanizer" }, T).kind).toBe("dusunuyor");
    expect(toolAction("mcp__blender__render_image", {}, T)).toMatchObject({
      kind: "render",
      detail: "Blender · render_image",
    });
    expect(toolAction("mcp__recraft__generate_image", {}, T).kind).toBe("gorsel");
    expect(toolAction("mcp__roblox-studio__execute_luau", {}, T)).toMatchObject({
      kind: "komut",
      detail: "Studio · execute_luau",
    });
    expect(toolAction("Monitor", { command: "npm test" }, T).kind).toBe("komut");
  });
});

describe("oturumOzeti + uyeEylemi", () => {
  it("sonuçlanmamış son aracı eylem yapar; sonuç gelince düşünüyor/boşta", () => {
    const lines = [
      '{"yarım satır',
      assistant(at(-5000), [
        { type: "tool_use", id: "t1", name: "Read", input: { file_path: "x.md" } },
      ]),
      result(at(-4000), "t1"),
      assistant(at(-3000), [
        {
          type: "tool_use",
          id: "t2",
          name: "SendMessage",
          input: { to: "koordinator", message: "bitti\nayrıntı" },
        },
      ]),
      result(at(-2500), "t2"),
      assistant(at(-2000), [
        { type: "tool_use", id: "t3", name: "Edit", input: { file_path: "y.ts" } },
      ]),
      JSON.stringify({
        type: "assistant",
        isSidechain: true,
        timestamp: at(-1000),
        message: { content: [] },
      }),
    ];
    const summary = sessionSummary(lines);
    expect(summary.pendingTool?.id).toBe("t3");
    expect(summary.messages).toEqual([
      { id: "t2", recipient: "koordinator", time: at(-3000), summary: "bitti" },
    ]);

    const status = { open: true, approvalTime: null };
    expect(memberAction(summary, status, now)).toMatchObject({ kind: "yaziyor", detail: "y.ts" });

    // Araç sonucu geldi, model cevabı yazıyor: tur sürüyor.
    const resultAfter = sessionSummary([...lines, result(at(-500), "t3")]);
    expect(memberAction(resultAfter, status, now)?.kind).toBe("dusunuyor");
    expect(memberAction(resultAfter, { ...status, approvalTime: T }, now)).toEqual({
      kind: "onay",
      time: T,
    });
    expect(memberAction(resultAfter, { ...status, open: false }, now)).toBeUndefined();

    // end_turn ya da turn_duration turu kapatır; sonrasındaki özet (recap) çalışmak sayılmaz.
    const done = sessionSummary([
      ...lines,
      result(at(-500), "t3"),
      JSON.stringify({
        type: "assistant",
        timestamp: at(-300),
        message: { stop_reason: "end_turn", content: [{ type: "text", text: "Tamam." }] },
      }),
      JSON.stringify({ type: "system", subtype: "turn_duration", timestamp: at(-290) }),
      JSON.stringify({ type: "system", subtype: "away_summary", timestamp: at(-100) }),
    ]);
    expect(done.kind).toBeNull();
    expect(memberAction(done, status, now)).toBeUndefined();
  });

  it("yeni mesaj turu başlatır; kesinti ve bayat tur boşta sayılır", () => {
    const finished = JSON.stringify({
      type: "assistant",
      timestamp: at(-60_000),
      message: { stop_reason: "end_turn", content: [{ type: "text", text: "Bitti." }] },
    });
    const newMessage = JSON.stringify({
      type: "user",
      timestamp: at(-1000),
      message: {
        content: '<cross-session-message from-name="koordinator">iş</cross-session-message>',
      },
    });
    const status = { open: true, approvalTime: null };
    expect(memberAction(sessionSummary([finished, newMessage]), status, now)?.kind).toBe(
      "dusunuyor",
    );

    const interruption = JSON.stringify({
      type: "user",
      timestamp: at(-500),
      message: { content: [{ type: "text", text: "[Request interrupted by user]" }] },
    });
    expect(
      memberAction(sessionSummary([finished, newMessage, interruption]), status, now),
    ).toBeUndefined();

    const meta = JSON.stringify({
      type: "user",
      isMeta: true,
      timestamp: at(-500),
      message: { content: "caveat" },
    });
    expect(memberAction(sessionSummary([finished, meta]), status, now)).toBeUndefined();

    // Sürdürmede yeniden oynatılan görev bildirimi yalnızca kayda yazılır; model çalışmaz.
    const synthetic = JSON.stringify({
      type: "assistant",
      timestamp: at(-600),
      message: {
        model: "<synthetic>",
        stop_reason: "stop_sequence",
        content: [{ type: "text", text: "No response requested." }],
      },
    });
    const notification = JSON.stringify({
      type: "user",
      timestamp: at(-500),
      queueTranscriptOnly: true,
      origin: { kind: "task-notification" },
      message: { content: "<task-notification><status>stopped</status></task-notification>" },
    });
    expect(
      memberAction(sessionSummary([finished, synthetic, notification]), status, now),
    ).toBeUndefined();

    expect(memberAction(sessionSummary([newMessage]), status, now + TURN_STALE_MS)).toBeUndefined();
  });
});

describe("compact sonrası durum", () => {
  const status = { open: true, approvalTime: null };
  const finished = JSON.stringify({
    type: "assistant",
    timestamp: at(-120_000),
    message: { stop_reason: "end_turn", content: [{ type: "text", text: "Bitti." }] },
  });
  const limit = (trigger: string, time: string) =>
    JSON.stringify({
      type: "system",
      subtype: "compact_boundary",
      timestamp: time,
      compactMetadata: { trigger },
    });
  const user = (time: string, content: unknown, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ type: "user", timestamp: time, message: { content }, ...extra });
  // Claude Code'un elle /compact sonrası yazdığı sıra (gerçek kayıttan).
  const manual = [
    finished,
    limit("manual", at(-2000)),
    user(at(-2100), "This session is being continued from a previous conversation…", {
      isCompactSummary: true,
      isVisibleInTranscriptOnly: true,
    }),
    user(at(-60_000), "<local-command-caveat>Caveat: …</local-command-caveat>", {
      isMeta: true,
    }),
    user(
      at(-60_000),
      "<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args></command-args>",
    ),
    user(
      at(-1900),
      "<local-command-stdout>Compacted (ctrl+o to see full summary)</local-command-stdout>",
    ),
    JSON.stringify({ type: "attachment", timestamp: at(-2000), attachment: { type: "plan_mode" } }),
  ];

  it("elle /compact bitince boşta; işe başlamış sayılmaz", () => {
    const summary = sessionSummary(manual);
    expect(summary.kind).toBeNull();
    expect(memberAction(summary, status, now)).toBeUndefined();
  });

  it("compact sırasında takılı tur da elle compact ile kapanır", () => {
    const half = JSON.stringify({
      type: "assistant",
      timestamp: at(-90_000),
      message: { stop_reason: "tool_use", content: [] },
    });
    expect(memberAction(sessionSummary([half, ...manual.slice(1)]), status, now)).toBeUndefined();
  });

  it("compact sonrası gelen gerçek mesaj turu başlatır", () => {
    const summary = sessionSummary([
      ...manual,
      user(at(-500), '<cross-session-message from-name="koordinator">iş</cross-session-message>'),
    ]);
    expect(memberAction(summary, status, now)?.kind).toBe("dusunuyor");
  });

  it("otomatik compact tur içinde: tur sürer, bitince boşta", () => {
    const whileLasting = [
      user(at(-30_000), "uzun iş"),
      limit("auto", at(-2000)),
      user(at(-2100), "This session is being continued…", { isCompactSummary: true }),
    ];
    expect(memberAction(sessionSummary(whileLasting), status, now)?.kind).toBe("dusunuyor");
    // Turdan önce/boştayken otomatik compact: özet işe başlamak sayılmaz.
    const idle = [finished, limit("auto", at(-2000)), whileLasting[2]!];
    expect(memberAction(sessionSummary(idle), status, now)).toBeUndefined();
    const done = sessionSummary([
      ...whileLasting,
      JSON.stringify({
        type: "assistant",
        timestamp: at(-100),
        message: { stop_reason: "end_turn", content: [{ type: "text", text: "Tamam." }] },
      }),
    ]);
    expect(memberAction(done, status, now)).toBeUndefined();
  });
});

describe("sonMesajlar", () => {
  it("pencere dışını atar, sıralar ve sınırlar", () => {
    const list = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      sender: "a",
      recipient: "b",
      time: at(-i * 1000),
    }));
    list.push({ id: "eski", sender: "a", recipient: "b", time: at(-10 * 60_000) });
    const r = lastMessages(list, now);
    expect(r).toHaveLength(MESSAGE_LIMIT);
    expect(r.at(-1)!.id).toBe("m0");
    expect(r.some((m) => m.id === "eski")).toBe(false);
  });
});

describe("JsonlKuyrugu + oturumDosyasi", () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-jsonl-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("dosyayı cwd adından bulur, yalnızca sonu okur ve değişmediyse önbellekten verir", () => {
    mkdirSync(join(dir, "C--workspace"));
    const file = join(dir, "C--workspace", "s1.jsonl");
    writeFileSync(
      file,
      `${"x".repeat(5000)}\n${assistant(T, [{ type: "tool_use", id: "a", name: "Bash", input: { command: "ls" } }])}\n`,
    );
    expect(sessionFile("C:/workspace", "s1", dir)).toBe(file);
    expect(sessionFile("C:/baska", "s1", dir)).toBe(file);
    expect(sessionFile("C:/workspace", "yok", dir)).toBeNull();

    const k = new JsonlQueue(1024);
    const first = k.oku(file);
    expect(first?.pendingTool?.name).toBe("Bash");
    expect(k.oku(file)).toBe(first);
    appendFileSync(file, `${result(T, "a")}\n`);
    expect(k.oku(file)?.pendingTool).toBeNull();
  });
});

describe("adres çözümü", () => {
  it("gelen mesajdaki from adresini ada çevirir ve cevabın alıcısına uygular", () => {
    const address = String.raw`uds:\.\pipe\LOCAL\cc-msg-abc`;
    const summary = sessionSummary([
      JSON.stringify({
        type: "user",
        timestamp: at(-3000),
        message: {
          content: `<cross-session-message from="${address}" from-name="koordinator">\nİş\n</cross-session-message>`,
        },
      }),
      assistant(at(-1000), [
        {
          type: "tool_use",
          id: "c1",
          name: "SendMessage",
          input: { to: address, message: "bitti" },
        },
      ]),
    ]);
    expect(summary.adresler.get(address)).toBe("koordinator");
    expect(summary.messages[0]).toMatchObject({ id: "c1", recipient: "koordinator" });
  });
});

describe("oturumOzeti modeli (model etiketi)", () => {
  const assistant = (model: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      type: "assistant",
      timestamp: T,
      message: { id: `m-${model}`, model, content: [{ type: "text", text: "tamam" }] },
      ...extra,
    });

  it("son ana zincir asistan kaydının modeli; sentetik, API hatası ve yardımcı sayılmaz", () => {
    const summary = sessionSummary([
      assistant("claude-opus-5-5"),
      assistant("claude-fable-5-2"),
      assistant("<synthetic>"),
      assistant("claude-haiku-4-5", { isApiErrorMessage: true }),
      assistant("claude-sonnet-5-5", { isSidechain: true }),
    ]);
    expect(summary.model).toBe("claude-fable-5-2");
  });

  it("asistan kaydı yoksa null", () => {
    expect(sessionSummary([]).model).toBeNull();
  });
});
