// Sohbet çağrısı: serbest metin yanıtı akıtarak üretir ve SDK oturumunu sürdürür (tek, kalıcı konuşma).
// Kimlik, izin köprüsü ve kota algılama client.ts ile aynıdır.
import {
  query,
  type McpServerConfig,
  type Options,
  type SDKResultMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { claudeBackend } from "./backend";
import { cliStream, localServersOf } from "./cli-stream";
import {
  ClaudeCallError,
  QuotaExceededError,
  cliEnvironment,
  describeToolUse,
  getClaudeAuthMode,
  isQuotaMessage,
  parseResetTime,
  sdkEnvironment,
  type PermissionGate,
} from "./client";

export interface ConversationOptions {
  /** Düz metin ya da Claude Code'un kendi istemi + eklenen kurallar. */
  systemPrompt: string | { type: "preset"; preset: "claude_code"; append?: string };
  /** Yüklenecek ayar kaynakları (ör. "project": CLAUDE.md). Varsayılan: hiçbiri. */
  settingSources?: ("user" | "project" | "local")[];
  prompt: string;
  cwd: string;
  model?: string | undefined;
  /** Sürdürülecek SDK oturumu; yoksa yeni oturum açılır. */
  resume?: string | null;
  mcpServers?: Record<string, McpServerConfig>;
  builtinTools?: string[];
  permissionGate: PermissionGate;
  maxTurns?: number;
  abortController?: AbortController;
  /** Biriken yanıt metni her değiştiğinde. */
  onText?: (text: string) => void;
  /** Yerleşik araç kullanımı (kısa Türkçe açıklama). */
  onTool?: (description: string) => void;
}

export interface ConversationResult {
  text: string;
  sessionId: string | null;
  model: string | null;
  /** Son API çağrısındaki bağlam büyüklüğü (girdi + önbellek), oturum döndürme kararı için. */
  contextTokens: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  numTurns: number;
}

export async function runConversation(options: ConversationOptions): Promise<ConversationResult> {
  const sdkOptions: Options = {
    cwd: options.cwd,
    systemPrompt: options.systemPrompt,
    tools: options.builtinTools ?? [],
    allowedTools: [],
    permissionMode: "default",
    canUseTool: (toolName, input, { signal }) => options.permissionGate(toolName, input, signal),
    includePartialMessages: true,
    maxTurns: options.maxTurns ?? 12,
    persistSession: true,
    settingSources: options.settingSources ?? [],
    // Yalnızca burada verilen MCP sunucuları: claude.ai bağlayıcıları (Drive, Higgsfield…) ajanlara
    // açılmaz; hem yetki sızmaz hem her çağrıya on binlerce token'lık araç listesi eklenmez.
    strictMcpConfig: true,
    settings: { disableClaudeAiConnectors: true },
    env: sdkEnvironment(getClaudeAuthMode()),
    ...(options.resume ? { resume: options.resume } : {}),
    ...(options.model ? { model: options.model } : {}),
    ...(options.mcpServers ? { mcpServers: options.mcpServers } : {}),
    ...(options.abortController ? { abortController: options.abortController } : {}),
  };

  const started = Date.now();
  let text = "";
  let sessionId: string | null = null;
  let model: string | null = null;
  let contextTokens = 0;
  let result: SDKResultMessage | undefined;
  let quotaRejected: { resetsAt: Date | null; type?: string } | null = null;

  const append = (chunk: string) => {
    text += chunk;
    options.onText?.(text);
  };

  // Kurulu `claude` aynı mesajları verir; döngü iki arka uçta ortaktır.
  const q =
    claudeBackend("chat") === "cli"
      ? (cliStream({
          prompt: options.prompt,
          cwd: options.cwd,
          env: cliEnvironment(getClaudeAuthMode()),
          ...(typeof options.systemPrompt === "string"
            ? { systemPrompt: options.systemPrompt }
            : options.systemPrompt.append
              ? { appendSystemPrompt: options.systemPrompt.append }
              : {}),
          tools: options.builtinTools ?? [],
          permissionMode: "default",
          gate: options.permissionGate,
          includePartialMessages: true,
          maxTurns: options.maxTurns ?? 12,
          persistSession: true,
          settingSources: options.settingSources ?? [],
          settings: { disableClaudeAiConnectors: true },
          localServers: localServersOf(options.mcpServers),
          ...(options.resume ? { resume: options.resume } : {}),
          ...(options.model ? { model: options.model } : {}),
          ...(options.abortController ? { abortSignal: options.abortController.signal } : {}),
        }) as unknown as ReturnType<typeof query>)
      : query({ prompt: options.prompt, options: sdkOptions });
  try {
    for await (const message of q) {
      switch (message.type) {
        case "system":
          if (message.subtype === "init") {
            sessionId = message.session_id;
            model = message.model;
          }
          break;
        case "stream_event": {
          if (message.parent_tool_use_id) break;
          const event = message.event;
          if (event.type === "content_block_start" && event.content_block.type === "text") {
            // Araç çağrısından sonra gelen yeni metin bloğu: paragrafla ayır.
            if (text.trim() && !text.endsWith("\n\n")) append("\n\n");
          } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            append(event.delta.text);
          }
          break;
        }
        case "assistant": {
          if (message.parent_tool_use_id) break;
          const usage = message.message.usage;
          contextTokens =
            (usage.input_tokens ?? 0) +
            (usage.cache_read_input_tokens ?? 0) +
            (usage.cache_creation_input_tokens ?? 0);
          for (const block of message.message.content) {
            if (block.type === "tool_use") {
              const description = describeToolUse(
                block.name,
                (block.input ?? {}) as Record<string, unknown>,
                options.cwd,
              );
              if (description && !block.name.startsWith("mcp__")) options.onTool?.(description);
            }
          }
          break;
        }
        case "rate_limit_event": {
          const info = message.rate_limit_info;
          if (info.status === "rejected") {
            quotaRejected = {
              resetsAt: info.resetsAt ? new Date(info.resetsAt * 1000) : null,
              ...(info.rateLimitType ? { type: info.rateLimitType } : {}),
            };
          }
          break;
        }
        case "result":
          result = message;
          break;
        default:
          break;
      }
    }
  } catch (error) {
    if (isQuotaMessage(error)) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new QuotaExceededError(
        `Claude usage limit: ${detail.slice(0, 300)}`,
        parseResetTime(detail),
      );
    }
    throw error;
  }

  const rejected = quotaRejected as { resetsAt: Date | null; type?: string } | null;
  if (rejected) {
    throw new QuotaExceededError("Claude usage limit reached", rejected.resetsAt, rejected.type);
  }
  if (!result) throw new ClaudeCallError("The chat call returned no result message");
  if (result.subtype !== "success" || result.is_error) {
    const detail = "result" in result && typeof result.result === "string" ? result.result : "";
    if (isQuotaMessage(detail)) {
      throw new QuotaExceededError(`Claude usage limit: ${detail}`, parseResetTime(detail));
    }
    throw new ClaudeCallError(
      `Chat call failed (${result.subtype}): ${detail}`.trim(),
      result.subtype,
    );
  }
  if (!text.trim() && typeof result.result === "string") text = result.result;

  return {
    text: text.trim(),
    sessionId: result.session_id ?? sessionId,
    model,
    contextTokens,
    inputTokens:
      (result.usage.input_tokens ?? 0) +
      (result.usage.cache_read_input_tokens ?? 0) +
      (result.usage.cache_creation_input_tokens ?? 0),
    outputTokens: result.usage.output_tokens ?? 0,
    costUsd: result.total_cost_usd ?? 0,
    durationMs: Date.now() - started,
    numTurns: result.num_turns,
  };
}
