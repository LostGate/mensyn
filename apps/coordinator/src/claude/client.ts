// Claude Agent SDK sarmalayıcısı: yapılandırılmış çıktı, araç/izin köprüsü, kullanım ve kota bilgisi.
// PLAN 9.5 / 9.6 / 9.7. Kimlik: Claude Code'un oturum açılmış abonelik bilgileri; API anahtarı kullanılmaz.
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import {
  query,
  type McpServerConfig,
  type Options,
  type PermissionResult,
  type SDKResultMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { claudeBackend } from "./backend";
import { cliStream, localServersOf } from "./cli-stream";
import {
  ClaudeCallError,
  QUOTA_PATTERN,
  QuotaExceededError,
  isQuotaMessage,
  parseResetTime,
} from "./errors";

export { ClaudeCallError, QuotaExceededError, isQuotaMessage, parseResetTime };

export interface CallEvent {
  kind: "arac" | "log" | "hata";
  message: string;
  data?: Record<string, unknown>;
}

export type PermissionGate = (
  toolName: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<PermissionResult>;

export interface StructuredCallOptions<T> {
  systemPrompt: string;
  prompt: string;
  schema: z.ZodType<T>;
  cwd: string;
  model?: string | undefined;
  mcpServers?: Record<string, McpServerConfig>;
  /** Otomatik izinli MCP araç adları (mcp__<sunucu>__<arac>). */
  allowedTools?: string[];
  /** Kullanıma açık yerleşik araçlar (Read, Edit, Bash…). Boş = yerleşik araç yok. */
  builtinTools?: string[];
  /** Her araç çağrısı için karar (sınır denetimi). Verilmezse yalnızca allowedTools'a izin verilir. */
  permissionGate?: PermissionGate;
  maxTurns?: number;
  /** Akıl yürütme derinliği (uzun ve zor işlerde "high"). */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Ajan süreçlerine eklenecek ortam değişkenleri (ör. belge araçları için PATH, NODE_PATH). */
  extraEnv?: Record<string, string>;
  abortController?: AbortController;
  onEvent?: (event: CallEvent) => void;
  /** Oturum diske yazılsın (sonradan `resume` ile sürdürmek için). Varsayılan: hayır. */
  persistSession?: boolean;
  /** Önceki oturumu sürdür (oturum kimliği); aynı `cwd` gerekir. */
  resume?: string;
  /** Oturum kimliği belli olunca çağrılır (sürdürme için saklanır). */
  onSession?: (sessionId: string) => void;
}

export interface CallUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
}

export interface CallResult<T> {
  output: T;
  usage: CallUsage;
  sessionId: string | null;
  model: string | null;
  durationMs: number;
  numTurns: number;
}

/** SDK'ya kendini tanıtma etiketi: `mensyn/<kök package.json sürümü>`; okunamazsa yalnız `mensyn`. */
export function clientAppLabel(
  packageFile: URL | string = new URL("../../../../package.json", import.meta.url),
): string {
  try {
    const { version } = JSON.parse(readFileSync(packageFile, "utf8")) as { version?: unknown };
    return typeof version === "string" && version ? `mensyn/${version}` : "mensyn";
  } catch {
    return "mensyn";
  }
}

/** SDK alt sürecine geçecek ortam: iç içe Claude Code korumasını ve API anahtarını temizler. */
export function sdkEnvironment(
  claudeAuth: "subscription" | "apikey",
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key === "CLAUDECODE" || key.startsWith("CLAUDE_CODE_") || key === "ANTHROPIC_BASE_URL") {
      delete env[key];
    }
  }
  if (claudeAuth === "subscription") {
    delete env.ANTHROPIC_API_KEY;
  }
  env.CLAUDE_AGENT_SDK_CLIENT_APP = clientAppLabel();
  return env;
}

/** Kurulu `claude` sürecine geçecek ortam: aynı temizlik; SDK istemci etiketi verilmez. */
export function cliEnvironment(
  claudeAuth: "subscription" | "apikey",
): Record<string, string | undefined> {
  const env = sdkEnvironment(claudeAuth);
  delete env.CLAUDE_AGENT_SDK_CLIENT_APP;
  return env;
}

let claudeAuthMode: "subscription" | "apikey" = "subscription";
export function getClaudeAuthMode(): "subscription" | "apikey" {
  return claudeAuthMode;
}
export function configureClaudeAuth(mode: "subscription" | "apikey"): void {
  claudeAuthMode = mode;
}

function shortPath(cwd: string, p: unknown): string {
  if (typeof p !== "string") return "?";
  const rel = relative(cwd, p);
  return rel && !rel.startsWith("..") ? rel : p;
}

/** Araç çağrısını canlı akış için kısa eyleme çevirir (PLAN 8, görev ayrıntısı). */
export function describeToolUse(
  name: string,
  input: Record<string, unknown>,
  cwd: string,
): string | null {
  switch (name) {
    case "Read":
      return `Read file: ${shortPath(cwd, input.file_path)}`;
    case "Write":
      return `Wrote file: ${shortPath(cwd, input.file_path)}`;
    case "Edit":
    case "MultiEdit":
      return `Edited file: ${shortPath(cwd, input.file_path)}`;
    case "NotebookEdit":
      return `Edited notebook: ${shortPath(cwd, input.notebook_path)}`;
    case "Bash":
      return `Command: ${String(input.command ?? "").slice(0, 160)}`;
    case "Grep":
      return `Search: ${String(input.pattern ?? "")}`;
    case "Glob":
      return `File search: ${String(input.pattern ?? "")}`;
    case "WebSearch":
      return `Web search: ${String(input.query ?? "")}`;
    case "WebFetch":
      return `Fetched page: ${String(input.url ?? "")}`;
    case "StructuredOutput":
      return "Preparing the result";
    case "TodoWrite":
      return null;
    default:
      return name.startsWith("mcp__workspace__") ? null : `Tool: ${name}`;
  }
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) =>
        c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text) : "",
      )
      .join(" ");
  }
  return "";
}

export async function runStructured<T>(options: StructuredCallOptions<T>): Promise<CallResult<T>> {
  const jsonSchema = z.toJSONSchema(options.schema, { target: "draft-7" }) as Record<
    string,
    unknown
  >;
  delete jsonSchema.$schema;

  const allowed = options.allowedTools ?? [];
  const gate: PermissionGate =
    options.permissionGate ??
    (async (toolName) =>
      allowed.includes(toolName)
        ? { behavior: "allow" }
        : { behavior: "deny", message: `The ${toolName} tool cannot be used in this call.` });

  const sdkOptions: Options = {
    cwd: options.cwd,
    systemPrompt: options.systemPrompt,
    tools: options.builtinTools ?? [],
    allowedTools: allowed,
    permissionMode: "default",
    canUseTool: (toolName, input, { signal }) => gate(toolName, input, signal),
    outputFormat: { type: "json_schema", schema: jsonSchema },
    maxTurns: options.maxTurns ?? 8,
    persistSession: options.persistSession ?? false,
    ...(options.resume ? { resume: options.resume } : {}),
    settingSources: [],
    // Yalnızca burada verilen MCP sunucuları: claude.ai bağlayıcıları (Drive, Higgsfield…) ajanlara
    // açılmaz; hem yetki sızmaz hem her çağrıya on binlerce token'lık araç listesi eklenmez.
    strictMcpConfig: true,
    settings: { disableClaudeAiConnectors: true },
    env: { ...sdkEnvironment(claudeAuthMode), ...options.extraEnv },
    ...(options.effort ? { effort: options.effort } : {}),
    ...(options.model ? { model: options.model } : {}),
    ...(options.mcpServers ? { mcpServers: options.mcpServers } : {}),
    ...(options.abortController ? { abortController: options.abortController } : {}),
    stderr: (data: string) => {
      const line = data.trim();
      if (line) options.onEvent?.({ kind: "log", message: line.slice(0, 500) });
    },
  };

  const started = Date.now();
  let sessionId: string | null = null;
  let model: string | null = null;
  let result: SDKResultMessage | undefined;
  let quotaRejected: { resetsAt: Date | null; type?: string } | null = null;

  // Kurulu `claude` aynı mesajları verir; döngü iki arka uçta ortaktır.
  const q =
    claudeBackend("structured") === "cli"
      ? (cliStream({
          prompt: options.prompt,
          cwd: options.cwd,
          env: { ...cliEnvironment(claudeAuthMode), ...options.extraEnv },
          systemPrompt: options.systemPrompt,
          tools: options.builtinTools ?? [],
          allowedTools: allowed,
          permissionMode: "default",
          gate,
          jsonSchema,
          maxTurns: options.maxTurns ?? 8,
          persistSession: options.persistSession ?? false,
          settingSources: [],
          settings: { disableClaudeAiConnectors: true },
          localServers: localServersOf(options.mcpServers),
          ...(options.resume ? { resume: options.resume } : {}),
          ...(options.effort ? { effort: options.effort } : {}),
          ...(options.model ? { model: options.model } : {}),
          ...(options.abortController ? { abortSignal: options.abortController.signal } : {}),
          onStderr: sdkOptions.stderr!,
        }) as unknown as ReturnType<typeof query>)
      : query({ prompt: options.prompt, options: sdkOptions });
  try {
    for await (const message of q) {
      switch (message.type) {
        case "system":
          if (message.subtype === "init") {
            sessionId = message.session_id;
            model = message.model;
            options.onSession?.(message.session_id);
          } else if (message.subtype === "api_retry") {
            options.onEvent?.({
              kind: "log",
              message: `API yeniden deneme ${message.attempt}/${message.max_retries} (${message.error_status ?? "?"})`,
            });
          }
          break;
        case "assistant":
          for (const block of message.message.content) {
            if (block.type === "tool_use") {
              const input = (block.input ?? {}) as Record<string, unknown>;
              const text = describeToolUse(block.name, input, options.cwd);
              if (text) {
                options.onEvent?.({
                  kind: "arac",
                  message: text,
                  data: { tool: block.name, input: JSON.stringify(input).slice(0, 2000) },
                });
              }
            }
          }
          break;
        case "user": {
          const content = message.message.content;
          if (Array.isArray(content)) {
            for (const block of content) {
              if (block.type === "tool_result" && block.is_error) {
                options.onEvent?.({
                  kind: "hata",
                  message: `Tool error: ${toolResultText(block.content).slice(0, 300)}`,
                });
              }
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
          } else if (info.status === "allowed_warning") {
            options.onEvent?.({
              kind: "log",
              message: `Quota warning: ${Math.round((info.utilization ?? 0) * 100)}% (${info.rateLimitType ?? "?"})`,
            });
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
      const text = error instanceof Error ? error.message : String(error);
      throw new QuotaExceededError(
        `Claude usage limit: ${text.slice(0, 300)}`,
        parseResetTime(text),
      );
    }
    throw error;
  }

  if (!result) {
    throw new ClaudeCallError("The Claude call returned no result message");
  }
  const rejected = quotaRejected as { resetsAt: Date | null; type?: string } | null;
  if (rejected) {
    throw new QuotaExceededError("Claude usage limit reached", rejected.resetsAt, rejected.type);
  }
  if (result.subtype !== "success" || result.is_error) {
    const text = "result" in result && typeof result.result === "string" ? result.result : "";
    const errors =
      "errors" in result && Array.isArray(result.errors) ? result.errors.join("; ") : "";
    const detail = [text, errors].filter(Boolean).join(" | ");
    const terminal = "terminal_reason" in result ? result.terminal_reason : undefined;
    if (terminal === "blocking_limit" || QUOTA_PATTERN.test(detail)) {
      throw new QuotaExceededError(`Claude usage limit: ${detail}`.trim(), null);
    }
    throw new ClaudeCallError(
      `Claude call failed (${result.subtype}): ${detail}`.trim(),
      result.subtype,
      terminal,
    );
  }

  const parsed = options.schema.safeParse(result.structured_output);
  if (!parsed.success) {
    throw new ClaudeCallError(
      `Structured output does not match the schema: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      "schema_mismatch",
    );
  }

  const usage = result.usage;
  return {
    output: parsed.data,
    usage: {
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheCreationTokens: usage.cache_creation_input_tokens ?? 0,
      costUsd: result.total_cost_usd ?? 0,
    },
    sessionId: result.session_id ?? sessionId,
    model,
    durationMs: Date.now() - started,
    numTurns: result.num_turns,
  };
}
