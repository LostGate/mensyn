// Koordinatör oturumunun sorgu uyarlayıcısı: bayraklar, initialize, girdi akışı, izin ve kanca
// istekleri, denetim işlevleri, kapanış.
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildCommand } from "./cli-process";
import { cliOptionsOf, cliQuery } from "./cli-query";
import { rememberLocalTools } from "./cli-stream";
import { LOCAL_MCP_SERVER, LocalMcpHost, defineTool } from "./mcp-local";

const RESULT = { type: "result", subtype: "success", is_error: false, num_turns: 1, usage: {} };
const tick = () => new Promise((r) => setTimeout(r, 5));

async function until<T>(read: () => T | undefined | false | null): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const v = read();
    if (v) return v;
    await tick();
  }
  throw new Error("condition not met");
}

type Line = Record<string, unknown> & { request?: Record<string, unknown>; request_id?: string };

/** Sahte `claude` süreci: stdin satırlarını toplar; test stdout'a mesaj yazar. */
function fakeClaude() {
  const child = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    kill: () => boolean;
  };
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  const written: Line[] = [];
  let buffer = "";
  child.stdin.on("data", (d: Buffer) => {
    buffer += d.toString();
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      written.push(JSON.parse(buffer.slice(0, i)) as Line);
      buffer = buffer.slice(i + 1);
    }
  });
  let closed = false;
  const exit = (code: number | null) => {
    if (closed) return;
    closed = true;
    child.stdout.end();
    setImmediate(() => child.emit("close", code));
  };
  child.stdin.on("end", () => exit(0));
  let killed = false;
  child.kill = () => {
    killed = true;
    exit(null);
    return true;
  };
  let args: string[] = [];
  const out = (m: unknown) => child.stdout.write(JSON.stringify(m) + "\n");
  return {
    written,
    get args() {
      return args;
    },
    get killed() {
      return killed;
    },
    out,
    /** Verilen türdeki denetim isteğini bekler ve cevaplar. */
    async answer(subtype: string, response: unknown = {}) {
      const req = await until(() =>
        written.find(
          (w) => w.type === "control_request" && w.request?.subtype === subtype && !w.done,
        ),
      );
      req.done = true;
      out({
        type: "control_response",
        response: { subtype: "success", request_id: req.request_id, response },
      });
      return req.request ?? {};
    },
    spawn: (_exe: string, a: string[]) => {
      args = a;
      return child as unknown as ChildProcessWithoutNullStreams;
    },
  };
}

/** Oturumun girdi kuyruğu gibi: açık kalan kullanıcı mesajı akışı. */
function inputQueue() {
  const waiting: SDKUserMessage[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  return {
    push(text: string) {
      waiting.push({
        type: "user",
        message: { role: "user", content: text },
        parent_tool_use_id: null,
      } as SDKUserMessage);
      wake?.();
    },
    end() {
      ended = true;
      wake?.();
    },
    async *[Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
      for (;;) {
        const m = waiting.shift();
        if (m) {
          yield m;
          continue;
        }
        if (ended) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    },
  };
}

const hosts: LocalMcpHost[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((h) => h.close()));
});

function start(options: Options = {}, fake = fakeClaude()) {
  const host = new LocalMcpHost();
  hosts.push(host);
  const input = inputQueue();
  let config = "";
  const q = cliQuery(
    { prompt: input, options: { cwd: "C:\\x", env: {}, ...options } },
    {
      exe: "claude.exe",
      spawn: fake.spawn,
      host,
      writeFiles: (files) => {
        config = files["mcp.json"] ?? "";
        return { dir: "T", cleanup: () => {} };
      },
    },
  );
  const seen: Record<string, unknown>[] = [];
  let error: unknown;
  const done = (async () => {
    try {
      for await (const m of q) seen.push(m as unknown as Record<string, unknown>);
    } catch (err) {
      error = err;
    }
  })();
  return { fake, q, input, seen, done, config: () => config, error: () => error };
}

const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];

describe("cliOptionsOf", () => {
  it("oturum seçeneklerini bayraklara çevirir", () => {
    const o = cliOptionsOf({
      cwd: "C:\\x",
      env: { A: "1" },
      model: "opus",
      systemPrompt: { type: "preset", preset: "claude_code", append: "ROL" },
      permissionMode: "auto",
      includePartialMessages: true,
      thinking: { type: "adaptive", display: "summarized" },
      allowedTools: ["mcp__workspace__sonuc_goster", "Read"],
      resume: "s-1",
      resumeSessionAt: "u-9",
      extraArgs: {
        name: "koordinator",
        settings: "C:\\x\\settings.json",
        "strict-mcp-config": null,
        "replay-user-messages": null,
      },
    });
    expect(o.appendSystemPrompt).toBe("ROL");
    expect(o.systemPrompt).toBeUndefined();
    expect(o.permissionPromptTool).toBe("stdio");
    expect(o.persistSession).toBe(true);
    expect(o.allowedTools).toEqual([`mcp__${LOCAL_MCP_SERVER}__sonuc_goster`, "Read"]);
    expect(o.resume).toBe("s-1");
    expect(o.extraArgs).toEqual([
      "--thinking=adaptive",
      "--thinking-display",
      "summarized",
      "--resume-session-at",
      "u-9",
      "--name",
      "koordinator",
      "--settings",
      "C:\\x\\settings.json",
      "--replay-user-messages",
    ]);
  });

  it("effort seçeneği --effort bayrağına gider (kullanıcı settings.json'u geçmesin)", () => {
    expect(cliOptionsOf({ effort: "medium" }).effort).toBe("medium");
    expect(cliOptionsOf({ effort: "high" }).effort).toBe("high");
    expect(cliOptionsOf({}).effort).toBeUndefined();
    expect(buildCommand(cliOptionsOf({ cwd: "C:/x", effort: "medium" })).args).toEqual(
      expect.arrayContaining(["--effort", "medium"]),
    );
  });

  it("düz metin sistem istemi Claude Code isteminin yerine geçer", () => {
    expect(cliOptionsOf({ systemPrompt: "YALNIZ" }).systemPrompt).toBe("YALNIZ");
  });
});

describe("cliQuery", () => {
  it("süreci oturum bayraklarıyla açar; ilk satır initialize, kancalar kimlikleriyle gider", async () => {
    const s = start({
      sessionId: "s-new",
      hooks: {
        PreToolUse: [{ matcher: "SendMessage", hooks: [async () => ({})], timeout: 240 }],
      },
    });
    const init = await s.fake.answer("initialize", { models: [], commands: [] });
    expect(s.fake.written[0]?.request?.subtype).toBe("initialize");
    expect(init.hooks).toEqual({
      PreToolUse: [{ matcher: "SendMessage", hookCallbackIds: ["hook_0"], timeout: 240 }],
    });
    expect(flag(s.fake.args, "--session-id")).toBe("s-new");
    expect(flag(s.fake.args, "--permission-prompt-tool")).toBe("stdio");
    expect(s.fake.args).not.toContain("--no-session-persistence");
    expect(s.fake.args.filter((a) => a === "--strict-mcp-config")).toHaveLength(1);
    s.q.close();
    await s.done;
  });

  it("model ve komut listesi initialize yanıtından gelir", async () => {
    const s = start();
    const models = [{ value: "opus", displayName: "Opus", description: "" }];
    const commands = [{ name: "compact", description: "", argumentHint: "" }];
    void s.fake.answer("initialize", { models, commands });
    expect(await s.q.supportedModels()).toEqual(models);
    expect(await s.q.supportedCommands()).toEqual(commands);
    s.q.close();
    await s.done;
  });

  it("kullanıcı mesajlarını olduğu gibi yazar; sonuçtan sonra da açık kalır", async () => {
    const s = start();
    await s.fake.answer("initialize");
    s.input.push("bir");
    await until(() => s.fake.written.find((w) => w.type === "user"));
    s.fake.out(RESULT);
    await until(() => s.seen.length === 1);
    s.input.push("iki");
    await until(() => s.fake.written.filter((w) => w.type === "user").length === 2);
    s.fake.out(RESULT);
    await until(() => s.seen.length === 2);
    expect(s.fake.killed).toBe(false);
    // Girdi bitince süreç kendiliğinden çıkar, akış hatasız biter.
    s.input.end();
    await s.done;
    expect(s.error()).toBeUndefined();
  });

  it("araç sunucusunu yerel MCP'ye kaydeder ve araç adlarını SDK adlarıyla verir", async () => {
    const tools = [
      defineTool("sonuc_goster", "x", { a: z.string() }, async () => ({ content: [] })),
    ];
    const server = rememberLocalTools({ type: "sdk", name: "workspace" }, tools);
    const s = start({ mcpServers: { workspace: server } } as unknown as Options);
    await s.fake.answer("initialize");
    expect(Object.keys((JSON.parse(s.config()) as { mcpServers: object }).mcpServers)).toEqual([
      LOCAL_MCP_SERVER,
    ]);
    const cliName = `mcp__${LOCAL_MCP_SERVER}__sonuc_goster`;
    s.fake.out({
      type: "stream_event",
      parent_tool_use_id: null,
      event: {
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", name: cliName },
      },
    });
    s.fake.out({
      type: "assistant",
      parent_tool_use_id: null,
      message: { content: [{ type: "tool_use", id: "t1", name: cliName, input: {} }] },
    });
    await until(() => s.seen.length === 2);
    const [event, assistant] = s.seen as unknown as [
      { event: { content_block: { name: string } } },
      { message: { content: { name: string }[] } },
    ];
    expect(event.event.content_block.name).toBe("mcp__workspace__sonuc_goster");
    expect(assistant.message.content[0]?.name).toBe("mcp__workspace__sonuc_goster");
    s.q.close();
    await s.done;
  });

  it("izin sorusu canUseTool'a SDK adıyla gider; karar toolUseID ile döner", async () => {
    const calls: unknown[] = [];
    const s = start({
      canUseTool: async (tool, input, extra) => {
        calls.push([tool, input, extra.toolUseID]);
        return { behavior: "allow" };
      },
    });
    await s.fake.answer("initialize");
    s.fake.out({
      type: "control_request",
      request_id: "r1",
      request: {
        subtype: "can_use_tool",
        tool_name: `mcp__${LOCAL_MCP_SERVER}__x`,
        input: { a: 1 },
        tool_use_id: "t1",
      },
    });
    const reply = await until(() => s.fake.written.find((w) => w.type === "control_response"));
    expect(calls).toEqual([["mcp__workspace__x", { a: 1 }, "t1"]]);
    expect(reply.response).toEqual({
      subtype: "success",
      request_id: "r1",
      response: { behavior: "allow", updatedInput: { a: 1 }, toolUseID: "t1" },
    });
    s.q.close();
    await s.done;
  });

  it("iptal edilen izin sorusunun sinyali kesilir ve cevap yazılmaz", async () => {
    let signal: AbortSignal | undefined;
    const s = start({
      canUseTool: (_t, _i, extra) => {
        signal = extra.signal;
        return new Promise((resolve) =>
          extra.signal.addEventListener("abort", () => resolve({ behavior: "deny", message: "x" })),
        );
      },
    });
    await s.fake.answer("initialize");
    s.fake.out({
      type: "control_request",
      request_id: "r1",
      request: { subtype: "can_use_tool", tool_name: "Bash", input: {}, tool_use_id: "t1" },
    });
    await until(() => signal);
    s.fake.out({ type: "control_cancel_request", request_id: "r1" });
    await until(() => signal?.aborted);
    await tick();
    expect(s.fake.written.some((w) => w.type === "control_response")).toBe(false);
    s.q.close();
    await s.done;
  });

  it("kanca çağrısı kayıtlı işleve gider, çıktısı cevap olur", async () => {
    const s = start({
      hooks: {
        PreToolUse: [
          {
            matcher: "SendMessage",
            hooks: [
              async (input) => ({
                hookSpecificOutput: {
                  hookEventName: "PreToolUse",
                  permissionDecision: "deny",
                  permissionDecisionReason: String((input as { tool_name?: string }).tool_name),
                },
              }),
            ],
          },
        ],
      },
    });
    await s.fake.answer("initialize");
    s.fake.out({
      type: "control_request",
      request_id: "h1",
      request: {
        subtype: "hook_callback",
        callback_id: "hook_0",
        input: { hook_event_name: "PreToolUse", tool_name: "SendMessage", tool_input: {} },
        tool_use_id: "t1",
      },
    });
    const reply = await until(() => s.fake.written.find((w) => w.type === "control_response"));
    expect((reply.response as { response: unknown }).response).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "SendMessage",
      },
    });
    s.q.close();
    await s.done;
  });

  it("denetim işlevleri doğru istekleri yazar", async () => {
    const s = start();
    await s.fake.answer("initialize");
    const run = async (subtype: string, call: () => Promise<unknown>) => {
      const p = call();
      const request = await s.fake.answer(subtype);
      await p;
      return request;
    };
    expect(await run("interrupt", () => s.q.interrupt())).toEqual({ subtype: "interrupt" });
    expect(await run("set_model", () => s.q.setModel("opus"))).toEqual({
      subtype: "set_model",
      model: "opus",
    });
    expect(await run("set_permission_mode", () => s.q.setPermissionMode("plan" as never))).toEqual({
      subtype: "set_permission_mode",
      mode: "plan",
    });
    expect(await run("set_max_thinking_tokens", () => s.q.setMaxThinkingTokens(0))).toEqual({
      subtype: "set_max_thinking_tokens",
      max_thinking_tokens: 0,
    });
    expect(
      await run("apply_flag_settings", () =>
        s.q.applyFlagSettings({ effortLevel: "low" } as never),
      ),
    ).toEqual({ subtype: "apply_flag_settings", settings: { effortLevel: "low" } });
    s.q.close();
    await s.done;
  });

  it("durdurma cevapsız kalırsa süreç kapanır (oturum yeniden açar)", async () => {
    const s = start();
    await s.fake.answer("initialize");
    const p = s.q.interrupt();
    await until(() => s.fake.written.find((w) => w.request?.subtype === "interrupt"));
    s.fake.out({
      type: "control_response",
      response: {
        subtype: "error",
        request_id: s.fake.written.find((w) => w.request?.subtype === "interrupt")?.request_id,
        error: "unsupported",
      },
    });
    await expect(p).rejects.toThrow(/unsupported/);
    expect(s.fake.killed).toBe(true);
    await s.done;
    expect(s.error()).toBeUndefined();
  });

  it("close süreci kapatır, akış hatasız biter", async () => {
    const s = start();
    await s.fake.answer("initialize");
    s.q.close();
    await s.done;
    expect(s.fake.killed).toBe(true);
    expect(s.error()).toBeUndefined();
  });
});
