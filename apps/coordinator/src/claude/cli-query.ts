// Uzun ömürlü oturum: kurulu `claude` süreci SDK `query()` yüzünün koordinatör oturumunda kullanılan
// kısmıyla sarılır (mesaj akışı, durdurma, model/kip, düşünme ve ayar denetim istekleri, model ve komut
// listesi). Oturum kodu iki arka uçta aynıdır; yalnız sorgu işlevi değişir.
// Denetim istekleri belgelenmemiş arayüzdür: durdurma cevapsız kalırsa süreç kapatılır, oturum
// `--resume` ile kendiliğinden yeniden açılır (belgeli yedek).
import type {
  HookCallback,
  Options,
  PermissionResult,
  Query,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { isControlRequest, isResult, isStreamEvent, type CliMessage } from "./cli-messages";
import { openClaude, type ClaudeProcess, type CliOptions, type OpenDeps } from "./cli-process";
import {
  cliServerName,
  fromCliToolName,
  localServersOf,
  toCliToolName,
  withSdkNames,
} from "./cli-stream";
import { ClaudeCallError } from "./errors";
import { localMcp, type LocalMcpHost, type LocalMcpRegistration } from "./mcp-local";

export interface CliQueryParams {
  prompt: string | AsyncIterable<SDKUserMessage>;
  options?: Options;
}

export interface CliQueryDeps extends OpenDeps {
  open?: (options: CliOptions, deps?: OpenDeps) => ClaudeProcess;
  host?: LocalMcpHost;
  /** Yalnız testler: kurulu `claude` yerine bu yol. */
  exe?: string;
}

interface InitializeResponse {
  commands?: unknown[];
  models?: unknown[];
}

/** `buildCommand`'ın kendisinin eklediği bayraklar; `extraArgs`'tan ikinci kez geçmez. */
const OWN_FLAGS = new Set(["strict-mcp-config"]);

/** Hazır istem + ek → ek bayrağı; düz ya da özel istem Claude Code isteminin yerine geçer. */
function systemPromptOf(
  sp: Options["systemPrompt"],
): Pick<CliOptions, "systemPrompt" | "appendSystemPrompt"> {
  if (sp === undefined) return {};
  if (typeof sp === "string") return { systemPrompt: sp };
  if (Array.isArray(sp)) return { systemPrompt: sp.join("\n\n") };
  if (sp.type === "custom") {
    return { systemPrompt: typeof sp.prompt === "string" ? sp.prompt : sp.prompt.join("\n\n") };
  }
  return sp.append ? { appendSystemPrompt: sp.append } : {};
}

/** SDK seçeneklerini `claude` bayraklarına çevirir (saf). MCP sunucuları ayrıca kaydedilir. */
export function cliOptionsOf(o: Options, exe?: string): CliOptions {
  const extra: string[] = [];
  const t = o.thinking;
  if (t?.type === "adaptive") extra.push("--thinking=adaptive");
  else if (t?.type === "disabled") extra.push("--thinking=disabled");
  else if (t?.type === "enabled") {
    if (t.budgetTokens === undefined) extra.push("--thinking=adaptive");
    else extra.push("--max-thinking-tokens", String(t.budgetTokens));
  }
  const display = t && t.type !== "disabled" ? (t as { display?: string }).display : undefined;
  if (display) extra.push("--thinking-display", display);
  if (o.resumeSessionAt) extra.push("--resume-session-at", o.resumeSessionAt);
  for (const [key, value] of Object.entries(o.extraArgs ?? {})) {
    if (OWN_FLAGS.has(key)) continue;
    extra.push(`--${key}`);
    if (value !== null) extra.push(value);
  }
  const sp = o.systemPrompt;
  return {
    cwd: o.cwd ?? process.cwd(),
    env: o.env ?? { ...process.env },
    ...(exe ? { exe } : {}),
    model: o.model,
    ...systemPromptOf(sp),
    ...(o.allowedTools?.length ? { allowedTools: o.allowedTools.map(toCliToolName) } : {}),
    ...(o.permissionMode ? { permissionMode: o.permissionMode } : {}),
    ...(o.effort !== undefined ? { effort: String(o.effort) } : {}),
    permissionPromptTool: "stdio",
    resume: o.resume,
    sessionId: o.sessionId,
    persistSession: o.persistSession !== false,
    ...(o.includePartialMessages ? { includePartialMessages: true } : {}),
    ...(extra.length ? { extraArgs: extra } : {}),
  };
}

/** Akış olayındaki araç adını da SDK adına çevirir (asistan mesajını `withSdkNames` çevirir). */
function sdkNames(m: CliMessage): CliMessage {
  if (!isStreamEvent(m)) return withSdkNames(m);
  const block = m.event.content_block;
  if (!block?.name) return m;
  const name = fromCliToolName(block.name);
  if (name === block.name) return m;
  return { ...m, event: { ...m.event, content_block: { ...block, name } } };
}

/** SDK `query()` yerine geçer: aynı seçenekler, aynı mesajlar, kullanılan denetim işlevleri. */
export function cliQuery(params: CliQueryParams, deps: CliQueryDeps = {}): Query {
  const options = params.options ?? {};
  const host = deps.host ?? localMcp;
  const registrations: LocalMcpRegistration[] = [];
  const pending = new Map<string, AbortController>();
  const hookCallbacks = new Map<string, HookCallback>();
  let proc: ClaudeProcess | null = null;
  let closed = false;

  const cleanup = () => {
    closed = true;
    for (const c of pending.values()) c.abort();
    pending.clear();
    proc?.close();
    for (const r of registrations.splice(0)) r.dispose();
  };

  // Kancalar `initialize` isteğinde kimlikleriyle bildirilir; CLI çağrıyı `hook_callback` ile yapar.
  const hooks: Record<string, { matcher?: string; hookCallbackIds: string[]; timeout?: number }[]> =
    {};
  for (const [event, matchers] of Object.entries(options.hooks ?? {})) {
    hooks[event] = (matchers ?? []).map((m) => ({
      ...(m.matcher !== undefined ? { matcher: m.matcher } : {}),
      hookCallbackIds: m.hooks.map((callback) => {
        const id = `hook_${hookCallbacks.size}`;
        hookCallbacks.set(id, callback);
        return id;
      }),
      ...(m.timeout !== undefined ? { timeout: m.timeout } : {}),
    }));
  }

  let initialized: Promise<InitializeResponse> = Promise.reject(
    new ClaudeCallError("Claude Code is not running"),
  );
  initialized.catch(() => {});

  /** Kullanıcı mesajları geldikçe sürece yazılır; akış bitince girdi kapanır ve süreç çıkar. */
  const pump = async (running: ClaudeProcess) => {
    if (typeof params.prompt === "string") {
      running.send(params.prompt);
      return;
    }
    try {
      for await (const m of params.prompt) running.sendRaw(m);
      running.endInput();
    } catch {
      running.close();
    }
  };

  const boot: Promise<ClaudeProcess> = (async () => {
    const mcpServers: Record<string, unknown> = {};
    for (const [name, tools] of Object.entries(
      localServersOf(options.mcpServers as Record<string, unknown> | undefined),
    )) {
      const reg = await host.register(cliServerName(name), tools);
      registrations.push(reg);
      mcpServers[cliServerName(name)] = reg.config;
    }
    if (closed) throw new ClaudeCallError("Claude call aborted", "aborted");
    const running = (deps.open ?? openClaude)(
      { ...cliOptionsOf(options, deps.exe), mcpServers },
      deps,
    );
    proc = running;
    running.onStderr = options.stderr ?? null;
    initialized = running.control({
      subtype: "initialize",
      ...(Object.keys(hooks).length ? { hooks } : {}),
    }) as Promise<InitializeResponse>;
    initialized.catch(() => {});
    void pump(running);
    return running;
  })();
  boot.catch(() => cleanup());

  const decide = async (running: ClaudeProcess, requestId: string, r: Record<string, unknown>) => {
    const control = new AbortController();
    pending.set(requestId, control);
    const toolName = String(r.tool_name ?? "");
    const input = (r.input ?? {}) as Record<string, unknown>;
    const toolUseID = String(r.tool_use_id ?? "");
    let decision: PermissionResult | null;
    try {
      decision = options.canUseTool
        ? await options.canUseTool(fromCliToolName(toolName), input, {
            signal: control.signal,
            toolUseID,
            ...(Array.isArray(r.permission_suggestions)
              ? { suggestions: r.permission_suggestions }
              : {}),
          } as Parameters<NonNullable<Options["canUseTool"]>>[2])
        : { behavior: "deny", message: `The ${toolName} tool cannot be used in this session.` };
    } catch (err) {
      decision = { behavior: "deny", message: err instanceof Error ? err.message : String(err) };
    } finally {
      pending.delete(requestId);
    }
    if (control.signal.aborted) return;
    decision ??= { behavior: "deny", message: `The ${toolName} tool was not approved.` };
    running.respond(
      requestId,
      decision.behavior === "allow"
        ? { ...decision, updatedInput: decision.updatedInput ?? input, toolUseID }
        : { ...decision, toolUseID },
    );
  };

  const runHook = async (running: ClaudeProcess, requestId: string, r: Record<string, unknown>) => {
    const control = new AbortController();
    pending.set(requestId, control);
    let output: unknown = {};
    try {
      const callback = hookCallbacks.get(String(r.callback_id));
      if (callback) {
        output = await callback(
          r.input as Parameters<HookCallback>[0],
          typeof r.tool_use_id === "string" ? r.tool_use_id : undefined,
          { signal: control.signal },
        );
      }
    } catch {
      output = {}; // kanca hatası aracı durdurmaz
    } finally {
      pending.delete(requestId);
    }
    if (!control.signal.aborted) running.respond(requestId, output);
  };

  async function* messages(): AsyncGenerator<CliMessage, void, void> {
    try {
      const running = await boot;
      const single = typeof params.prompt === "string";
      for await (const m of running) {
        if (isControlRequest(m)) {
          const r = m.request;
          if (r.subtype === "can_use_tool") void decide(running, m.request_id, r);
          else if (r.subtype === "hook_callback") void runHook(running, m.request_id, r);
          continue;
        }
        if (m.type === "control_cancel_request") {
          // Tur durdu ya da araç iptal edildi: bekleyen kart kapanır.
          pending.get(String((m as { request_id?: unknown }).request_id))?.abort();
          continue;
        }
        yield sdkNames(m);
        if (single && isResult(m)) running.endInput();
      }
    } finally {
      cleanup();
    }
  }

  const control = async (request: { subtype: string; [key: string]: unknown }) =>
    (await boot).control(request);

  const stream = messages();
  const query = {
    [Symbol.asyncIterator]: () => stream,
    next: () => stream.next(),
    return: () => stream.return(),
    throw: (err: unknown) => stream.throw(err),
    async interrupt() {
      try {
        await control({ subtype: "interrupt" });
      } catch (err) {
        // Yedek: süreç kapanır; oturum aynı kimlikle yeniden açılır.
        cleanup();
        throw err;
      }
    },
    async setModel(model?: string) {
      await control({ subtype: "set_model", model });
    },
    async setPermissionMode(mode: string) {
      await control({ subtype: "set_permission_mode", mode });
    },
    async setMaxThinkingTokens(maxThinkingTokens: number | null, thinkingDisplay?: string) {
      await control({
        subtype: "set_max_thinking_tokens",
        max_thinking_tokens: maxThinkingTokens,
        ...(thinkingDisplay !== undefined ? { thinking_display: thinkingDisplay } : {}),
      });
    },
    async applyFlagSettings(settings: Record<string, unknown>) {
      await control({ subtype: "apply_flag_settings", settings });
    },
    async supportedModels() {
      await boot;
      return (await initialized).models ?? [];
    },
    async supportedCommands() {
      await boot;
      return (await initialized).commands ?? [];
    },
    close: cleanup,
  };
  return query as unknown as Query;
}
