// Kurulu `claude` CLI'ı başsız (`-p`, stream-json) çalıştıran süreç katmanı. Agent SDK'nın yaptığı işin
// Workspace'e gereken kısmı: bayraklar, satır satır mesaj akışı, denetim istekleri, tek atışlık çağrı.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isAssistant,
  isInit,
  isRateLimit,
  isResult,
  userLine,
  type CliContentBlock,
  type CliControlResponse,
  type CliMessage,
  type CliRateLimitEvent,
  type CliResultMessage,
} from "./cli-messages";
import { ClaudeCallError, QUOTA_PATTERN, QuotaExceededError, parseResetTime } from "./errors";
import { installedClaude } from "./exe";

export interface CliOptions {
  cwd: string;
  env: Record<string, string | undefined>;
  /** Verilmezse kurulu Claude Code. */
  exe?: string;
  model?: string | undefined;
  /** Claude Code'un isteminin yerine geçer. */
  systemPrompt?: string;
  /** Claude Code'un istemine eklenir. */
  appendSystemPrompt?: string;
  /** Yerleşik araçlar; boş dizi = hiçbiri, verilmezse Claude Code'un varsayılanı. */
  tools?: string[];
  allowedTools?: string[];
  permissionMode?: string;
  /** İzin sorularını cevaplayan MCP aracı (`mcp__<sunucu>__<araç>`). */
  permissionPromptTool?: string;
  /** Yüklenecek ayar kaynakları; boş dizi = hiçbiri. Verilmezse hepsi. */
  settingSources?: string[];
  /** Ek ayarlar (JSON olarak geçer). */
  settings?: Record<string, unknown>;
  /** MCP sunucuları (`mcpServers` nesnesinin içi). Verilse de verilmese de başka MCP yüklenmez. */
  mcpServers?: Record<string, unknown>;
  resume?: string | undefined;
  sessionId?: string | undefined;
  /** Oturum diske yazılsın mı. Varsayılan: hayır. */
  persistSession?: boolean;
  maxTurns?: number;
  effort?: string | undefined;
  jsonSchema?: Record<string, unknown>;
  includePartialMessages?: boolean;
  replayUserMessages?: boolean;
  name?: string;
  /** Düşünmeyi kapatır (`MAX_THINKING_TOKENS=0`). */
  thinkingOff?: boolean;
  extraArgs?: string[];
}

/** Komut satırına sığmayacak kadar uzun metinler dosyadan verilir (Windows sınırı ~32 bin karakter). */
const INLINE_MAX = 6000;

export interface BuiltCommand {
  args: string[];
  env: Record<string, string | undefined>;
  /** Geçici dosyalar: { ad → içerik }; `args` içinde `{{ad}}` yer tutucusuyla geçer. */
  files: Record<string, string>;
}

/** Seçenekleri `claude` bayraklarına çevirir (saf; süreç açmaz). */
export function buildCommand(o: CliOptions): BuiltCommand {
  const files: Record<string, string> = {};
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
  ];
  const text = (flag: string, fileFlag: string, name: string, value: string) => {
    if (value.length <= INLINE_MAX) args.push(flag, value);
    else {
      files[name] = value;
      args.push(fileFlag, `{{${name}}}`);
    }
  };
  if (o.model) args.push("--model", o.model);
  if (o.systemPrompt !== undefined)
    text("--system-prompt", "--system-prompt-file", "system-prompt.txt", o.systemPrompt);
  if (o.appendSystemPrompt)
    text(
      "--append-system-prompt",
      "--append-system-prompt-file",
      "append-system-prompt.txt",
      o.appendSystemPrompt,
    );
  if (o.tools) args.push("--tools", o.tools.join(","));
  if (o.allowedTools?.length) args.push("--allowedTools", o.allowedTools.join(","));
  if (o.permissionMode) args.push("--permission-mode", o.permissionMode);
  if (o.permissionPromptTool) args.push("--permission-prompt-tool", o.permissionPromptTool);
  if (o.settingSources) args.push("--setting-sources", o.settingSources.join(","));
  if (o.settings) {
    files["settings.json"] = JSON.stringify(o.settings);
    args.push("--settings", "{{settings.json}}");
  }
  // Yalnız burada verilen MCP sunucuları: kullanıcının kendi bağlayıcıları bu çağrılara açılmaz.
  args.push("--strict-mcp-config");
  if (o.mcpServers && Object.keys(o.mcpServers).length > 0) {
    files["mcp.json"] = JSON.stringify({ mcpServers: o.mcpServers });
    args.push("--mcp-config", "{{mcp.json}}");
  }
  if (o.resume) args.push("--resume", o.resume);
  else if (o.sessionId) args.push("--session-id", o.sessionId);
  if (!o.persistSession) args.push("--no-session-persistence");
  if (o.maxTurns !== undefined) args.push("--max-turns", String(o.maxTurns));
  if (o.effort) args.push("--effort", o.effort);
  if (o.jsonSchema) args.push("--json-schema", JSON.stringify(o.jsonSchema));
  if (o.includePartialMessages) args.push("--include-partial-messages");
  if (o.replayUserMessages) args.push("--replay-user-messages");
  if (o.name) args.push("--name", o.name);
  if (o.extraArgs) args.push(...o.extraArgs);
  const env = { ...o.env };
  if (o.thinkingOff) env.MAX_THINKING_TOKENS = "0";
  return { args, env, files };
}

type Spawn = (
  exe: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; windowsHide: boolean },
) => ChildProcessWithoutNullStreams;

export interface OpenDeps {
  spawn?: Spawn;
  /** Geçici dosyaları yazar, klasör yolunu döner. */
  writeFiles?: (files: Record<string, string>) => { dir: string; cleanup: () => void };
}

function defaultWriteFiles(files: Record<string, string>): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "workspace-claude-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return {
    dir,
    cleanup: () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // geçici klasör; silinemezse işletim sistemi temizler
      }
    },
  };
}

let rateLimitObserver: ((info: CliRateLimitEvent["rate_limit_info"]) => void) | null = null;

/** Her süreçten geçen `rate_limit_event` bilgisini izler (kullanım göstergesinin belgeli yedeği). */
export function setRateLimitObserver(
  observer: ((info: CliRateLimitEvent["rate_limit_info"]) => void) | null,
): void {
  rateLimitObserver = observer;
}

type RateLimitObserver = (info: CliRateLimitEvent["rate_limit_info"]) => void;
const extraRateLimitObservers = new Set<RateLimitObserver>();

/** Ek izleyici (ör. log satırı); dönen işlev izleyiciyi kaldırır. */
export function addRateLimitObserver(observer: RateLimitObserver): () => void {
  extraRateLimitObservers.add(observer);
  return () => void extraRateLimitObservers.delete(observer);
}

const CONTROL_TIMEOUT_MS = 30_000;
const STDERR_TAIL = 2000;

export class ClaudeProcess implements AsyncIterable<CliMessage> {
  private readonly queue: CliMessage[] = [];
  private wake: (() => void) | null = null;
  private done = false;
  private buffer = "";
  private stderrTail = "";
  private controlSeq = 0;
  private readonly pending = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();
  private sawResult = false;
  private killed = false;
  private exitCode: number | null = null;
  /** Süreç kapandığında çözülür (çıkış kodu; sinyalle kapandıysa null). */
  readonly exited: Promise<number | null>;
  onStderr: ((text: string) => void) | null = null;

  constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    cleanup: () => void,
  ) {
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.read(chunk));
    child.stderr.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_TAIL);
      this.onStderr?.(chunk);
    });
    // Süreç kapanmışken yazma hatası akışı düşürmesin.
    child.stdin.on("error", () => {});
    this.exited = new Promise((resolve) => {
      let settled = false;
      const finish = (code: number | null) => {
        if (settled) return;
        settled = true;
        this.exitCode = code;
        if (this.buffer.trim()) this.line(this.buffer);
        this.buffer = "";
        this.done = true;
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          const tail = this.stderrTail.trim();
          p.reject(
            new ClaudeCallError(
              `Claude Code exited before answering the control request${tail ? ` (stderr: ${tail.slice(-500)})` : ""}`,
            ),
          );
        }
        this.pending.clear();
        cleanup();
        this.wake?.();
        resolve(code);
      };
      child.on("close", (code) => finish(code));
      child.on("error", (err) => {
        this.stderrTail = (this.stderrTail + String(err.message)).slice(-STDERR_TAIL);
        finish(null);
      });
    });
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  private read(chunk: string): void {
    this.buffer += chunk;
    let i: number;
    while ((i = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, i);
      this.buffer = this.buffer.slice(i + 1);
      this.line(line);
    }
  }

  private line(raw: string): void {
    const text = raw.trim();
    if (!text) return;
    let m: CliMessage;
    try {
      m = JSON.parse(text) as CliMessage;
    } catch {
      return; // JSON olmayan satır (uyarı metni); akışı bozmasın
    }
    if (!m || typeof m !== "object" || typeof m.type !== "string") return;
    if (m.type === "control_response") {
      const r = (m as unknown as CliControlResponse).response;
      const p = r && this.pending.get(r.request_id);
      if (!p) return;
      this.pending.delete(r.request_id);
      clearTimeout(p.timer);
      if (r.subtype === "success") p.resolve(r.response);
      else p.reject(new ClaudeCallError(`Control request failed: ${r.error ?? "unknown error"}`));
      return;
    }
    if (m.type === "result") this.sawResult = true;
    if (isRateLimit(m) && m.rate_limit_info) {
      for (const observer of [rateLimitObserver, ...extraRateLimitObservers]) {
        try {
          observer?.(m.rate_limit_info);
        } catch {
          // gözlemci hatası akışı düşürmesin
        }
      }
    }
    this.queue.push(m);
    this.wake?.();
  }

  private write(line: string): void {
    if (this.done || this.child.stdin.destroyed || !this.child.stdin.writable) return;
    this.child.stdin.write(line);
  }

  /** Kullanıcı mesajı gönderir (yeni tur). */
  send(content: string | CliContentBlock[]): void {
    this.write(userLine(content));
  }

  /** Hazır mesaj satırı (ör. oturumun kendi kurduğu kullanıcı mesajı) olduğu gibi yazılır. */
  sendRaw(message: object): void {
    this.write(JSON.stringify(message) + "\n");
  }

  /**
   * Denetim isteği (ör. `interrupt`, `set_model`). Belgelenmemiş arayüz: çağıran, başarısızlıkta
   * belgeli yedeğe düşmelidir.
   */
  control(
    request: { subtype: string; [key: string]: unknown },
    timeoutMs = CONTROL_TIMEOUT_MS,
  ): Promise<unknown> {
    if (this.done) return Promise.reject(new ClaudeCallError("Claude Code is not running"));
    const id = `ws-${++this.controlSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ClaudeCallError(`Control request timed out: ${request.subtype}`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      this.write(JSON.stringify({ type: "control_request", request_id: id, request }) + "\n");
    });
  }

  /** CLI'dan gelen denetim isteğine (ör. `can_use_tool`) cevap. */
  respond(requestId: string, response: unknown): void {
    this.write(
      JSON.stringify({
        type: "control_response",
        response: { subtype: "success", request_id: requestId, response },
      }) + "\n",
    );
  }

  /** Girdiyi kapatır: süren iş bitince süreç kendiliğinden çıkar. */
  endInput(): void {
    if (!this.child.stdin.destroyed) this.child.stdin.end();
  }

  /** Süreci hemen kapatır. */
  close(): void {
    if (this.done) return;
    this.killed = true;
    this.endInput();
    this.child.kill();
  }

  /** Son stderr metni (hata iletisi için). */
  get stderr(): string {
    return this.stderrTail.trim();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<CliMessage> {
    for (;;) {
      const m = this.queue.shift();
      if (m) {
        yield m;
        continue;
      }
      if (this.done) break;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
    // Sonuç vermeden ve biz kapatmadan çıktıysa hata: sessizce boş dönmesin.
    if (!this.sawResult && !this.killed && this.exitCode !== 0) {
      const detail = this.stderr || `exit code ${this.exitCode ?? "?"}`;
      if (QUOTA_PATTERN.test(detail)) {
        throw new QuotaExceededError(
          `Claude usage limit: ${detail.slice(0, 300)}`,
          parseResetTime(detail),
        );
      }
      throw new ClaudeCallError(`Claude Code exited without a result: ${detail.slice(0, 500)}`);
    }
  }
}

/** `claude` sürecini açar. Mesaj göndermek için `send`, okumak için `for await`. */
export function openClaude(options: CliOptions, deps: OpenDeps = {}): ClaudeProcess {
  const built = buildCommand(options);
  const hasFiles = Object.keys(built.files).length > 0;
  const written = hasFiles
    ? (deps.writeFiles ?? defaultWriteFiles)(built.files)
    : { dir: "", cleanup: () => {} };
  const args = built.args.map((a) =>
    a.replace(/^\{\{(.+)\}\}$/, (_, name: string) => join(written.dir, name)),
  );
  const exe = options.exe ?? installedClaude().path;
  const child = (deps.spawn ?? (spawn as unknown as Spawn))(exe, args, {
    cwd: options.cwd,
    env: built.env as NodeJS.ProcessEnv,
    windowsHide: true,
  });
  return new ClaudeProcess(child, written.cleanup);
}

export interface OnceOptions extends CliOptions {
  prompt: string;
  abortSignal?: AbortSignal;
  onMessage?: (message: CliMessage) => void;
  onStderr?: (text: string) => void;
}

export interface OnceResult {
  /** Son yanıt metni. */
  text: string;
  result: CliResultMessage;
  sessionId: string | null;
  model: string | null;
}

/** Sonuç mesajını ortak hata türlerine çevirir; başarılıysa dokunmaz. */
export function assertSuccess(
  result: CliResultMessage,
  rejected: { resetsAt: Date | null; type?: string } | null,
): void {
  if (rejected) {
    throw new QuotaExceededError("Claude usage limit reached", rejected.resetsAt, rejected.type);
  }
  if (result.subtype === "success" && !result.is_error) return;
  const detail = [result.result ?? "", (result.errors ?? []).join("; ")]
    .filter(Boolean)
    .join(" | ");
  if (result.terminal_reason === "blocking_limit" || QUOTA_PATTERN.test(detail)) {
    throw new QuotaExceededError(`Claude usage limit: ${detail}`.trim(), parseResetTime(detail));
  }
  throw new ClaudeCallError(
    `Claude call failed (${result.subtype}): ${detail}`.trim(),
    result.subtype,
    result.terminal_reason,
  );
}

/** `rate_limit_event` reddini okur; ret değilse null. */
export function quotaRejection(m: CliMessage): { resetsAt: Date | null; type?: string } | null {
  if (!isRateLimit(m) || m.rate_limit_info.status !== "rejected") return null;
  const info = m.rate_limit_info;
  return {
    resetsAt: info.resetsAt ? new Date(info.resetsAt * 1000) : null,
    ...(info.rateLimitType ? { type: info.rateLimitType } : {}),
  };
}

/** Tek istem, tek sonuç: süreç açılır, tur bitince kapanır. */
export async function runOnce(options: OnceOptions, deps: OpenDeps = {}): Promise<OnceResult> {
  const { prompt, abortSignal, onMessage, onStderr, ...cli } = options;
  if (abortSignal?.aborted) throw new ClaudeCallError("Claude call aborted", "aborted");
  const proc = openClaude(cli, deps);
  proc.onStderr = onStderr ?? null;
  const abort = () => proc.close();
  abortSignal?.addEventListener("abort", abort, { once: true });
  let sessionId: string | null = null;
  let model: string | null = null;
  let text = "";
  let result: CliResultMessage | undefined;
  let rejected: { resetsAt: Date | null; type?: string } | null = null;
  try {
    proc.send(prompt);
    for await (const m of proc) {
      onMessage?.(m);
      if (isInit(m)) {
        sessionId = m.session_id;
        model = m.model;
      } else if (isAssistant(m) && !m.parent_tool_use_id) {
        for (const b of m.message.content) {
          if (b.type === "text" && typeof b.text === "string") text += b.text;
        }
      } else if (isResult(m)) {
        // İlk sonuç turun sonucudur; girdi kapanınca süreç çıkar.
        result ??= m;
        proc.endInput();
      } else {
        rejected = quotaRejection(m) ?? rejected;
      }
    }
  } finally {
    abortSignal?.removeEventListener("abort", abort);
    proc.close();
  }
  if (abortSignal?.aborted) throw new ClaudeCallError("Claude call aborted", "aborted");
  if (!result) throw new ClaudeCallError("The Claude call returned no result message");
  assertSuccess(result, rejected);
  return {
    text: (typeof result.result === "string" && result.result ? result.result : text).trim(),
    result,
    sessionId: result.session_id ?? sessionId,
    model,
  };
}
