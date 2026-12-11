// `claude -p --output-format stream-json` çıktısındaki mesajların Workspace'in kullandığı alanları.
// Bilinmeyen alanlar korunur; bilinmeyen mesaj türleri `CliOtherMessage` olarak geçer.

export interface CliUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

export type CliContentBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: unknown; is_error?: boolean }
  | { type: string; [key: string]: unknown };

export interface CliInitMessage {
  type: "system";
  subtype: "init";
  session_id: string;
  model: string;
  tools?: string[];
  slash_commands?: string[];
  capabilities?: string[];
  [key: string]: unknown;
}

export interface CliSystemMessage {
  type: "system";
  subtype: string;
  session_id?: string;
  [key: string]: unknown;
}

export interface CliAssistantMessage {
  type: "assistant";
  parent_tool_use_id: string | null;
  session_id?: string;
  message: { model?: string; content: CliContentBlock[]; usage?: CliUsage };
  [key: string]: unknown;
}

export interface CliUserMessage {
  type: "user";
  parent_tool_use_id: string | null;
  session_id?: string;
  message: { role: "user"; content: string | CliContentBlock[] };
  [key: string]: unknown;
}

export interface CliStreamEvent {
  type: "stream_event";
  parent_tool_use_id: string | null;
  event: {
    type: string;
    index?: number;
    content_block?: { type?: string; text?: string; thinking?: string; name?: string };
    delta?: { type?: string; text?: string; thinking?: string };
  };
  [key: string]: unknown;
}

export interface CliRateLimitEvent {
  type: "rate_limit_event";
  rate_limit_info: {
    status: "allowed" | "allowed_warning" | "rejected";
    /** Unix saniye. */
    resetsAt?: number;
    rateLimitType?: string;
    utilization?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface CliResultMessage {
  type: "result";
  subtype: string;
  is_error: boolean;
  result?: string;
  errors?: string[];
  structured_output?: unknown;
  session_id?: string;
  num_turns: number;
  total_cost_usd?: number;
  duration_api_ms?: number;
  terminal_reason?: string;
  usage: CliUsage;
  permission_denials?: unknown[];
  [key: string]: unknown;
}

/** CLI'dan gelen denetim isteği (ör. `--permission-prompt-tool stdio` ile `can_use_tool`). */
export interface CliControlRequest {
  type: "control_request";
  request_id: string;
  request: { subtype: string; [key: string]: unknown };
}

export interface CliControlResponse {
  type: "control_response";
  response: {
    subtype: "success" | "error";
    request_id: string;
    response?: unknown;
    error?: string;
  };
}

export interface CliOtherMessage {
  type: string;
  [key: string]: unknown;
}

export type CliMessage =
  | CliInitMessage
  | CliSystemMessage
  | CliAssistantMessage
  | CliUserMessage
  | CliStreamEvent
  | CliRateLimitEvent
  | CliResultMessage
  | CliControlRequest
  | CliOtherMessage;

export const isInit = (m: CliMessage): m is CliInitMessage =>
  m.type === "system" && (m as CliSystemMessage).subtype === "init";
export const isAssistant = (m: CliMessage): m is CliAssistantMessage => m.type === "assistant";
export const isUser = (m: CliMessage): m is CliUserMessage => m.type === "user";
export const isStreamEvent = (m: CliMessage): m is CliStreamEvent => m.type === "stream_event";
export const isRateLimit = (m: CliMessage): m is CliRateLimitEvent => m.type === "rate_limit_event";
export const isResult = (m: CliMessage): m is CliResultMessage => m.type === "result";
export const isControlRequest = (m: CliMessage): m is CliControlRequest =>
  m.type === "control_request";

/** stdin'e yazılan kullanıcı mesajı satırı. */
export function userLine(content: string | CliContentBlock[]): string {
  return (
    JSON.stringify({
      type: "user",
      message: { role: "user", content },
      parent_tool_use_id: null,
    }) + "\n"
  );
}
