// Sohbet araçları (süreç içi MCP sunucusu "sohbet"). Geri alınabilir işler hemen uygulanır
// (görev açma, duraklatma, yönlendirme, soru cevabı); onay kararı ve iptal yalnızca Direktör'ün
// sohbette tıklayacağı bir kartla verilir — Koordinatör bu kararları kendisi veremez.
import { createSdkMcpServer, tool, type McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { rememberLocalTools } from "../claude/cli-stream";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  approvals,
  projects,
  questions,
  reminders,
  subscriptions,
  taskCommands,
  tasks,
  type Db,
} from "@workspace/db";
import {
  REMINDER_KINDS,
  REPEAT_RULES,
  istanbulToUtc,
  nextOccurrence,
  repeatText,
  utcToIstanbul,
  type RepeatRule,
  NOTIFICATION_KINDS,
  preferencesSchema,
  preferencesText,
  SUBSCRIPTION_PERIODS,
  monthlyTotals,
  subscriptionInputSchema,
  type SubscriptionPeriod,
} from "@workspace/shared";
import type { ChatAction } from "@workspace/shared";
import { join } from "node:path";
import { logEvent } from "../db/tasks";
import { readPreferences, writePreferences } from "../prefs";
import { listFiles } from "../outputs";
import {
  resolveApproval,
  resolveProject,
  resolveQuestion,
  resolveTask,
  shortId,
  statusText,
  taskDetailText,
} from "./state";

export const CHAT_SERVER = "sohbet";
export const CHAT_TOOL_PREFIX = `mcp__${CHAT_SERVER}__`;

export interface ChatToolContext {
  db: Db;
  /** Direktör'ün mesajı yazarken seçili olduğu proje. */
  projectId: string | null;
  /** Karta veya ize dönüşecek eylemler. */
  addAction: (action: ChatAction) => void;
  /** Teslim dosyalarının kalıcı kökü (veri/ciktilar). */
  outputsDir: string;
  /** Anlık yazılı toplantı: rapor + kart eylemleri (sohbet servisi bağlar). */
  holdMeeting?: () => Promise<{ rapor: string; actions: ChatAction[] } | null>;
}

export interface ToolReply {
  [key: string]: unknown;
  content: { type: "text"; text: string }[];
  isError?: boolean;
}
const ok = (text: string): ToolReply => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolReply => ({ content: [{ type: "text", text }], isError: true });

/** Görev talebi: web'in /api/gorevler ucuyla aynı kayıt. */
export function createTaskFromChat(db: Db, text: string, projectId: string): string {
  const id = crypto.randomUUID();
  db.insert(tasks).values({ id, projectId, requestText: text, status: "talep" }).run();
  logEvent(db, id, "durum", "Request received (chat)", { role: "director", data: { to: "talep" } });
  return id;
}

const shapes = {
  durum: { proje: z.string().optional().describe("Only this project (name or short name)") },
  gorevAyrinti: { gorev: z.string().describe("Task id or its first 8 characters") },
  gorevOlustur: {
    metin: z
      .string()
      .min(3)
      .max(4000)
      .describe("Task request (in the language the Director wrote it, with its context)"),
    proje: z
      .string()
      .optional()
      .describe(
        "Project name or short name; if omitted, the selected project, otherwise the top-priority project",
      ),
  },
  gorevKomut: {
    gorev: z.string().describe("Task id or its first 8 characters"),
    komut: z.enum(["duraklat", "devam", "yonlendir", "yeniden_dene", "iptal", "geri_al"]),
    instruction: z
      .string()
      .max(4000)
      .optional()
      .describe("The Director's instruction for yonlendir"),
  },
  geriBildirim: {
    gorev: z.string().describe("Task id or its first 8 characters"),
    geri_bildirim: z
      .string()
      .min(3)
      .max(4000)
      .describe(
        "The Director's feedback, faithful to their own words and understandable on its own",
      ),
  },
  soruCevapla: {
    soru: z.string().describe("Question id or its first 8 characters"),
    cevap: z.string().min(1).max(4000),
  },
  onayGoster: { onay: z.string().describe("Approval id or its first 8 characters") },
  dosyalariGoster: { gorev: z.string().describe("Task id or its first 8 characters") },
  toplantiYap: {},
  hatirlaticiKur: {
    metin: z
      .string()
      .min(1)
      .max(1000)
      .describe("Reminder text, or the request of the task to be opened"),
    tur: z
      .enum(REMINDER_KINDS)
      .default("hatirlatma")
      .describe(
        "hatirlatma: posts a note to the chat; gorev: opens a task for the team when the time comes",
      ),
    zaman: z
      .string()
      .optional()
      .describe("One-off or first run, in Istanbul time, 'YYYY-MM-DD HH:MM'"),
    repeat: z.enum(REPEAT_RULES).default("yok"),
    gun: z
      .number()
      .int()
      .min(1)
      .max(31)
      .optional()
      .describe("For weekly, the day (1 Monday … 7 Sunday); for monthly, the day of the month"),
    hour: z.string().optional().describe("For recurring ones, the time 'HH:MM' (Istanbul)"),
    proje: z.string().optional().describe("For the gorev kind, the project name/short name"),
  },
  hatirlaticiListele: {},
  hatirlaticiKapat: {
    reminder: z.string().describe("Reminder id or its first 8 characters"),
  },
  tercihGuncelle: {
    not_ekle: z.string().min(1).max(300).optional().describe("A 'remember this' note (persistent)"),
    not_sil: z
      .string()
      .optional()
      .describe("Position (from 1) of the note to delete, or a fragment of its text"),
    sessiz_saatler: z.string().optional().describe("Hours with no notifications, e.g. 23:00-07:00"),
    toplanti_saati: z.string().optional().describe("Daily meeting time, e.g. 08:30"),
    gunluk_toplanti: z.boolean().optional().describe("Daily meeting on/off"),
    haftalik_gun: z
      .number()
      .int()
      .min(0)
      .max(7)
      .optional()
      .describe("Weekly summary day: 1 Monday … 7 Sunday; 0 off"),
    uslup: z.enum(["kisa", "normal", "ayrintili"]).optional().describe("Reply length"),
    mizah: z.number().int().min(0).max(100).optional().describe("TARS humor setting %"),
    durustluk: z.number().int().min(0).max(100).optional().describe("TARS honesty setting %"),
    guven: z
      .number()
      .int()
      .min(0)
      .max(100)
      .optional()
      .describe("Trust/autonomy %: how much it does without asking"),
    bildirim_kapat: z.array(z.enum(NOTIFICATION_KINDS)).optional(),
    bildirim_ac: z.array(z.enum(NOTIFICATION_KINDS)).optional(),
  },
  abonelikListele: {},
  abonelikKaydet: {
    ad: z.string().min(1).max(80).describe("Subscription name (e.g. Claude Max 5x)"),
    fee: z
      .number()
      .min(0)
      .describe("Fee per period (monthly amount for monthly, yearly amount for yearly)"),
    para_birimi: z.string().describe("ISO code: USD, EUR, TRY"),
    donem: z.enum(SUBSCRIPTION_PERIODS).default("aylik"),
    refresh: z
      .string()
      .nullable()
      .default(null)
      .describe("Next renewal day YYYY-MM-DD; null if unknown"),
    not: z.string().max(300).default(""),
    aktif: z.boolean().default(true).describe("false: the subscription ended/was cancelled"),
  },
};

type Args<K extends keyof typeof shapes> = z.infer<z.ZodObject<(typeof shapes)[K]>>;

/** Araç işleyicileri (testlerde doğrudan çağrılır). */
export function chatToolHandlers(ctx: ChatToolContext) {
  const { db } = ctx;
  return {
    async durum(args: Args<"durum">): Promise<ToolReply> {
      const project = args.proje ? resolveProject(db, args.proje) : undefined;
      if (args.proje && !project) return fail(`Project not found: ${args.proje}`);
      return ok(statusText(db, project?.id));
    },

    async gorevAyrinti(args: Args<"gorevAyrinti">): Promise<ToolReply> {
      const r = resolveTask(db, args.gorev);
      if (!r.ok) return fail(r.error);
      return ok(taskDetailText(db, r.row, ctx.outputsDir));
    },

    async gorevOlustur(args: Args<"gorevOlustur">): Promise<ToolReply> {
      let projectId = ctx.projectId;
      if (args.proje) {
        const p = resolveProject(db, args.proje);
        if (!p) return fail(`Project not found: ${args.proje}`);
        projectId = p.id;
      }
      if (!projectId) {
        const first = db
          .select()
          .from(projects)
          .where(eq(projects.category, "aktif"))
          .orderBy(asc(projects.priority))
          .get();
        if (!first) return fail("There is no active project.");
        projectId = first.id;
      }
      const id = createTaskFromChat(db, args.metin, projectId);
      ctx.addAction({ kind: "gorev", taskId: id });
      const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
      return ok(
        `Task opened: ${shortId(id)} (${project?.name}). The coordinator will clarify it; any questions will appear in the chat.`,
      );
    },

    async gorevKomut(args: Args<"gorevKomut">): Promise<ToolReply> {
      const r = resolveTask(db, args.gorev);
      if (!r.ok) return fail(r.error);
      const task = r.row;
      if (args.komut === "iptal") {
        ctx.addAction({ kind: "iptal_onayi", taskId: task.id });
        return ok(
          `Cancellation confirmation card shown (task ${shortId(task.id)}). The cancellation is applied when the Director presses the button on the card.`,
        );
      }
      if (args.komut === "geri_al") {
        // Geri alma ana dalı değiştirir: yalnızca teslim kartındaki "Geri al" düğmesiyle.
        const delivery = db
          .select()
          .from(approvals)
          .where(and(eq(approvals.taskId, task.id), inArray(approvals.kind, ["teslim", "kritik"])))
          .orderBy(desc(approvals.createdAt))
          .get();
        if (task.status !== "kapandi" || delivery?.status !== "onaylandi") {
          return fail("This task was not merged into the main branch; there is nothing to undo.");
        }
        ctx.addAction({ kind: "onay", approvalId: delivery.id });
        return ok(
          `Delivery card shown with its "Undo" button (task ${shortId(task.id)}). The undo is applied when the Director presses the button.`,
        );
      }
      if (args.komut === "yonlendir" && !args.instruction?.trim()) {
        return fail("yonlendir needs an instruction text.");
      }
      const pending = db
        .select({ id: taskCommands.id })
        .from(taskCommands)
        .where(and(eq(taskCommands.taskId, task.id), eq(taskCommands.status, "bekliyor")))
        .get();
      if (pending) {
        return fail("This task's previous command has not been applied yet; try again shortly.");
      }
      db.insert(taskCommands)
        .values({ taskId: task.id, kind: args.komut, text: args.instruction?.trim() || null })
        .run();
      ctx.addAction({ kind: "komut", taskId: task.id, command: args.komut });
      return ok(
        `Command queued (${args.komut}, task ${shortId(task.id)}); the coordinator applies it within ~1 s. If the task's state does not allow it, the command may be rejected; you can see the result with gorev_ayrinti.`,
      );
    },

    async geriBildirim(args: Args<"geriBildirim">): Promise<ToolReply> {
      const r = resolveTask(db, args.gorev);
      if (!r.ok) return fail(r.error);
      const task = r.row;
      if (task.status === "iptal")
        return fail("The task was cancelled; a new task must be opened.");
      if (task.status === "plan_onayi") {
        const plan = db
          .select()
          .from(approvals)
          .where(and(eq(approvals.taskId, task.id), eq(approvals.status, "bekliyor")))
          .get();
        if (plan) ctx.addAction({ kind: "onay", approvalId: plan.id });
        return ok(
          "The task is waiting for plan approval: the plan card was shown. For changes the Director uses Revise on the card.",
        );
      }
      const pending = db
        .select({ id: taskCommands.id })
        .from(taskCommands)
        .where(and(eq(taskCommands.taskId, task.id), eq(taskCommands.status, "bekliyor")))
        .get();
      if (pending) {
        return fail("This task's previous command has not been applied yet; try again shortly.");
      }
      const kind = task.status === "karar" || task.status === "kapandi" ? "revize" : "yonlendir";
      db.insert(taskCommands)
        .values({ taskId: task.id, kind, text: args.geri_bildirim.trim() })
        .run();
      db.update(tasks).set({ chatFollow: true }).where(eq(tasks.id, task.id)).run();
      ctx.addAction({ kind: "komut", taskId: task.id, command: kind });
      return ok(
        kind === "revize"
          ? `Feedback passed on (task ${shortId(task.id)}): it will be fixed in the same task, followed by quality control and the usual delivery rules. Progress will appear in the chat. If it does not fit, the command is rejected; you can see the result with gorev_ayrinti.`
          : `Feedback passed on as an instruction (task ${shortId(task.id)}); the running work continues with this instruction. Progress will appear in the chat.`,
      );
    },

    async soruCevapla(args: Args<"soruCevapla">): Promise<ToolReply> {
      const r = resolveQuestion(db, args.soru);
      if (!r.ok) return fail(r.error);
      if (r.row.status !== "bekliyor") return fail("This question has already been answered.");
      db.update(questions)
        .set({ answer: args.cevap, status: "cevaplandi", answeredAt: new Date().toISOString() })
        .where(eq(questions.id, r.row.id))
        .run();
      logEvent(db, r.row.taskId, "not", `Question answered (chat): ${args.cevap}`, {
        role: "director",
        data: { questionId: r.row.id },
      });
      ctx.addAction({ kind: "soru", questionId: r.row.id });
      return ok("Answer saved; the task continues in the next cycle.");
    },

    async dosyalariGoster(args: Args<"dosyalariGoster">): Promise<ToolReply> {
      const r = resolveTask(db, args.gorev);
      if (!r.ok) return fail(r.error);
      const files = listFiles(join(ctx.outputsDir, r.row.id));
      if (files.length === 0) {
        return ok(
          "This task has no delivery files yet (files are prepared at the delivery stage).",
        );
      }
      ctx.addAction({ kind: "dosyalar", taskId: r.row.id });
      return ok(
        `Download card shown (${files.length} files): ${files.map((f) => f.ad).join(", ")}`,
      );
    },

    async abonelikListele(): Promise<ToolReply> {
      const rows = db.select().from(subscriptions).all();
      if (rows.length === 0) return ok("There are no saved subscriptions.");
      const toplam = monthlyTotals(
        rows.map((r) => ({
          fee: r.monthlyFee,
          currency: r.currency,
          period: r.period as SubscriptionPeriod,
          active: r.active,
        })),
      );
      const lines = rows.map(
        (r) =>
          `- ${r.name}: ${r.monthlyFee} ${r.currency}/${r.period === "yillik" ? "year" : "month"}${r.renewalDate ? `, renewal ${r.renewalDate}` : ""}${r.active ? "" : " (inactive)"}${r.notes ? ` — ${r.notes}` : ""}`,
      );
      const top = Object.entries(toplam)
        .map(([c, v]) => `${v} ${c}`)
        .join(" + ");
      return ok([...lines, `Monthly total: ${top || "0"}`].join("\n"));
    },

    async abonelikKaydet(args: Args<"abonelikKaydet">): Promise<ToolReply> {
      const parsed = subscriptionInputSchema.safeParse({
        name: args.ad,
        fee: args.fee,
        currency: args.para_birimi,
        period: args.donem,
        renewalDate: args.refresh,
        notes: args.not,
      });
      if (!parsed.success) return fail(`Invalid data: ${parsed.error.issues[0]?.message ?? ""}`);
      const v = parsed.data;
      const existing = db
        .select()
        .from(subscriptions)
        .all()
        .find((s) => s.name.toLocaleLowerCase("tr") === v.name.toLocaleLowerCase("tr"));
      const values = {
        name: v.name,
        monthlyFee: v.fee,
        currency: v.currency,
        period: v.period,
        renewalDate: v.renewalDate,
        notes: v.notes,
        active: args.aktif,
      };
      if (existing) {
        db.update(subscriptions).set(values).where(eq(subscriptions.id, existing.id)).run();
        return ok(`Updated: ${v.name}.`);
      }
      db.insert(subscriptions).values(values).run();
      return ok(
        `Added: ${v.name}. It shows on the Usage page; a reminder comes 3 days before renewal.`,
      );
    },

    async tercihGuncelle(args: Args<"tercihGuncelle">): Promise<ToolReply> {
      const p = readPreferences(db);
      const next = { ...p, notes: [...p.notes], mutedNotifications: [...p.mutedNotifications] };
      if (args.not_ekle) next.notes.push(args.not_ekle.trim());
      if (args.not_sil) {
        const i = Number(args.not_sil);
        const at = Number.isInteger(i)
          ? i - 1
          : next.notes.findIndex((n) =>
              n.toLocaleLowerCase("tr").includes(args.not_sil!.toLocaleLowerCase("tr")),
            );
        if (at < 0 || at >= next.notes.length) return fail("The note to delete was not found.");
        next.notes.splice(at, 1);
      }
      if (args.sessiz_saatler !== undefined) next.quietHours = args.sessiz_saatler;
      if (args.toplanti_saati !== undefined) next.meetingTime = args.toplanti_saati;
      if (args.gunluk_toplanti !== undefined) next.dailyMeeting = args.gunluk_toplanti;
      if (args.haftalik_gun !== undefined) next.weeklyDay = args.haftalik_gun;
      if (args.uslup !== undefined) next.style = args.uslup;
      if (args.mizah !== undefined) next.humor = args.mizah;
      if (args.durustluk !== undefined) next.honesty = args.durustluk;
      if (args.guven !== undefined) next.trust = args.guven;
      for (const k of args.bildirim_kapat ?? []) {
        if (!next.mutedNotifications.includes(k)) next.mutedNotifications.push(k);
      }
      next.mutedNotifications = next.mutedNotifications.filter(
        (k) => !(args.bildirim_ac ?? []).includes(k),
      );
      const parsed = preferencesSchema.safeParse(next);
      if (!parsed.success) {
        return fail(`Invalid value: ${parsed.error.issues[0]?.path.join(".") ?? ""}`);
      }
      writePreferences(db, parsed.data);
      return ok(`Saved. Current preferences:\n${preferencesText(parsed.data)}`);
    },

    async hatirlaticiKur(args: Args<"hatirlaticiKur">): Promise<ToolReply> {
      const hour = args.hour ?? "09:00";
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) return fail("The time must be in HH:MM format.");
      let nextAt: string | null;
      try {
        nextAt = args.zaman
          ? istanbulToUtc(args.zaman)
          : nextOccurrence({ rule: args.repeat, day: args.gun ?? null, time: hour }, new Date());
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
      if (!nextAt) return fail("A time or a repeat rule is required.");
      if (Date.parse(nextAt) < Date.now() - 60_000) return fail("This time is in the past.");
      let projectId: string | null = null;
      if (args.proje) {
        const p = resolveProject(db, args.proje);
        if (!p) return fail(`Project not found: ${args.proje}`);
        projectId = p.id;
      } else if (args.tur === "gorev") {
        projectId = ctx.projectId;
      }
      const id = crypto.randomUUID();
      db.insert(reminders)
        .values({
          id,
          kind: args.tur,
          text: args.metin.trim(),
          projectId,
          nextAt,
          rule: args.repeat,
          day: args.gun ?? null,
          time: args.zaman ? args.zaman.trim().slice(-5) : hour,
        })
        .run();
      const rule = repeatText({
        rule: args.repeat,
        day: args.gun ?? null,
        time: args.zaman ? args.zaman.trim().slice(-5) : hour,
      });
      return ok(
        `Set (${shortId(id)}): ${args.tur === "gorev" ? "task" : "reminder"}, ${rule}; first: ${utcToIstanbul(nextAt)}.`,
      );
    },

    async hatirlaticiListele(): Promise<ToolReply> {
      const rows = db.select().from(reminders).where(eq(reminders.active, true)).all();
      if (rows.length === 0) return ok("There are no active reminders.");
      return ok(
        rows
          .map(
            (r) =>
              `- ${shortId(r.id)} · ${r.kind === "gorev" ? "task" : "reminder"} · ${repeatText({ rule: r.rule as RepeatRule, day: r.day, time: r.time })} · next ${utcToIstanbul(r.nextAt)} · ${r.text.slice(0, 120)}`,
          )
          .join("\n"),
      );
    },

    async hatirlaticiKapat(args: Args<"hatirlaticiKapat">): Promise<ToolReply> {
      const rows = db
        .select()
        .from(reminders)
        .where(eq(reminders.active, true))
        .all()
        .filter((r) => r.id.startsWith(args.reminder.trim()));
      if (rows.length !== 1)
        return fail(rows.length ? "The id is ambiguous." : "Reminder not found.");
      db.update(reminders).set({ active: false }).where(eq(reminders.id, rows[0]!.id)).run();
      return ok(`Closed: ${rows[0]!.text.slice(0, 80)}`);
    },

    async toplantiYap(): Promise<ToolReply> {
      if (!ctx.holdMeeting) return fail("The meeting cannot be held right now.");
      const m = await ctx.holdMeeting();
      if (!m) return fail("The meeting report could not be prepared.");
      for (const a of m.actions) ctx.addAction(a);
      return ok(
        [
          "The meeting card was added to your reply (pending questions are under the card). Do not rewrite the report; at most mention the key point in one sentence.",
          "",
          "Report:",
          m.rapor,
        ].join("\n"),
      );
    },

    async onayGoster(args: Args<"onayGoster">): Promise<ToolReply> {
      const r = resolveApproval(db, args.onay);
      if (!r.ok) return fail(r.error);
      ctx.addAction({ kind: "onay", approvalId: r.row.id });
      const state =
        r.row.status === "bekliyor" ? "awaiting a decision" : `decided: ${r.row.status}`;
      return ok(
        `Card shown (${r.row.kind}, ${state}).\n\nSummary:\n${r.row.summary.slice(0, 2500)}`,
      );
    },
  };
}

export function createChatTools(ctx: ChatToolContext): Record<string, McpServerConfig> {
  const h = chatToolHandlers(ctx);
  const tools = [
    tool(
      "durum",
      "Returns the current status: projects (including repo paths), items waiting for approval, questions waiting for an answer, open tasks, recently closed ones. Call it when asked about status or before referring to a task/approval; do not guess.",
      shapes.durum,
      h.durum,
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "gorev_ayrinti",
      "Details of a task: request, plan, progress, pending approval/question, recent events.",
      shapes.gorevAyrinti,
      h.gorevAyrinti,
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "gorev_olustur",
      "Gives the team a new task. Use it only when the Director asks for something to be done (code, document, research, analysis, design). Do not open a task for questions you can answer in the chat right away. Write the request as a single text that keeps the Director's intent and is understandable on its own. Clarification, planning and approvals continue through the usual flow.",
      shapes.gorevOlustur,
      h.gorevOlustur,
    ),
    tool(
      "gorev_komut",
      "Intervenes in a running task: duraklat, devam, yonlendir (instruction required), yeniden_dene. 'iptal' cannot be undone: only a confirmation card is shown to the Director, who cancels from the card.",
      shapes.gorevKomut,
      h.gorevKomut,
    ),
    tool(
      "gorev_geri_bildirim",
      "Passes the Director's feedback on a task ('add this too', 'this is wrong, do it like this') to the same task without opening a new one. On a running task it becomes an instruction; on a task awaiting a delivery decision or merged in the last 7 days it starts a revision in the same task (then quality control and delivery rules apply again). From then on the task's progress appears in the chat as short notices.",
      shapes.geriBildirim,
      h.geriBildirim,
    ),
    tool(
      "soru_cevapla",
      "Answers a question the tasks asked the Director. Use it only if the Director clearly gave the answer; write the answer faithful to the Director's words and do not make up answers yourself.",
      shapes.soruCevapla,
      h.soruCevapla,
    ),
    tool(
      "onay_goster",
      "Shows a pending approval (plan, delivery, limit, critical) in the chat as a decision card. The Director gives the approve, revise and reject decision on the card; you cannot decide. Use it when the Director talks about an approval or wants to decide.",
      shapes.onayGoster,
      h.onayGoster,
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "abonelik_listele",
      "Lists the saved paid subscriptions and the monthly total (by currency).",
      shapes.abonelikListele,
      h.abonelikListele,
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "abonelik_kaydet",
      "Adds a paid subscription or updates the one with the same name (fee, currency, period, renewal day, note; aktif=false if it ended/was cancelled). Use only the information the Director gave; do not make up fees or dates, ask or leave null if unknown. There is no delete; make an ended subscription inactive.",
      shapes.abonelikKaydet,
      h.abonelikKaydet,
    ),
    tool(
      "tercih_guncelle",
      "Changes the Director's persistent preferences (there is no settings screen, everything goes through here): TARS settings (humor %, honesty %, trust %), add/delete a 'remember this' note, quiet hours, daily meeting time and on/off, weekly summary day, reply style (kisa/normal/ayrintili), notification kinds that will not go to the phone (onay, soru, engel, teslim, toplanti, ilerleme, hatirlatma, kullanim). Use it only when the Director clearly asks; give only the fields that change.",
      shapes.tercihGuncelle,
      h.tercihGuncelle,
    ),
    tool(
      "hatirlatici_kur",
      "Sets up a reminder or a recurring task. 'Remind me tomorrow at 10' → tur hatirlatma, zaman (Istanbul, computed from the current time in <durum>). 'Every Monday prepare the robot arm status report' → tur gorev, tekrar haftalik, gun 1, saat. When the time comes, a reminder lands in the chat and on the phone; for the task kind a task is opened for the team.",
      shapes.hatirlaticiKur,
      h.hatirlaticiKur,
    ),
    tool(
      "hatirlatici_listele",
      "Lists the active reminders and recurring tasks.",
      shapes.hatirlaticiListele,
      h.hatirlaticiListele,
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "hatirlatici_kapat",
      "Closes a reminder or a recurring task (when the Director asks).",
      shapes.hatirlaticiKapat,
      h.hatirlaticiKapat,
    ),
    tool(
      "toplanti_yap",
      "Instant written meeting: puts finished and running work since the last meeting, items awaiting your decision, risks and a recommendation into the reply as a report card; pending questions are asked together under the card. Use it when the Director wants a combined summary, such as 'let's have a meeting', 'give a status report', 'what happened'.",
      shapes.toplantiYap,
      h.toplantiYap,
    ),
    tool(
      "dosyalari_goster",
      "Shows a task's delivery files (presentation, PDF, Word, Excel, image) in the chat as a download card. Use it when the Director asks for a file or mentions delivered files.",
      shapes.dosyalariGoster,
      h.dosyalariGoster,
      { annotations: { readOnlyHint: true } },
    ),
  ];
  return {
    [CHAT_SERVER]: rememberLocalTools(
      createSdkMcpServer({ name: CHAT_SERVER, version: "0.1.0", tools }),
      tools,
    ),
  };
}
