import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  LocalMcpHost,
  approveTool,
  defineTool,
  type LocalMcpConfig,
  LOCAL_MCP_SERVER,
} from "./mcp-local";

const hosts: LocalMcpHost[] = [];
const newHost = () => {
  const h = new LocalMcpHost();
  hosts.push(h);
  return h;
};
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((h) => h.close()));
});

async function rpc(
  config: LocalMcpConfig,
  method: string,
  params?: unknown,
  init: RequestInit = {},
) {
  const res = await fetch(config.url, {
    method: "POST",
    headers: { "content-type": "application/json", ...config.headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    ...init,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, body: res.status === 200 ? ((await res.json()) as any) : null };
}

const echo = defineTool(
  "echo",
  "Echoes the text.",
  { text: z.string().min(1), times: z.number().int().default(1) },
  async (a) => ({ content: [{ type: "text", text: a.text.repeat(a.times) }] }),
  { annotations: { readOnlyHint: true } },
);

describe("yerel MCP ucu", () => {
  it("yalnız 127.0.0.1'de dinler; anahtarsız ya da yanlış anahtarlı istek 404 alır", async () => {
    const reg = await newHost().register(LOCAL_MCP_SERVER, [echo]);
    expect(reg.config.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{24}$/);
    expect((await rpc({ ...reg.config, headers: {} }, "tools/list")).status).toBe(404);
    expect(
      (await rpc({ ...reg.config, headers: { Authorization: "Bearer yanlis" } }, "tools/list"))
        .status,
    ).toBe(404);
    expect(
      (
        await rpc(
          { ...reg.config, url: reg.config.url.replace(/[0-9a-f]{24}$/, "0".repeat(24)) },
          "ping",
        )
      ).status,
    ).toBe(404);
  });

  it("initialize, tools/list ve tools/call", async () => {
    const reg = await newHost().register(LOCAL_MCP_SERVER, [echo]);
    const init = await rpc(reg.config, "initialize", { protocolVersion: "2025-06-18" });
    expect(init.body.result.protocolVersion).toBe("2025-06-18");
    expect(init.body.result.serverInfo.name).toBe(LOCAL_MCP_SERVER);
    const list = await rpc(reg.config, "tools/list");
    expect(list.body.result.tools).toHaveLength(1);
    expect(list.body.result.tools[0].name).toBe("echo");
    expect(list.body.result.tools[0].inputSchema.properties.text.type).toBe("string");
    expect(list.body.result.tools[0].inputSchema.required).toContain("text");
    expect(list.body.result.tools[0].annotations).toEqual({ readOnlyHint: true });
    const call = await rpc(reg.config, "tools/call", {
      name: "echo",
      arguments: { text: "ab", times: 2 },
    });
    expect(call.body.result).toEqual({ content: [{ type: "text", text: "abab" }] });
    // Şema varsayılanı uygulanır.
    const def = await rpc(reg.config, "tools/call", { name: "echo", arguments: { text: "x" } });
    expect(def.body.result.content[0].text).toBe("x");
  });

  it("bildirim 202, GET 405, bilinmeyen yöntem ve araç hata döner", async () => {
    const reg = await newHost().register(LOCAL_MCP_SERVER, [echo]);
    const note = await fetch(reg.config.url, {
      method: "POST",
      headers: reg.config.headers,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(note.status).toBe(202);
    expect((await fetch(reg.config.url, { headers: reg.config.headers })).status).toBe(405);
    expect((await rpc(reg.config, "yok/yontem")).body.error.code).toBe(-32601);
    expect((await rpc(reg.config, "tools/call", { name: "yok" })).body.error.code).toBe(-32602);
  });

  it("geçersiz girdi ve fırlatan araç, araç hatası olarak döner", async () => {
    const boom = defineTool("boom", "Throws.", {}, async () => {
      throw new Error("patladı");
    });
    const reg = await newHost().register(LOCAL_MCP_SERVER, [echo, boom]);
    const bad = await rpc(reg.config, "tools/call", { name: "echo", arguments: { text: "" } });
    expect(bad.body.result.isError).toBe(true);
    expect(bad.body.result.content[0].text).toMatch(/Invalid arguments: text/);
    const thrown = await rpc(reg.config, "tools/call", { name: "boom", arguments: {} });
    expect(thrown.body.result).toEqual({
      content: [{ type: "text", text: "patladı" }],
      isError: true,
    });
  });

  it("kayıtlar birbirinden yalıtılır; kapatılan kaydın anahtarı geçersizdir", async () => {
    const host = newHost();
    const a = await host.register("a", [echo]);
    const b = await host.register("b", []);
    expect((await rpc(b.config, "tools/list")).body.result.tools).toEqual([]);
    expect((await rpc({ ...a.config, headers: b.config.headers }, "tools/list")).status).toBe(404);
    a.dispose();
    expect((await rpc(a.config, "tools/list")).status).toBe(404);
    expect((await rpc(b.config, "ping")).status).toBe(200);
  });
});

describe("sunucu adı", () => {
  it("claude'un yok saydığı ad kayıtta reddedilir", async () => {
    await expect(newHost().register("workspace", [])).rejects.toThrow(/ignored by Claude Code/);
    expect(LOCAL_MCP_SERVER).not.toBe("workspace");
  });
});
describe("izin köprüsü aracı", () => {
  it("kapının kararını CLI'ın beklediği JSON metnine çevirir", async () => {
    const seen: unknown[] = [];
    const reg = await newHost().register(LOCAL_MCP_SERVER, [
      approveTool(async (tool, input) => {
        seen.push([tool, input]);
        return tool === "Bash"
          ? { behavior: "allow" }
          : tool === "AskUserQuestion"
            ? { behavior: "allow", updatedInput: { ...input, answers: { q: "Blue" } } }
            : { behavior: "deny", message: "no" };
      }),
    ]);
    const call = async (tool_name: string, input: Record<string, unknown>) =>
      JSON.parse(
        (
          await rpc(reg.config, "tools/call", {
            name: "approve",
            arguments: { tool_name, input, tool_use_id: "t1" },
          })
        ).body.result.content[0].text,
      );
    expect(await call("Bash", { command: "ls" })).toEqual({
      behavior: "allow",
      updatedInput: { command: "ls" },
    });
    expect(await call("AskUserQuestion", { questions: [] })).toEqual({
      behavior: "allow",
      updatedInput: { questions: [], answers: { q: "Blue" } },
    });
    expect(await call("Write", {})).toEqual({ behavior: "deny", message: "no" });
    expect(seen[0]).toEqual(["Bash", { command: "ls" }]);
  });

  it("istemci bağlantıyı keserse bekleyen karar iptal sinyali alır", async () => {
    let aborted = false;
    let started: () => void = () => {};
    const waiting = new Promise<void>((r) => (started = r));
    const reg = await newHost().register(LOCAL_MCP_SERVER, [
      approveTool(
        (_t, _i, signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => {
              aborted = true;
              resolve({ behavior: "deny", message: "cancelled" });
            });
            started();
          }),
      ),
    ]);
    const ctrl = new AbortController();
    const pending = rpc(
      reg.config,
      "tools/call",
      { name: "approve", arguments: { tool_name: "Bash", input: {} } },
      { signal: ctrl.signal },
    ).catch(() => null);
    await waiting;
    ctrl.abort();
    await pending;
    await new Promise((r) => setTimeout(r, 50));
    expect(aborted).toBe(true);
  });

  it("kayıt kapatılınca süren çağrı iptal edilir", async () => {
    let aborted = false;
    let started: () => void = () => {};
    const waiting = new Promise<void>((r) => (started = r));
    const reg = await newHost().register(LOCAL_MCP_SERVER, [
      approveTool(
        (_t, _i, signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => {
              aborted = true;
              resolve({ behavior: "deny", message: "closed" });
            });
            started();
          }),
      ),
    ]);
    const pending = rpc(reg.config, "tools/call", {
      name: "approve",
      arguments: { tool_name: "Bash", input: {} },
    });
    await waiting;
    reg.dispose();
    expect((await pending).body.result.content[0].text).toContain("closed");
    expect(aborted).toBe(true);
  });
});
