import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { describe, expect, it } from "vitest";
import { backendFromEnv, claudeBackend, configureClaudeBackend } from "./backend";
import {
  addRateLimitObserver,
  buildCommand,
  openClaude,
  runOnce,
  type CliOptions,
} from "./cli-process";
import { ClaudeCallError, QuotaExceededError } from "./errors";

const BASE: CliOptions = { cwd: "C:\\x", env: { PATH: "p" }, exe: "claude.exe" };

/** Sahte `claude` süreci: stdin'e yazılanı toplar, stdout/stderr'e test yazar. */
function fakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    kill: () => boolean;
    pid: number;
  };
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.pid = 4242;
  const written: string[] = [];
  let buffer = "";
  child.stdin.on("data", (d: Buffer) => {
    buffer += d.toString();
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      written.push(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
    }
  });
  let closed = false;
  const exit = (code: number | null) => {
    if (closed) return;
    closed = true;
    child.stdout.end();
    child.stderr.end();
    setImmediate(() => child.emit("close", code));
  };
  let killed = false;
  child.kill = () => {
    killed = true;
    exit(null);
    return true;
  };
  const calls: { exe: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  return {
    child,
    written,
    calls,
    exit,
    get killed() {
      return killed;
    },
    out: (m: unknown) => child.stdout.write(JSON.stringify(m) + "\n"),
    spawn: (exe: string, args: string[], o: { env: NodeJS.ProcessEnv }) => {
      calls.push({ exe, args, env: o.env });
      return child as unknown as ChildProcessWithoutNullStreams;
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 5));
const RESULT = {
  type: "result",
  subtype: "success",
  is_error: false,
  result: "hello there",
  session_id: "s-1",
  num_turns: 1,
  usage: { input_tokens: 3, output_tokens: 2 },
};

describe("buildCommand", () => {
  it("her çağrıda başsız stream-json ve yalnız verilen MCP sunucuları", () => {
    const { args } = buildCommand(BASE);
    expect(args.slice(0, 6)).toEqual([
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
    ]);
    expect(args).toContain("--strict-mcp-config");
    expect(args).toContain("--no-session-persistence");
    expect(args).not.toContain("--mcp-config");
  });

  it("araçsız, ayarsız, düşünmesiz tek atışlık çağrının bayrakları", () => {
    const { args, env } = buildCommand({
      ...BASE,
      model: "claude-haiku-4-5-20251001",
      systemPrompt: "Short.",
      tools: [],
      settingSources: [],
      thinkingOff: true,
      name: "title",
    });
    const value = (flag: string) => args[args.indexOf(flag) + 1];
    expect(value("--model")).toBe("claude-haiku-4-5-20251001");
    expect(value("--system-prompt")).toBe("Short.");
    expect(value("--tools")).toBe("");
    expect(value("--setting-sources")).toBe("");
    expect(value("--name")).toBe("title");
    expect(env.MAX_THINKING_TOKENS).toBe("0");
    expect(env.PATH).toBe("p");
  });

  it("oturum: resume önceliklidir, kalıcı oturumda --no-session-persistence yok", () => {
    const a = buildCommand({ ...BASE, resume: "r-1", sessionId: "n-1", persistSession: true }).args;
    expect(a[a.indexOf("--resume") + 1]).toBe("r-1");
    expect(a).not.toContain("--session-id");
    expect(a).not.toContain("--no-session-persistence");
    const b = buildCommand({ ...BASE, sessionId: "n-1", persistSession: true }).args;
    expect(b[b.indexOf("--session-id") + 1]).toBe("n-1");
  });

  it("uzun istem, ayar ve MCP yapılandırması dosyadan verilir", () => {
    const long = "x".repeat(7000);
    const { args, files } = buildCommand({
      ...BASE,
      systemPrompt: long,
      appendSystemPrompt: "kısa ek",
      settings: { disableClaudeAiConnectors: true },
      mcpServers: { workspace: { type: "http", url: "http://127.0.0.1:1/mcp" } },
      permissionPromptTool: "mcp__workspace__approve",
    });
    expect(args).not.toContain("--system-prompt");
    expect(args[args.indexOf("--system-prompt-file") + 1]).toBe("{{system-prompt.txt}}");
    expect(files["system-prompt.txt"]).toBe(long);
    expect(args[args.indexOf("--append-system-prompt") + 1]).toBe("kısa ek");
    expect(JSON.parse(files["settings.json"]!)).toEqual({ disableClaudeAiConnectors: true });
    expect(JSON.parse(files["mcp.json"]!).mcpServers.workspace.type).toBe("http");
    expect(args[args.indexOf("--permission-prompt-tool") + 1]).toBe("mcp__workspace__approve");
  });

  it("yapılandırılmış çıktı, tur sınırı, efor, izin kipi ve izinli araçlar", () => {
    const { args } = buildCommand({
      ...BASE,
      jsonSchema: { type: "object" },
      maxTurns: 3,
      effort: "high",
      permissionMode: "default",
      allowedTools: ["mcp__workspace__a", "Read"],
      tools: ["Read", "Bash"],
      includePartialMessages: true,
    });
    const value = (flag: string) => args[args.indexOf(flag) + 1];
    expect(value("--json-schema")).toBe('{"type":"object"}');
    expect(value("--max-turns")).toBe("3");
    expect(value("--effort")).toBe("high");
    expect(value("--permission-mode")).toBe("default");
    expect(value("--allowedTools")).toBe("mcp__workspace__a,Read");
    expect(value("--tools")).toBe("Read,Bash");
    expect(args).toContain("--include-partial-messages");
  });
});

describe("openClaude", () => {
  it("geçici dosya yollarını yerine koyar ve süreç kapanınca temizler", async () => {
    const f = fakeChild();
    let cleaned = false;
    const p = openClaude(
      { ...BASE, settings: { a: 1 } },
      {
        spawn: f.spawn,
        writeFiles: () => ({ dir: "T", cleanup: () => (cleaned = true) }),
      },
    );
    const args = f.calls[0]!.args;
    expect(args[args.indexOf("--settings") + 1]).toMatch(/^T[\\/]settings\.json$/);
    f.exit(0);
    await p.exited;
    expect(cleaned).toBe(true);
  });

  it("parça parça gelen satırları birleştirir, JSON olmayan satırı atlar", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    const line = JSON.stringify({ type: "system", subtype: "init", session_id: "s", model: "m" });
    f.child.stdout.write(line.slice(0, 20));
    f.child.stdout.write(line.slice(20) + "\nnot json\n");
    f.out(RESULT);
    f.exit(0);
    const types: string[] = [];
    for await (const m of p) types.push(m.type);
    expect(types).toEqual(["system", "result"]);
  });

  it("kullanıcı mesajını stream-json satırı olarak yazar", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    p.send("merhaba");
    await tick();
    expect(JSON.parse(f.written[0]!)).toEqual({
      type: "user",
      message: { role: "user", content: "merhaba" },
      parent_tool_use_id: null,
    });
    p.close();
    await p.exited;
  });

  it("denetim isteğini cevabıyla eşler; cevap akışa karışmaz", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    const pending = p.control({ subtype: "interrupt" });
    await tick();
    const sent = JSON.parse(f.written[0]!);
    expect(sent.type).toBe("control_request");
    expect(sent.request).toEqual({ subtype: "interrupt" });
    f.out({
      type: "control_response",
      response: { subtype: "success", request_id: sent.request_id, response: { still_queued: [] } },
    });
    await expect(pending).resolves.toEqual({ still_queued: [] });
    f.out(RESULT);
    f.exit(0);
    const types: string[] = [];
    for await (const m of p) types.push(m.type);
    expect(types).toEqual(["result"]);
  });

  it("denetim isteği hata dönerse ya da süreç kapanırsa reddedilir", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    const failing = p.control({ subtype: "set_model", model: "x" });
    await tick();
    const id = JSON.parse(f.written[0]!).request_id;
    f.out({
      type: "control_response",
      response: { subtype: "error", request_id: id, error: "no" },
    });
    await expect(failing).rejects.toThrow(/no/);
    const orphan = p.control({ subtype: "interrupt" });
    f.exit(0);
    await expect(orphan).rejects.toBeInstanceOf(ClaudeCallError);
    await expect(p.control({ subtype: "interrupt" })).rejects.toThrow(/not running/);
  });

  it("CLI'dan gelen denetim isteği akışta görünür ve cevaplanabilir", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    f.out({ type: "control_request", request_id: "c-1", request: { subtype: "can_use_tool" } });
    const it = p[Symbol.asyncIterator]();
    const first = await it.next();
    expect((first.value as { request_id: string }).request_id).toBe("c-1");
    p.respond("c-1", { behavior: "allow", updatedInput: {} });
    await tick();
    expect(JSON.parse(f.written[0]!).response).toEqual({
      subtype: "success",
      request_id: "c-1",
      response: { behavior: "allow", updatedInput: {} },
    });
    p.close();
    await p.exited;
  });

  it("sonuç vermeden hata koduyla çıkarsa stderr ile hata fırlatır", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    f.child.stderr.write("Invalid API key · Please run /login");
    await tick();
    f.exit(1);
    await expect(
      (async () => {
        for await (const _ of p) void _;
      })(),
    ).rejects.toThrow(/Please run \/login/);
  });

  it("stderr'deki limit iletisi kota hatasına çevrilir", async () => {
    const f = fakeChild();
    const p = openClaude(BASE, { spawn: f.spawn });
    f.child.stderr.write("You've hit your session limit · resets 5am");
    await tick();
    f.exit(1);
    await expect(
      (async () => {
        for await (const _ of p) void _;
      })(),
    ).rejects.toBeInstanceOf(QuotaExceededError);
  });
});

describe("runOnce", () => {
  it("istemi gönderir, sonucu döner, girdiyi kapatır", async () => {
    const f = fakeChild();
    f.child.stdin.on("end", () => f.exit(0));
    const run = runOnce({ ...BASE, prompt: "selam" }, { spawn: f.spawn });
    await tick();
    expect(JSON.parse(f.written[0]!).message.content).toBe("selam");
    f.out({ type: "system", subtype: "init", session_id: "s-0", model: "haiku" });
    f.out({
      type: "assistant",
      parent_tool_use_id: null,
      message: { content: [{ type: "text", text: "hello there" }] },
    });
    f.out(RESULT);
    const r = await run;
    expect(r.text).toBe("hello there");
    expect(r.sessionId).toBe("s-1");
    expect(r.model).toBe("haiku");
    expect(r.result.usage.output_tokens).toBe(2);
  });

  it("limit reddi kota hatası olur (sıfırlanma zamanıyla)", async () => {
    const f = fakeChild();
    f.child.stdin.on("end", () => f.exit(0));
    const run = runOnce({ ...BASE, prompt: "x" }, { spawn: f.spawn });
    await tick();
    f.out({
      type: "rate_limit_event",
      rate_limit_info: { status: "rejected", resetsAt: 1_800_000_000, rateLimitType: "five_hour" },
    });
    f.out({ ...RESULT, subtype: "error_during_execution", is_error: true, result: "" });
    const err = await run.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QuotaExceededError);
    expect((err as QuotaExceededError).resetsAt?.getTime()).toBe(1_800_000_000_000);
    expect((err as QuotaExceededError).rateLimitType).toBe("five_hour");
  });

  it("rate_limit_event ek izleyicilere de ulaşır; kaldırılan izleyici çağrılmaz", async () => {
    const seen: string[] = [];
    const remove = addRateLimitObserver((info) => seen.push(info.status));
    const f = fakeChild();
    f.child.stdin.on("end", () => f.exit(0));
    const run = runOnce({ ...BASE, prompt: "x" }, { spawn: f.spawn });
    await tick();
    f.out({
      type: "rate_limit_event",
      rate_limit_info: { status: "allowed", rateLimitType: "five_hour" },
    });
    remove();
    f.out({
      type: "rate_limit_event",
      rate_limit_info: { status: "allowed_warning", rateLimitType: "five_hour" },
    });
    f.out(RESULT);
    await run;
    expect(seen).toEqual(["allowed"]);
  });

  it("başarısız sonuç çağrı hatası olur; limit metni kota hatasıdır", async () => {
    const a = fakeChild();
    a.child.stdin.on("end", () => a.exit(0));
    const first = runOnce({ ...BASE, prompt: "x" }, { spawn: a.spawn });
    await tick();
    a.out({ ...RESULT, subtype: "error_max_turns", is_error: true, result: "" });
    await expect(first).rejects.toMatchObject({
      name: "ClaudeCallError",
      subtype: "error_max_turns",
    });

    const b = fakeChild();
    b.child.stdin.on("end", () => b.exit(0));
    const second = runOnce({ ...BASE, prompt: "x" }, { spawn: b.spawn });
    await tick();
    b.out({ ...RESULT, is_error: true, result: "You've hit your usage limit · resets 3am" });
    await expect(second).rejects.toBeInstanceOf(QuotaExceededError);
  });

  it("iptal süreci kapatır ve iptal hatası verir", async () => {
    const f = fakeChild();
    const ctrl = new AbortController();
    const run = runOnce({ ...BASE, prompt: "x", abortSignal: ctrl.signal }, { spawn: f.spawn });
    await tick();
    ctrl.abort();
    await expect(run).rejects.toMatchObject({ subtype: "aborted" });
    expect(f.killed).toBe(true);
  });
});

describe("arka uç bayrağı", () => {
  it("boş ya da tanınmayan değer varsayılanı bırakır; sdk/cli hepsini zorlar", () => {
    expect(backendFromEnv(undefined)).toBeNull();
    expect(backendFromEnv("")).toBeNull();
    expect(backendFromEnv("baska")).toBeNull();
    expect(backendFromEnv(" CLI ")).toBe("cli");
    configureClaudeBackend("cli");
    expect(claudeBackend("oneshot")).toBe("cli");
    expect(claudeBackend("coordinator")).toBe("cli");
    configureClaudeBackend("sdk");
    expect(claudeBackend("voice")).toBe("sdk");
    configureClaudeBackend(null);
  });
});
