// Workspace'e özel yerleşik araçlar (PLAN 9.5): soru_sor, adim_bildir, adim_tamamla, hafiza_oner.
// SDK'nın süreç içi MCP sunucusu ile tanımlanır; görev bağlamı kapanışla verilir.
import { createSdkMcpServer, tool, type McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { memoryProposals, type Db } from "@workspace/db";
import type { RoleCode } from "@workspace/shared";
import { createQuestion, logEvent, setRoleStatus } from "../db/tasks";
import { rememberLocalTools } from "./cli-stream";

/** Tek oturumlu yürütmede bir plan adımının bitiş kaydı. */
export interface StepDone {
  step: number;
  summary: string;
  filesChanged: string[];
}

export interface ToolContext {
  db: Db;
  taskId: string;
  role: RoleCode;
  /** `adim_tamamla` çağrısında ilerlemeyi yazar; hata metni dönerse araç hatası olarak iletilir. */
  onStepDone?: (done: StepDone) => string | null;
}

export interface WorkspaceTools {
  servers: Record<string, McpServerConfig>;
  allowedTools: string[];
}

export type WorkspaceToolName = "soru_sor" | "adim_bildir" | "adim_tamamla" | "hafiza_oner";

export const WORKSPACE_TOOL_NAMES = {
  askQuestion: "mcp__workspace__soru_sor",
  reportStep: "mcp__workspace__adim_bildir",
  completeStep: "mcp__workspace__adim_tamamla",
  proposeMemory: "mcp__workspace__hafiza_oner",
} as const;

/** Ajanların öneri verebileceği hafıza dosyaları; status.md ve assets.md otomatik güncellenir. */
export const PROPOSABLE_MEMORY_FILES = ["identity", "technical", "decisions", "notes"] as const;

export function createWorkspaceTools(
  ctx: ToolContext,
  enabled: WorkspaceToolName[],
): WorkspaceTools {
  const askQuestion = tool(
    "soru_sor",
    "Asks the Director a question that blocks the work. Use it only when missing information prevents starting or continuing the work; keep the number of questions to a minimum. The answer does not come right away: the question is saved and the task waits until it is answered.",
    {
      question: z
        .string()
        .min(1)
        .max(600)
        .describe("Short, clear question (in the Director's language)"),
      options: z
        .array(z.string().min(1).max(120))
        .max(6)
        .default([])
        .describe("Ready-made options to pick with one click, if any"),
      urgent: z.boolean().default(false).describe("true if it is blocking the work right now"),
    },
    async (args) => {
      const id = createQuestion(ctx.db, ctx.taskId, args.question, args.options, args.urgent);
      return {
        content: [
          {
            type: "text",
            text: `Question saved (${id}). The task will wait until the Director answers. Set needsAnswers to true in your output and finish without asking more questions.`,
          },
        ],
      };
    },
    { annotations: { readOnlyHint: false } },
  );

  const reportStep = tool(
    "adim_bildir",
    "Updates the 'current step' text shown on the team screen (e.g. 'Running the tests'). Short, one line, in the Director's language.",
    { step: z.string().min(1).max(120) },
    async (args) => {
      setRoleStatus(ctx.db, ctx.role, "calisiyor", { taskId: ctx.taskId, currentStep: args.step });
      logEvent(ctx.db, ctx.taskId, "eylem", args.step, { role: ctx.role });
      return { content: [{ type: "text", text: "Saved." }] };
    },
    { annotations: { readOnlyHint: true } },
  );

  const completeStep = tool(
    "adim_tamamla",
    "Call it as soon as you finish a plan step: progress updates live on the Director's screen. Steps are done in order; call it once per step.",
    {
      step: z.number().int().min(1).describe("Number of the finished plan step"),
      summary: z
        .string()
        .min(1)
        .max(1500)
        .describe("What was done in this step (short, in the Director's language)"),
      files: z.array(z.string()).default([]).describe("Files changed in this step"),
    },
    async (args) => {
      const error = ctx.onStepDone
        ? ctx.onStepDone({ step: args.step, summary: args.summary, filesChanged: args.files })
        : "Step tracking is not enabled for this call.";
      return error
        ? { content: [{ type: "text", text: error }], isError: true }
        : { content: [{ type: "text", text: "Step saved; move on to the next step." }] };
    },
    { annotations: { readOnlyHint: false } },
  );

  const proposeMemory = tool(
    "hafiza_oner",
    "Proposes a change to project memory (.memory/). You cannot write to .memory/ directly; the proposal is shown to the Director as a diff on the delivery card and applied only if approved. Use it for lasting project facts: technical facts and architecture (technical), lessons learned and tool notes (notes), goal/scope changes (identity), decisions the Director stated explicitly (decisions). For your own small decisions use the decisions field of the step output. status.md and assets.md are updated automatically; do not propose changes to them.",
    {
      file: z.enum(PROPOSABLE_MEMORY_FILES).describe("Memory file (without extension)"),
      op: z
        .enum(["ekle", "degistir"])
        .describe(
          "ekle: appends to the end of the file; degistir: replaces the 'old' text with 'text'",
        ),
      text: z.string().min(1).max(4000).describe("Text to append, or the new text (Markdown)"),
      old: z
        .string()
        .min(1)
        .max(4000)
        .optional()
        .describe("For degistir: the existing text exactly as it appears in the file"),
    },
    async (args) => {
      if (args.op === "degistir" && !args.old) {
        return {
          content: [{ type: "text", text: "The degistir operation needs the 'old' text." }],
          isError: true,
        };
      }
      ctx.db
        .insert(memoryProposals)
        .values({
          taskId: ctx.taskId,
          file: args.file,
          op: args.op,
          text: args.text,
          old: args.old ?? null,
          role: ctx.role,
        })
        .run();
      logEvent(ctx.db, ctx.taskId, "not", `Memory proposal: ${args.file}.md (${args.op})`, {
        role: ctx.role,
      });
      return {
        content: [
          {
            type: "text",
            text: "Proposal saved; it will be shown to the Director for approval at delivery.",
          },
        ],
      };
    },
    { annotations: { readOnlyHint: false } },
  );

  const registry = {
    soru_sor: { def: askQuestion, name: WORKSPACE_TOOL_NAMES.askQuestion },
    adim_bildir: { def: reportStep, name: WORKSPACE_TOOL_NAMES.reportStep },
    adim_tamamla: { def: completeStep, name: WORKSPACE_TOOL_NAMES.completeStep },
    hafiza_oner: { def: proposeMemory, name: WORKSPACE_TOOL_NAMES.proposeMemory },
  } as const;

  const tools = enabled.map((n) => registry[n].def);
  const allowedTools = enabled.map((n) => registry[n].name);
  const server = rememberLocalTools(
    createSdkMcpServer({ name: "workspace", version: "0.1.0", tools }),
    tools,
  );
  return { servers: { workspace: server }, allowedTools };
}
