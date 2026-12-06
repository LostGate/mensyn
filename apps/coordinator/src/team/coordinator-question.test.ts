// Soru kartı (AskUserQuestion) ve yapılacaklar listesi (TaskCreate/TaskUpdate) uçtan uca: sahte SDK
// akışı → oturum → sohbet yayını → cevap aracın sonucu olarak SDK'ya döner.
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
import { closeOpenChatItems, listChatItems, openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { teamRoleList, type ChatServerMessage } from "@workspace/shared";
import type { Logger } from "../logger";
import { CoordinatorSession, type SessionRepo } from "./coordinator-session";
import { parseChatMessage } from "./server";

const role = teamRoleList().find((r) => r.id === "koordinator")!;
const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;

function fakeQuery() {
  const calls: { options: Options; push: (m: unknown) => void; end: () => void }[] = [];
  const query = ((params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    const queue: unknown[] = [];
    let wake: (() => void) | null = null;
    let done = false;
    const call = {
      options: params.options,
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
      for await (const _ of params.prompt) void _;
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

const QUESTION = {
  questions: [
    {
      question: "Hangi renk?",
      header: "Renk",
      multiSelect: false,
      options: [
        { label: "Mavi (Önerilen)", description: "Marka rengi" },
        { label: "Yeşil", description: "Durum rengi" },
      ],
    },
  ],
};

const toolCall = (id: string, name: string, input: unknown) => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] },
});
const toolResult = (id: string, content: string) => ({
  type: "user",
  parent_tool_use_id: null,
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] },
});

describe("Koordinatör soru kartı ve yapılacaklar", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let repo: SessionRepo;
  let sessions: Record<string, string>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-soru-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    sessions = { koordinator: "eski" };
    repo = {
      workspaceRoot: "C:/workspace",
      sessionOf: (id) => sessions[id],
      saveSession: (id, s) => (sessions[id] = s),
      writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "a.json") }),
    };
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const session = (query: ReturnType<typeof fakeQuery>["query"]) =>
    new CoordinatorSession({ role, db, log, repo: repo, query, extraPath: () => null });

  it("yapılacaklar araçlarını SDK oturumunda açar", () => {
    const { query, calls } = fakeQuery();
    session(query).start();
    expect(calls[0]!.options.env).toMatchObject({ CLAUDE_CODE_ENABLE_TODO_TOOLS: "1" });
  });

  it("AskUserQuestion izin kartına değil soru kartına düşer; cevap answers ile döner", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    const seen: ChatServerMessage[] = [];
    o.subscribe((m) => seen.push(m));
    o.start();
    const p = calls[0]!.options.canUseTool!("AskUserQuestion", QUESTION, {
      signal: new AbortController().signal,
    } as never);
    await tick();
    expect(seen.some((m) => m.t === "izin")).toBe(false);
    const card = seen.find((m) => m.t === "mesaj" && m.item.kind === "soru");
    if (card?.t !== "mesaj" || card.item.kind !== "soru") throw new Error("soru kartı yok");
    expect(card.item.status).toBe("bekliyor");
    expect(card.item.questions[0]).toMatchObject({
      question: "Hangi renk?",
      title: "Renk",
      multi: false,
    });
    expect(o.snapshot().busy).toBe(true);
    expect(o.gecmis().items.some((x) => x.kind === "soru")).toBe(true);

    // Sorulmayan soru ve boş cevap atılır; hiç cevap kalmazsa kabul edilmez.
    expect(o.questionAnswer(card.item.id, { "Başka?": "x" })).toBe(false);
    expect(o.questionAnswer(card.item.id, { "Hangi renk?": "Yeşil", "Başka?": "x" })).toBe(true);
    await expect(p).resolves.toEqual({
      behavior: "allow",
      updatedInput: { ...QUESTION, answers: { "Hangi renk?": "Yeşil" } },
    });
    expect(o.questionAnswer(card.item.id, { "Hangi renk?": "Mavi" })).toBe(false);
    const record = listChatItems(db, 10, null).find((x) => x.kind === "soru");
    expect(record).toMatchObject({ status: "cevaplandi", answers: { "Hangi renk?": "Yeşil" } });
    expect(o.snapshot().busy).toBe(false);
  });

  it("atlanan soru ret olarak döner; iptal edilen soru kartı kapanır", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    o.start();
    const canUseTool = calls[0]!.options.canUseTool!;
    const p1 = canUseTool("AskUserQuestion", QUESTION, {
      signal: new AbortController().signal,
    } as never);
    const id1 = o.gecmis().items.find((x) => x.kind === "soru")!.id;
    expect(o.questionAnswer(id1, null)).toBe(true);
    await expect(p1).resolves.toMatchObject({ behavior: "deny" });

    const open = new AbortController();
    const p2 = canUseTool("AskUserQuestion", QUESTION, { signal: open.signal } as never);
    open.abort();
    await expect(p2).resolves.toMatchObject({ behavior: "deny" });
    const states = listChatItems(db, 10, null).flatMap((x) =>
      x.kind === "soru" ? [x.status] : [],
    );
    expect(states).toEqual(["atlandi", "iptal"]);
  });

  it("bozuk soru girdisi kart açmadan reddedilir", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    o.start();
    await expect(
      calls[0]!.options.canUseTool!("AskUserQuestion", { questions: "x" }, {
        signal: new AbortController().signal,
      } as never),
    ).resolves.toMatchObject({ behavior: "deny" });
    expect(o.gecmis().items).toHaveLength(0);
  });

  it("servis yeniden başlayınca cevap bekleyen soru 'iptal' olur", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    o.start();
    void calls[0]!.options.canUseTool!("AskUserQuestion", QUESTION, {
      signal: new AbortController().signal,
    } as never);
    expect(closeOpenChatItems(db, null)).toBe(1);
    expect(listChatItems(db, 10, null)[0]).toMatchObject({ kind: "soru", status: "iptal" });
  });

  it("TaskCreate/TaskUpdate listeyi canlı yayınlar, araç satırı düşürmez; sürdürülen oturumda kalır", async () => {
    const { query, calls } = fakeQuery();
    const o = session(query);
    const seen: ChatServerMessage[] = [];
    o.subscribe((m) => seen.push(m));
    o.start();
    const c = calls[0]!;
    c.push(
      toolCall("t1", "TaskCreate", { subject: "Testleri yaz", activeForm: "Testleri yazıyor" }),
    );
    c.push(toolResult("t1", "Task #1 created successfully: Testleri yaz"));
    c.push(toolCall("t2", "TaskCreate", { subject: "Teslim et" }));
    c.push(toolResult("t2", "Task #2 created successfully: Teslim et"));
    c.push(toolCall("t3", "TaskUpdate", { taskId: "1", status: "in_progress" }));
    c.push(toolResult("t3", "Updated task #1 status"));
    await tick();
    await tick();
    const lists = seen.flatMap((m) => (m.t === "yapilacaklar" ? [m.list] : []));
    expect(lists).toHaveLength(3);
    expect(lists.at(-1)).toEqual([
      { id: "1", text: "Testleri yaz", activeText: "Testleri yazıyor", status: "suruyor" },
      { id: "2", text: "Teslim et", status: "bekliyor" },
    ]);
    expect(seen.some((m) => m.t === "mesaj" && m.item.kind === "arac")).toBe(false);
    expect(o.gecmis().todos).toHaveLength(2);

    // Süreç düşer, aynı oturum sürdürülür: liste kayıttan geri gelir.
    o.stop();
    const second = fakeQuery();
    const o2 = session(second.query);
    o2.start();
    expect(second.calls[0]!.options.resume).toBeTruthy();
    expect(o2.gecmis().todos).toHaveLength(2);
    // Yeni (fresh) oturumda görev kimlikleri baştan başlar: liste temizlenir.
    o2.yenile("yeni oturum");
    expect(o2.gecmis().todos).toEqual([]);
    o2.stop();
  });

  it("ws: soru_cevap çerçevesi ayrıştırılır (cevaplar ya da atla)", () => {
    expect(
      parseChatMessage(
        JSON.stringify({ t: "soru_cevap", id: "a", answers: { "S?": "X", n: 1 } }),
      ),
    ).toEqual({ t: "soru_cevap", id: "a", answers: { "S?": "X" } });
    expect(
      parseChatMessage(JSON.stringify({ t: "soru_cevap", id: "a", answers: null })),
    ).toEqual({ t: "soru_cevap", id: "a", answers: null });
    expect(
      parseChatMessage(JSON.stringify({ t: "soru_cevap", id: "a", answers: [] })),
    ).toBeNull();
  });
});
