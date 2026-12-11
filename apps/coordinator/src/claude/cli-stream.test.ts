// Araçlı tur: stdio izin köprüsü, yerel MCP kaydı, "workspace" adının sınırda çevrilmesi.
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { CliMessage } from "./cli-messages";
import {
  cliStream,
  fromCliToolName,
  localServersOf,
  rememberLocalTools,
  toCliToolName,
  type CliStreamOptions,
} from "./cli-stream";
import { LOCAL_MCP_SERVER, LocalMcpHost, defineTool } from "./mcp-local";

const BASE = { cwd: "C:\\x", env: {}, exe: "claude.exe" };
const RESULT = { type: "result", subtype: "success", is_error: false, num_turns: 1, usage: {} };
const tick = () => new Promise((r) => setTimeout(r, 5));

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
  const written: Record<string, unknown>[] = [];
  let buffer = "";
  child.stdin.on("data", (d: Buffer) => {
    buffer += d.toString();
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      written.push(JSON.parse(buffer.slice(0, i)) as Record<string, unknown>);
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
  return {
    written,
    get args() {
      return args;
    },
    get killed() {
      return killed;
    },
    out: (m: unknown) => child.stdout.write(JSON.stringify(m) + "\n"),
    spawn: (_exe: string, a: string[]) => {
      args = a;
      return child as unknown as ChildProcessWithoutNullStreams;
    },
  };
}

const hosts: LocalMcpHost[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((h) => h.close()));
});

function start(options: Partial<CliStreamOptions>, fake = fakeClaude()) {
  const host = new LocalMcpHost();
  hosts.push(host);
  let config = "";
  const stream = cliStream(
    { ...BASE, prompt: "go", ...options },
    {
      spawn: fake.spawn,
      host,
      writeFiles: (files) => {
        config = files["mcp.json"] ?? "";
        return { dir: "T", cleanup: () => {} };
      },
    },
  );
  const seen: CliMessage[] = [];
  const done = (async () => {
    for await (const m of stream) seen.push(m);
  })();
  return { fake, seen, done, config: () => config };
}

const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];

describe("araç adı çevirisi", () => {
  it("yalnız workspace sunucusunun adları çevrilir, iki yönde", () => {
    expect(toCliToolName("mcp__workspace__soru_sor")).toBe(`mcp__${LOCAL_MCP_SERVER}__soru_sor`);
    expect(fromCliToolName(`mcp__${LOCAL_MCP_SERVER}__soru_sor`)).toBe("mcp__workspace__soru_sor");
    expect(toCliToolName("mcp__sohbet__gorev_ac")).toBe("mcp__sohbet__gorev_ac");
    expect(fromCliToolName("Bash")).toBe("Bash");
  });
});

describe("cliStream", () => {
  it("istemi gönderir, izinleri stdio'dan sorar, sonuçtan sonra girdiyi kapatır", async () => {
    const { fake, seen, done } = start({ allowedTools: ["mcp__workspace__stamp", "Read"] });
    await tick();
    expect(flag(fake.args, "--permission-prompt-tool")).toBe("stdio");
    expect(flag(fake.args, "--allowedTools")).toBe(`mcp__${LOCAL_MCP_SERVER}__stamp,Read`);
    expect(fake.written[0]).toMatchObject({ type: "user", message: { content: "go" } });
    fake.out({ type: "system", subtype: "init", session_id: "s", model: "m" });
    fake.out(RESULT);
    await done;
    expect(seen.map((m) => m.type)).toEqual(["system", "result"]);
  });

  it("araç sunucusunu yerel uca kaydeder; workspace adı CLI adına çevrilir", async () => {
    const stamp = defineTool("stamp", "Stamp.", { label: z.string() }, async (a) => ({
      content: [{ type: "text", text: `stamp-${a.label}` }],
    }));
    const { fake, done, config } = start({ localServers: { workspace: [stamp], sohbet: [stamp] } });
    await tick();
    const servers = (
      JSON.parse(config()) as {
        mcpServers: Record<string, { url: string; headers: Record<string, string> }>;
      }
    ).mcpServers;
    expect(Object.keys(servers).sort()).toEqual(["sohbet", LOCAL_MCP_SERVER].sort());
    const call = await fetch(servers[LOCAL_MCP_SERVER]!.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...servers[LOCAL_MCP_SERVER]!.headers },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "stamp", arguments: { label: "a" } },
      }),
    });
    expect(
      ((await call.json()) as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ).toBe("stamp-a");
    fake.out(RESULT);
    await done;
    // Tur bitince kayıt kapanır: anahtar geçersiz.
    const after = await fetch(servers[LOCAL_MCP_SERVER]!.url, {
      method: "POST",
      headers: servers[LOCAL_MCP_SERVER]!.headers,
      body: "{}",
    });
    expect(after.status).toBe(404);
  });

  it("izin sorusu kapıya SDK adıyla gider; izin girdiyi, ret mesajı taşır", async () => {
    const asked: string[] = [];
    const { fake, done } = start({
      gate: async (toolName, input) => {
        asked.push(toolName);
        return input.command === "ok"
          ? { behavior: "allow" }
          : { behavior: "deny", message: "No.", interrupt: true };
      },
    });
    await tick();
    fake.out({
      type: "control_request",
      request_id: "r1",
      request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "ok" } },
    });
    fake.out({
      type: "control_request",
      request_id: "r2",
      request: {
        subtype: "can_use_tool",
        tool_name: `mcp__${LOCAL_MCP_SERVER}__soru_sor`,
        input: { question: "?" },
      },
    });
    await tick();
    expect(asked).toEqual(["Bash", "mcp__workspace__soru_sor"]);
    const responses = fake.written.filter((w) => w.type === "control_response");
    expect(responses).toEqual([
      {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: "r1",
          response: { behavior: "allow", updatedInput: { command: "ok" } },
        },
      },
      {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: "r2",
          response: { behavior: "deny", message: "No.", interrupt: true },
        },
      },
    ]);
    fake.out(RESULT);
    await done;
  });

  it("kapı yoksa ya da fırlatırsa çağrı reddedilir", async () => {
    const none = start({});
    await tick();
    none.fake.out({
      type: "control_request",
      request_id: "r1",
      request: { subtype: "can_use_tool", tool_name: "Bash", input: {} },
    });
    await tick();
    expect(none.fake.written[1]).toMatchObject({ response: { response: { behavior: "deny" } } });
    none.fake.out(RESULT);
    await none.done;

    const throwing = start({
      gate: async () => {
        throw new Error("gate broke");
      },
    });
    await tick();
    throwing.fake.out({
      type: "control_request",
      request_id: "r1",
      request: { subtype: "can_use_tool", tool_name: "Bash", input: {} },
    });
    await tick();
    expect(throwing.fake.written[1]).toMatchObject({
      response: { response: { behavior: "deny", message: "gate broke" } },
    });
    throwing.fake.out(RESULT);
    await throwing.done;
  });

  it("CLI soruyu iptal ederse ya da tur biterse bekleyen karar iptal sinyali alır, cevap yazılmaz", async () => {
    const signals: AbortSignal[] = [];
    const { fake, done } = start({
      gate: (_t, _i, signal) =>
        new Promise((resolve) => {
          signals.push(signal);
          signal.addEventListener("abort", () => resolve({ behavior: "deny", message: "closed" }));
        }),
    });
    await tick();
    for (const id of ["r1", "r2"]) {
      fake.out({
        type: "control_request",
        request_id: id,
        request: { subtype: "can_use_tool", tool_name: "Bash", input: {} },
      });
    }
    await tick();
    fake.out({ type: "control_cancel_request", request_id: "r1" });
    await tick();
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    fake.out(RESULT);
    await done;
    expect(signals[1]!.aborted).toBe(true);
    expect(fake.written.filter((w) => w.type === "control_response")).toEqual([]);
  });

  it("asistan mesajındaki araç adları SDK adlarıyla verilir", async () => {
    const { fake, seen, done } = start({});
    await tick();
    fake.out({
      type: "assistant",
      parent_tool_use_id: null,
      message: {
        content: [
          { type: "text", text: "hi" },
          { type: "tool_use", id: "t1", name: `mcp__${LOCAL_MCP_SERVER}__adim_bildir`, input: {} },
          { type: "tool_use", id: "t2", name: "Bash", input: {} },
        ],
      },
    });
    fake.out(RESULT);
    await done;
    const content = (seen[0] as { message: { content: { name?: string }[] } }).message.content;
    expect(content.map((b) => b.name)).toEqual([undefined, "mcp__workspace__adim_bildir", "Bash"]);
  });

  it("iptal süreci kapatır ve fırlatır; baştan iptalliyse süreç açılmaz", async () => {
    const abort = new AbortController();
    const { fake, done } = start({ abortSignal: abort.signal });
    await tick();
    abort.abort();
    await expect(done).rejects.toThrow(/aborted/);
    expect(fake.killed).toBe(true);

    const never = fakeClaude();
    const early = start({ abortSignal: abort.signal }, never);
    await expect(early.done).rejects.toThrow(/aborted/);
    expect(never.args).toEqual([]);
  });

  it("süreç sonuç vermeden çıkarsa hata verir", async () => {
    const fake = fakeClaude();
    const { done } = start({}, fake);
    await tick();
    fake.spawn("", fake.args).emit("close", 1);
    await expect(done).rejects.toThrow(/exited without a result/);
  });
});

describe("localServersOf", () => {
  it("hatırlanan araç listesini döner; bilinmeyen sunucu hatadır", () => {
    const tools = [defineTool("a", "A.", {}, async () => ({ content: [] }))];
    const server = rememberLocalTools({ type: "sdk", name: "workspace" }, tools);
    expect(localServersOf({ workspace: server })).toEqual({ workspace: tools });
    expect(localServersOf(undefined)).toEqual({});
    expect(() => localServersOf({ x: { type: "sdk" } })).toThrow(/no tool list/);
  });
});
