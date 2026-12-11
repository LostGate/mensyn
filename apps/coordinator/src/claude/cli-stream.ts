// Araçlı, izin kapılı tek tur: kurulu `claude` süreci SDK `query()` ile aynı mesajları verir, böylece
// çağıranın mesaj döngüsü iki arka uçta ortaktır. İzin soruları stdio denetim isteğiyle gelir
// (`can_use_tool`); MCP izin aracı ~300 sn'de kesildiği için kullanılmaz (bkz. .memory/technical.md).
// Süreç içi araç sunucuları yerel MCP ucuna kaydedilir; "workspace" sunucu adı CLI'da kullanılamadığı
// için sınırda çevrilir: çağıran her yerde SDK adlarını (`mcp__workspace__…`) görür.
import {
  isAssistant,
  isControlRequest,
  isResult,
  type CliContentBlock,
  type CliMessage,
} from "./cli-messages";
import { openClaude, type ClaudeProcess, type CliOptions, type OpenDeps } from "./cli-process";
import { ClaudeCallError } from "./errors";
import {
  LOCAL_MCP_SERVER,
  localMcp,
  type LocalMcpHost,
  type LocalMcpRegistration,
  type LocalTool,
} from "./mcp-local";

/** SDK'daki araç sunucusu adı; CLI'da `LOCAL_MCP_SERVER` olur. */
const SDK_SERVER = "workspace";
const SDK_PREFIX = `mcp__${SDK_SERVER}__`;
const CLI_PREFIX = `mcp__${LOCAL_MCP_SERVER}__`;

export const cliServerName = (name: string): string =>
  name === SDK_SERVER ? LOCAL_MCP_SERVER : name;
/** `mcp__workspace__x` → `mcp__workspace-tools__x`; başka adlar değişmez. */
export const toCliToolName = (name: string): string =>
  name.startsWith(SDK_PREFIX) ? CLI_PREFIX + name.slice(SDK_PREFIX.length) : name;
/** `mcp__workspace-tools__x` → `mcp__workspace__x`; başka adlar değişmez. */
export const fromCliToolName = (name: string): string =>
  name.startsWith(CLI_PREFIX) ? SDK_PREFIX + name.slice(CLI_PREFIX.length) : name;

/** İzin kararı; SDK'nın `PermissionResult` biçimiyle aynı (fazla alanlar olduğu gibi geçer). */
export type StreamGateDecision =
  | { behavior: "allow"; updatedInput?: Record<string, unknown>; [key: string]: unknown }
  | { behavior: "deny"; message: string; [key: string]: unknown };

export type StreamGate = (
  toolName: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<StreamGateDecision>;

export interface CliStreamOptions extends Omit<CliOptions, "mcpServers" | "permissionPromptTool"> {
  prompt: string;
  /** Araç sunucuları (SDK adlarıyla): { sunucu → araçlar }. */
  localServers?: Record<string, LocalTool[]>;
  /** İzin gerektiren her araç çağrısında sorulur. Verilmezse izin gerektiren çağrı reddedilir. */
  gate?: StreamGate;
  abortSignal?: AbortSignal;
  onStderr?: (text: string) => void;
}

export interface StreamDeps extends OpenDeps {
  open?: (options: CliOptions, deps?: OpenDeps) => ClaudeProcess;
  host?: LocalMcpHost;
}

/** Asistan mesajındaki araç adlarını SDK adlarına çevirir (mesajı kopyalar). */
export function withSdkNames(m: CliMessage): CliMessage {
  if (!isAssistant(m)) return m;
  const content = m.message.content;
  if (!content.some((b) => b.type === "tool_use" && String(b.name).startsWith(CLI_PREFIX)))
    return m;
  return {
    ...m,
    message: {
      ...m.message,
      content: content.map((b) =>
        b.type === "tool_use"
          ? ({ ...b, name: fromCliToolName(String(b.name)) } as CliContentBlock)
          : b,
      ),
    },
  };
}

/**
 * Tek istemi çalıştırır ve mesajları verir; sonuç mesajından sonra biter. İptalde ve süreç sonuç
 * vermeden kapanırsa fırlatır.
 */
export async function* cliStream(
  options: CliStreamOptions,
  deps: StreamDeps = {},
): AsyncGenerator<CliMessage, void, void> {
  const { prompt, localServers, gate, abortSignal, onStderr, allowedTools, ...cli } = options;
  const aborted = () => new ClaudeCallError("Claude call aborted", "aborted");
  if (abortSignal?.aborted) throw aborted();

  const host = deps.host ?? localMcp;
  const registrations: LocalMcpRegistration[] = [];
  const pending = new Map<string, AbortController>();
  let proc: ClaudeProcess | null = null;
  const abort = () => proc?.close();
  try {
    const mcpServers: Record<string, unknown> = {};
    for (const [name, tools] of Object.entries(localServers ?? {})) {
      const reg = await host.register(cliServerName(name), tools);
      registrations.push(reg);
      mcpServers[cliServerName(name)] = reg.config;
    }
    if (abortSignal?.aborted) throw aborted();
    proc = (deps.open ?? openClaude)(
      {
        ...cli,
        mcpServers,
        permissionPromptTool: "stdio",
        ...(allowedTools?.length ? { allowedTools: allowedTools.map(toCliToolName) } : {}),
      },
      deps,
    );
    const running = proc;
    running.onStderr = onStderr ?? null;
    abortSignal?.addEventListener("abort", abort, { once: true });

    const decide = async (requestId: string, toolName: string, input: Record<string, unknown>) => {
      const control = new AbortController();
      pending.set(requestId, control);
      let decision: StreamGateDecision;
      try {
        decision = gate
          ? await gate(fromCliToolName(toolName), input, control.signal)
          : { behavior: "deny", message: `The ${toolName} tool cannot be used in this call.` };
      } catch (err) {
        decision = { behavior: "deny", message: err instanceof Error ? err.message : String(err) };
      } finally {
        pending.delete(requestId);
      }
      if (control.signal.aborted) return;
      running.respond(
        requestId,
        decision.behavior === "allow"
          ? { ...decision, updatedInput: decision.updatedInput ?? input }
          : decision,
      );
    };

    running.send(prompt);
    for await (const m of running) {
      if (isControlRequest(m)) {
        const r = m.request;
        if (r.subtype === "can_use_tool") {
          void decide(
            m.request_id,
            String(r.tool_name ?? ""),
            (r.input ?? {}) as Record<string, unknown>,
          );
        }
        continue;
      }
      if (m.type === "control_cancel_request") {
        // Tur durdu ya da araç iptal edildi: bekleyen kart kapanır.
        pending.get(String((m as { request_id?: unknown }).request_id))?.abort();
        continue;
      }
      yield withSdkNames(m);
      if (isResult(m)) {
        // İlk sonuç turun sonucudur; girdi kapanınca süreç çıkar.
        running.endInput();
        break;
      }
    }
    if (abortSignal?.aborted) throw aborted();
  } finally {
    abortSignal?.removeEventListener("abort", abort);
    for (const c of pending.values()) c.abort();
    pending.clear();
    proc?.close();
    for (const r of registrations) r.dispose();
  }
}

// SDK'nın süreç içi sunucu nesnesinden araç listesine: araç dosyaları sunucuyu kurarken listeyi buraya
// yazar, CLI arka ucu aynı araçları yerel MCP ucuna kaydeder. Çağıranların imzası değişmez.
const remembered = new WeakMap<object, LocalTool[]>();

export function rememberLocalTools<T extends object>(server: T, tools: readonly unknown[]): T {
  remembered.set(server, tools as LocalTool[]);
  return server;
}

/** SDK `mcpServers` kaydını CLI için araç listelerine çevirir; listesi bilinmeyen sunucu hatadır. */
export function localServersOf(
  servers: Record<string, unknown> | undefined,
): Record<string, LocalTool[]> {
  const out: Record<string, LocalTool[]> = {};
  for (const [name, server] of Object.entries(servers ?? {})) {
    const tools = server && typeof server === "object" ? remembered.get(server) : undefined;
    if (!tools) {
      throw new ClaudeCallError(`MCP server "${name}" has no tool list for the CLI backend`);
    }
    out[name] = tools;
  }
  return out;
}
