// Canlı duman testi: kurulu `claude` ile gerçek çağrılar (abonelik girişi gerekir).
// Çalıştırma: npx tsx apps/coordinator/src/claude/cli-smoke.ts [oneshot|voice|usage|mcp [wait-seconds]|structured|chat|coordinator]
import { tmpdir } from "node:os";
import { MODEL_IDS } from "@workspace/shared";
import { modelQuery as updateQuery } from "../anthropic-updates";
import { modelQuery as summaryQuery } from "../daily-summary";
import { haikuQuery } from "../team/task-title";
import { terminalEnv } from "../team/terminals";
import { configureClaudeBackend, type ClaudeBackend } from "./backend";
import { runOnce } from "./cli-process";
import { installedClaude } from "./exe";
import { z } from "zod";
import {
  APPROVE_TOOL,
  LOCAL_MCP_SERVER,
  MCP_TOOL_TIMEOUT_MS,
  approveTool,
  defineTool,
  localMcp,
} from "./mcp-local";
import { fetchPlanUsage } from "../usage";
import { EarlyResponder } from "../voice/early-reply";

const log = { warn: (o: object, m: string) => console.log("WARN", m, JSON.stringify(o)) };
const timed = async <T>(label: string, f: () => Promise<T>): Promise<void> => {
  const t = Date.now();
  const r = await f();
  console.log(`  ${label}: ${Date.now() - t} ms → ${JSON.stringify(r)?.slice(0, 700)}`);
};

const claude = installedClaude();
console.log(`claude: ${claude.path} (${claude.version})`);
const scenario = process.argv[2] ?? "hello";

if (scenario === "hello") {
  await timed("hello", async () => {
    const r = await runOnce({
      cwd: tmpdir(),
      env: terminalEnv(),
      model: MODEL_IDS.haiku,
      systemPrompt: "Reply with one short sentence.",
      tools: [],
      settingSources: [],
      thinkingOff: true,
      prompt: "Say hello in five words.",
    });
    return { text: r.text, model: r.model };
  });
} else if (scenario === "oneshot") {
  // Aynı çağrılar iki arka uçla: çıktı biçimi ve süre karşılaştırması.
  for (const backend of ["sdk", "cli"] as ClaudeBackend[]) {
    configureClaudeBackend(backend);
    console.log(`backend=${backend}`);
    const title = haikuQuery(log as never);
    await timed("title", () =>
      title("Fix the login button color on the settings page, it is too dark."),
    );
    const summary = summaryQuery(log as never);
    await timed("summary", () =>
      summary(
        'Return only this JSON with a one-sentence summary: {"ozet": "..."}. Notes: the team fixed two UI bugs and added a usage meter.',
      ),
    );
    const update = updateQuery(log);
    await timed("update", () =>
      update(
        'Return only this JSON: {"baslik": "..."} with a 5-word English title for: Anthropic released a new model.',
      ),
    );
  }
} else if (scenario === "voice") {
  // Hazır bekleyen ön cevap oturumu: açılış bir kez, sonraki turlar sıcak.
  for (const backend of ["sdk", "cli"] as ClaudeBackend[]) {
    configureClaudeBackend(backend);
    console.log(`backend=${backend}`);
    const responder = new EarlyResponder(log as never);
    responder.isit();
    for (const word of [
      "şu rapordaki tabloyu kontrol eder misin",
      "merhaba",
      "can you look at the failing test",
      "ve sonra da sonuçları özetle",
    ]) {
      await timed(word, () => responder.generate(word));
    }
    responder.kapat();
  }
} else if (scenario === "usage") {
  for (const backend of ["sdk", "cli"] as ClaudeBackend[]) {
    configureClaudeBackend(backend);
    console.log(`backend=${backend}`);
    await timed("usage", () => fetchPlanUsage(tmpdir()));
  }
} else if (scenario === "mcp") {
  // Yerel MCP ucu: model aracı + izin köprüsü. İkinci değişken kartın bekletildiği süre (sn).
  const wait = Number(process.argv[3] ?? "2") * 1000;
  const asked: string[] = [];
  const reg = await localMcp.register(LOCAL_MCP_SERVER, [
    defineTool("stamp", "Returns the secret stamp.", { label: z.string() }, async (a) => ({
      content: [{ type: "text", text: `stamp-${a.label}-7731` }],
    })),
    approveTool(async (toolName, input, signal) => {
      asked.push(`${toolName} ${JSON.stringify(input).slice(0, 80)}`);
      await new Promise<void>((r) => {
        const t = setTimeout(r, wait);
        signal.addEventListener("abort", () => {
          clearTimeout(t);
          console.log("  gate aborted");
          r();
        });
      });
      return { behavior: "allow" };
    }),
  ]);
  await timed(`mcp (gate wait ${wait / 1000} s)`, async () => {
    const r = await runOnce({
      cwd: tmpdir(),
      env: { ...terminalEnv(), MCP_TOOL_TIMEOUT: String(MCP_TOOL_TIMEOUT_MS) },
      model: MODEL_IDS.haiku,
      tools: ["Bash"],
      allowedTools: [`mcp__${LOCAL_MCP_SERVER}__stamp`],
      settingSources: [],
      thinkingOff: true,
      mcpServers: { [LOCAL_MCP_SERVER]: reg.config },
      permissionPromptTool: `mcp__${LOCAL_MCP_SERVER}__${APPROVE_TOOL}`,
      prompt:
        'Call the stamp tool with label "a". Then run exactly this with Bash: node -p 4100+23 . ' +
        "Reply with the stamp and the command output, nothing else.",
    });
    return { text: r.text, asked, denials: r.result.permission_denials };
  });
  reg.dispose();
  await localMcp.close();
} else if (scenario === "structured" || scenario === "chat") {
  // Araçlı ve izin kapılı çağrılar iki arka uçta: aynı araç, aynı kapı, aynı çıktı biçimi.
  const { runStructured } = await import("./client");
  const { runConversation } = await import("./conversation");
  const { createSdkMcpServer, tool } = await import("@anthropic-ai/claude-agent-sdk");
  const { rememberLocalTools } = await import("./cli-stream");
  for (const backend of ["sdk", "cli"] as ClaudeBackend[]) {
    configureClaudeBackend(backend);
    console.log(`backend=${backend}`);
    const calls: string[] = [];
    const tools = [
      tool("stamp", "Returns the secret stamp.", { label: z.string() }, async (a) => {
        calls.push(`stamp(${a.label})`);
        return { content: [{ type: "text" as const, text: `stamp-${a.label}-7731` }] };
      }),
    ];
    const servers = {
      workspace: rememberLocalTools(
        createSdkMcpServer({ name: "workspace", version: "0.1.0", tools }),
        tools,
      ),
    };
    const gate = async (toolName: string, input: Record<string, unknown>) => {
      calls.push(`gate(${toolName} ${JSON.stringify(input).slice(0, 60)})`);
      return String(input.command ?? "").includes("4100")
        ? ({ behavior: "allow", updatedInput: input } as const)
        : ({ behavior: "deny", message: "The Director did not allow this." } as const);
    };
    const task =
      'Call the stamp tool with label "a". Then run exactly this with Bash: node -p 4100+23 . ' +
      "Then run exactly this with Bash: node -p 5+5 (if it is refused, do not retry).";
    if (scenario === "structured") {
      await timed("structured", async () => {
        const events: string[] = [];
        const r = await runStructured({
          systemPrompt: "You are a careful test agent.",
          prompt: `${task} Report the stamp, the first output and whether the second command was refused.`,
          schema: z.object({ stamp: z.string(), output: z.string(), secondRefused: z.boolean() }),
          cwd: tmpdir(),
          model: MODEL_IDS.haiku,
          mcpServers: servers,
          allowedTools: ["mcp__workspace__stamp"],
          builtinTools: ["Bash"],
          permissionGate: gate,
          onEvent: (e) => events.push(`${e.kind}:${e.message.slice(0, 40)}`),
        });
        return { output: r.output, turns: r.numTurns, calls, events };
      });
    } else {
      let session: string | null = null;
      await timed("chat turn 1", async () => {
        let updates = 0;
        const toolsSeen: string[] = [];
        const r = await runConversation({
          systemPrompt: "You are a careful test agent. Keep answers to one sentence.",
          prompt: `${task} Then say what happened.`,
          cwd: tmpdir(),
          model: MODEL_IDS.haiku,
          mcpServers: servers,
          builtinTools: ["Bash"],
          permissionGate: gate,
          onText: () => updates++,
          onTool: (d) => toolsSeen.push(d),
        });
        session = r.sessionId;
        return { text: r.text, updates, toolsSeen, calls, context: r.contextTokens };
      });
      await timed("chat turn 2 (resume)", async () => {
        const r = await runConversation({
          systemPrompt: "You are a careful test agent. Keep answers to one sentence.",
          prompt: "What was the stamp you got earlier? Reply with the stamp only.",
          cwd: tmpdir(),
          model: MODEL_IDS.haiku,
          resume: session,
          mcpServers: servers,
          builtinTools: [],
          permissionGate: gate,
        });
        return { text: r.text, sameSession: r.sessionId === session };
      });
    }
  }
} else if (scenario === "coordinator") {
  // Koordinatör oturumunun sorgu yüzü iki arka uçta: açılış listeleri, araç + izin + kanca, model/kip
  // değişimi, durdurma, sürdürme, geri sarma. Son adım SDK'nın açtığı oturumu CLI ile sürdürür.
  const { randomUUID } = await import("node:crypto");
  const {
    query: sdkQuery,
    createSdkMcpServer,
    tool,
  } = await import("@anthropic-ai/claude-agent-sdk");
  const { cliQuery } = await import("./cli-query");
  const { rememberLocalTools } = await import("./cli-stream");
  const { sdkClaudeExecutable } = await import("../team/terminals");
  type Msg = Record<string, unknown> & { type: string; uuid?: string };
  const cwd = tmpdir();

  const open = (backend: ClaudeBackend, extra: Record<string, unknown>) => {
    const calls: string[] = [];
    const tools = [
      tool("stamp", "Returns the secret stamp.", { label: z.string() }, async (a) => {
        calls.push(`stamp(${a.label})`);
        return { content: [{ type: "text" as const, text: `stamp-${a.label}-7731` }] };
      }),
    ];
    const waiting: unknown[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const input = {
      async *[Symbol.asyncIterator]() {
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
    const q = (backend === "cli" ? (cliQuery as typeof sdkQuery) : sdkQuery)({
      prompt: input as never,
      options: {
        model: MODEL_IDS.haiku,
        cwd,
        systemPrompt: {
          type: "preset",
          preset: "claude_code",
          append: "You are a careful test agent. Keep answers to one sentence.",
        },
        permissionMode: "default",
        pathToClaudeCodeExecutable: sdkClaudeExecutable(),
        env: terminalEnv(),
        includePartialMessages: true,
        thinking: { type: "adaptive", display: "summarized" },
        canUseTool: async (name: string, toolInput: Record<string, unknown>) => {
          calls.push(`gate(${name} ${JSON.stringify(toolInput).slice(0, 50)})`);
          return { behavior: "allow", updatedInput: toolInput };
        },
        mcpServers: {
          workspace: rememberLocalTools(
            createSdkMcpServer({ name: "workspace", version: "0.1.0", tools }),
            tools,
          ),
        },
        allowedTools: ["mcp__workspace__stamp"],
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [
                async (hookInput: unknown) => {
                  calls.push(`hook(${(hookInput as { tool_name?: string }).tool_name})`);
                  return {};
                },
              ],
              timeout: 30,
            },
          ],
        },
        extraArgs: {
          name: "smoke-coordinator",
          "strict-mcp-config": null,
          "replay-user-messages": null,
        },
        ...extra,
      } as never,
    });
    const seen: Msg[] = [];
    const signal: { notify: (() => void) | null } = { notify: null };
    let closedWith: unknown = "open";
    void (async () => {
      try {
        for await (const m of q) {
          seen.push(m as unknown as Msg);
          signal.notify?.();
        }
        closedWith = "ended";
      } catch (err) {
        closedWith = String(err);
      }
      signal.notify?.();
    })();
    /** Mesaj gönderir (verilirse) ve sıradaki sonuç mesajına kadar gelenleri döner. */
    const turn = async (text: string | null, onFirstDelta?: () => void) => {
      const from = seen.length;
      const uuid = randomUUID();
      if (text !== null) {
        waiting.push({
          type: "user",
          uuid,
          message: { role: "user", content: text },
          parent_tool_use_id: null,
        });
        wake?.();
      }
      let fired = false;
      for (;;) {
        const batch = seen.slice(from);
        if (!fired && onFirstDelta && batch.some((m) => m.type === "stream_event")) {
          fired = true;
          onFirstDelta();
        }
        const result = batch.find((m) => m.type === "result");
        if (result || closedWith !== "open") return { batch, result, uuid };
        await new Promise<void>((r) => (signal.notify = r));
        signal.notify = null;
      }
    };
    const end = async () => {
      ended = true;
      wake?.();
      q.close();
      await new Promise((r) => setTimeout(r, 500));
    };
    return { q, calls, turn, end, closed: () => closedWith };
  };

  const textOf = (batch: Msg[]) =>
    batch
      .filter((m) => m.type === "assistant")
      .flatMap((m) => (m.message as { content: { type: string; text?: string }[] }).content)
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .slice(0, 160);

  let sdkSession: string | null = null;
  for (const backend of ["sdk", "cli"] as ClaudeBackend[]) {
    console.log(`backend=${backend}`);
    const sessionId = randomUUID();
    if (backend === "sdk") sdkSession = sessionId;
    let s = open(backend, { sessionId });
    await timed("lists", async () => {
      const [models, commands] = await Promise.all([
        s.q.supportedModels(),
        s.q.supportedCommands(),
      ]);
      return { models: models.length, commands: commands.length, first: models[0]?.value };
    });
    let wrapAt: string | undefined;
    await timed("turn 1 (tool + gate + hook)", async () => {
      const r = await s.turn(
        'Call the stamp tool with label "a". Then run exactly this with Bash: node -p 4100+23 . ' +
          "Reply with the stamp and the output.",
      );
      const assistants = r.batch.filter((m) => m.type === "assistant");
      wrapAt = assistants[assistants.length - 1]?.uuid;
      const blocks = assistants.flatMap(
        (m) =>
          (m.message as { content: { type: string; name?: string; thinking?: string }[] }).content,
      );
      return {
        text: textOf(r.batch),
        result: r.result?.subtype,
        calls: s.calls,
        tools: blocks.filter((b) => b.type === "tool_use").map((b) => b.name),
        thinkingChars: blocks
          .filter((b) => b.type === "thinking")
          .reduce((n, b) => n + (b.thinking?.length ?? 0), 0),
        deltas: r.batch.filter((m) => m.type === "stream_event").length,
        replayedUser: r.batch.some((m) => m.type === "user" && m.uuid === r.uuid),
      };
    });
    await timed("set model / mode / thinking / flags", async () => {
      await s.q.setModel(MODEL_IDS.sonnet);
      await s.q.setPermissionMode("acceptEdits");
      await s.q.setMaxThinkingTokens(0);
      await s.q.applyFlagSettings({ effortLevel: "low" } as never);
      const r = await s.turn("Remember the word pineapple. Reply with the single word ok.");
      const model = (r.batch.find((m) => m.type === "assistant")?.message as { model?: string })
        ?.model;
      return { text: textOf(r.batch), model };
    });
    await timed("interrupt", async () => {
      let sent = 0;
      let answered = 0;
      const r = await s.turn(
        "Write the numbers from 1 to 400, one per line, no other text.",
        () => {
          sent = Date.now();
          void s.q.interrupt().then(() => (answered = Date.now() - sent));
        },
      );
      return {
        result: r.result?.subtype,
        afterInterruptMs: Date.now() - sent,
        answeredMs: answered,
        chars: textOf(r.batch).length,
        closed: s.closed(),
      };
    });
    await timed("turn after interrupt", async () => {
      const r = await s.turn("What was the stamp you got earlier? Reply with the stamp only.");
      return { text: textOf(r.batch), closed: s.closed() };
    });
    await s.end();

    s = open(backend, { resume: sessionId });
    await timed("resume", async () => {
      const r = await s.turn("Which word did I ask you to remember? Reply with that word only.");
      return { text: textOf(r.batch), sameSession: r.result?.session_id === sessionId };
    });
    await s.end();

    if (wrapAt) {
      s = open(backend, { resume: sessionId, resumeSessionAt: wrapAt });
      await timed("resume at turn 1 (rewind)", async () => {
        const r = await s.turn(
          "Did I ever ask you to remember a word? Reply with the word, or with none.",
        );
        return { text: textOf(r.batch), result: r.result?.subtype, closed: s.closed() };
      });
      await s.end();
    }
  }
  if (sdkSession) {
    const s = open("cli", { resume: sdkSession });
    await timed("cli resumes the sdk session", async () => {
      const r = await s.turn("What was the stamp you got earlier? Reply with the stamp only.");
      return { text: textOf(r.batch), sameSession: r.result?.session_id === sdkSession };
    });
    await s.end();
  }
  await localMcp.close();
  process.exit(0);
}
