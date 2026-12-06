// Karşılama akışının son adımı: koordinatör eksikleri kısa sorularla sorar, sonra profili yazar.
// Durumsuz: her tur istemcinin yolladığı cevap özeti + konuşma ile tek bir model çağrısıdır.
// Araç yok, oturum kaydı yok; profil diske burada yazılmaz (istemci PUT /api/profile ile yazar).
import { query as sdkQuery, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { WebSocket } from "ws";
import {
  MODEL_IDS,
  ONBOARDING_MAX_USER_TURNS,
  parseOnboardingClientMessage,
  splitProfileReply,
  type OnboardingClientMessage,
  type OnboardingServerMessage,
} from "@workspace/shared";
import type { Logger } from "../logger";
import { claudeBackend } from "../claude/backend";
import { cliText } from "../claude/cli-text";
import { sdkClaudeExecutable, terminalEnv } from "../team/terminals";

const TIMEOUT_MS = 90_000;

export type InterviewModel = (prompt: string, system: string) => Promise<string | null>;

export function interviewSystemPrompt(lang: "en" | "tr"): string {
  const language = lang === "tr" ? "Turkish" : "English";
  return [
    "You are the coordinator of a personal AI team called Mensyn (one coordinator, six agents).",
    "The owner just finished the welcome flow. You get their answers and, if present, their existing profile.",
    `Speak ${language}. Be warm, brief and natural: one or two short sentences per message, no lists, no markdown, no emoji.`,
    "Ask exactly ONE question per message about what is still missing to work well for them:",
    "current projects or priorities, what they never want the team to do, working rhythm, or how they want to be notified.",
    "Do not ask about anything already answered. Never invent facts about the owner.",
    `After at most ${ONBOARDING_MAX_USER_TURNS} answers from the owner, or when they want to finish, stop asking:`,
    "write one short closing sentence, then the full profile in markdown between <profile> and </profile>.",
    lang === "tr"
      ? "Profile format: '# <ad> profili' title, then sections '## Kim, ne üzerinde çalışıyor', '## Nasıl karar verir', '## İletişim', '## Zevk', '## İzinler', '## Ritim'; short dated bullets (today's date given)."
      : "Profile format: '# <name>'s profile' title, then sections '## Who, working on what', '## How they decide', '## Communication', '## Taste', '## Permissions', '## Rhythm'; short dated bullets (today's date given).",
    "Some answers are the owner's own words (marked '(in their own words)' or 'free text'). Treat them as the most specific facts you have:",
    "split them into short lines and file each under the section it belongs to (work and projects under who/what, tone under communication,",
    "likes and dislikes under taste, limits under permissions). Keep their concrete wording and never drop a fact from free text.",
    "If they wrote anything in their own words, let your first question build on it.",
    "If an existing profile is given, keep all of its content and only add or update lines from the new answers.",
    "Leave out anything the owner did not share; never write lines like 'not shared yet'.",
    `Write the profile in ${language}.`,
  ].join(" ");
}

export function interviewPrompt(m: OnboardingClientMessage, today: string): string {
  const userTurns = m.history.filter((h) => h.role === "user").length;
  const mustFinish = m.finish || userTurns >= ONBOARDING_MAX_USER_TURNS;
  const parts = [
    `Today: ${today}`,
    `Welcome flow answers:\n${m.answers}`,
    m.existingProfile.trim()
      ? `Existing profile:\n${m.existingProfile}`
      : "Existing profile: (none, fresh install)",
    m.history.length
      ? `Conversation so far:\n${m.history.map((h) => `${h.role === "user" ? "Owner" : "You"}: ${h.text}`).join("\n")}`
      : "Conversation so far: (none; greet them by how they want to be addressed and ask your first question)",
    mustFinish
      ? "Now finish: closing sentence + <profile>…</profile>."
      : "Now write your next message (one question).",
  ];
  return parts.join("\n\n");
}

export function sdkInterviewModel(
  log: Pick<Logger, "warn">,
  query: typeof sdkQuery = sdkQuery,
): InterviewModel {
  return async (prompt, system) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let text = "";
    try {
      // Enjekte edilmiş sorgu (test) her zaman kullanılır; yoksa arka uç bayrağı karar verir.
      if (query === sdkQuery && claudeBackend("oneshot") === "cli") {
        const answer = await cliText({
          model: MODEL_IDS.sonnet55,
          systemPrompt: system,
          prompt,
          env: terminalEnv(),
          name: "onboarding",
          abortSignal: ctrl.signal,
        });
        return answer.trim() || null;
      }
      const q = query({
        prompt,
        options: {
          model: MODEL_IDS.sonnet55,
          systemPrompt: system,
          thinking: { type: "disabled" },
          tools: [],
          settingSources: [],
          persistSession: false,
          abortController: ctrl,
          pathToClaudeCodeExecutable: sdkClaudeExecutable(),
          env: terminalEnv(),
          extraArgs: { "strict-mcp-config": null, name: "onboarding" },
        },
      });
      for await (const msg of q as AsyncIterable<SDKMessage>) {
        if (msg.type !== "assistant" || msg.parent_tool_use_id) continue;
        for (const b of (msg.message as { content?: { type?: string; text?: string }[] }).content ??
          [])
          if (b.type === "text") text += b.text ?? "";
      }
      return text.trim() || null;
    } catch (err) {
      log.warn({ hata: (err as Error).message }, "onboarding interview model failed");
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

type WsLike = Pick<WebSocket, "send" | "on" | "readyState" | "OPEN">;

export function onboardingConnection(
  ws: WsLike,
  deps: { log: Pick<Logger, "warn">; model?: InterviewModel; today?: () => string },
): void {
  const model = deps.model ?? sdkInterviewModel(deps.log);
  const today = deps.today ?? (() => new Date().toISOString().slice(0, 10));
  const send = (m: OnboardingServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  let busy = false;
  ws.on("message", (data: Buffer | string, isBinary?: boolean) => {
    if (isBinary) return;
    const m = parseOnboardingClientMessage(String(data));
    if (!m) return send({ t: "error", message: "invalid message" });
    if (busy) return send({ t: "error", message: "busy" });
    busy = true;
    void model(interviewPrompt(m, today()), interviewSystemPrompt(m.lang))
      .then((raw) => {
        if (!raw) return send({ t: "error", message: "no answer" });
        const { text, profile } = splitProfileReply(raw);
        send({ t: "reply", text, profile });
      })
      .finally(() => {
        busy = false;
      });
  });
}
