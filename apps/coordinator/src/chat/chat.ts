// Sohbet servisi (ana ekran): Direktör mesajlarını tek, kalıcı konuşmada yanıtlar.
// Yanıt akıtılarak yazılır; SDK oturumu sürdürülür (bağlam büyüyünce son mesajların özetiyle yeni
// oturuma geçilir — Direktör için konuşma hep tektir). Görev döngüsünden bağımsız çalışır.
import { mkdirSync } from "node:fs";
import { asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import {
  chatMessages,
  projects,
  quotaUsage,
  type Db,
  readSetting,
  writeSetting,
} from "@workspace/db";
import { loadPrompt, renderPrompt } from "@workspace/prompts";
import {
  modelFor,
  preferencesText,
  teamPromptValues,
  type ChatAction,
  CHAT_SESSION_KEY,
} from "@workspace/shared";
import { QuotaExceededError } from "../claude/client";
import { runConversation, type ConversationOptions } from "../claude/conversation";
import type { Context } from "../pipeline/context";
import { CHAT_BUILTIN_TOOLS, createCoordinatorGate } from "./gate";
import { postNotifications } from "./notify";
import { pickText, uiLanguage } from "../ui-language";
import { briefCounts } from "./state";
import { outputsRoot } from "../outputs";
import { repoRoot } from "../env";
import { holdMeeting, writeReport } from "../meetings";
import { pushKeyPath } from "../push";
import { uploadsDir } from "@workspace/shared/uploads";
import { join } from "node:path";
import { readPreferences } from "../prefs";
import { createChatTools } from "./tools";

const SESSION_KEY = CHAT_SESSION_KEY;
/** Bu bağlam büyüklüğünü aşınca bir sonraki turda yeni oturuma geçilir. */
export const ROTATE_CONTEXT_TOKENS = 120_000;
const RECAP_MESSAGES = 24;
const FLUSH_MS = 250;
/** Kodlama işleri uzun sürebilir: Claude Code'a yakın tur sınırı. */
export const CHAT_MAX_TURNS = 200;

interface SessionState {
  sessionId: string | null;
  contextTokens: number;
}

export type ConversationRunner = typeof runConversation;

const nowIso = () => new Date().toISOString();

function readSession(db: Db): SessionState {
  const raw = readSetting(db, SESSION_KEY);
  if (raw === undefined) return { sessionId: null, contextTokens: 0 };
  try {
    return JSON.parse(raw) as SessionState;
  } catch {
    return { sessionId: null, contextTokens: 0 };
  }
}

function writeSession(db: Db, state: SessionState): void {
  const value = JSON.stringify(state);
  writeSetting(db, SESSION_KEY, value);
}

function updateMessage(db: Db, id: number, patch: Partial<typeof chatMessages.$inferInsert>): void {
  db.update(chatMessages)
    .set({ ...patch, updatedAt: nowIso() })
    .where(eq(chatMessages.id, id))
    .run();
}

/** Açılışta yarım kalan yanıtları kapatır (süreç yeniden başladı). */
export function recoverChat(db: Db): number {
  const rows = db.select().from(chatMessages).where(eq(chatMessages.status, "yaziyor")).all();
  for (const r of rows) {
    updateMessage(db, r.id, {
      status: "hata",
      content: `${r.content}\n\n_(${pickText(uiLanguage(db), {
        en: "The reply was cut off because the service restarted. You can write again.",
        tr: "Yanıt, servis yeniden başladığı için yarıda kaldı. Tekrar yazabilirsiniz.",
      })})_`.trim(),
    });
  }
  return rows.length;
}

function recapText(db: Db, beforeId: number): string {
  const rows = db
    .select()
    .from(chatMessages)
    .where(lt(chatMessages.id, beforeId))
    .orderBy(desc(chatMessages.id))
    .limit(RECAP_MESSAGES)
    .all()
    .reverse()
    .filter((m) => m.content.trim());
  if (rows.length === 0) return "";
  const who = { direktor: "Director", koordinator: "You", bildirim: "Notice" } as const;
  const body = rows
    .map((m) => `${who[m.role]}: ${m.content.replace(/\s+/g, " ").slice(0, 700)}`)
    .join("\n");
  return `<onceki_konusma>\nThe latest part of the conversation (for context; these messages were already answered):\n${body}\n</onceki_konusma>\n\n`;
}

function localTime(): string {
  return new Date().toLocaleString("en-US", {
    timeZone: "Europe/Istanbul",
    dateStyle: "full",
    timeStyle: "short",
  });
}

export class ChatService {
  private busy = false;
  private current: { messageId: number; abort: AbortController } | null = null;

  constructor(
    private readonly ctx: Context,
    private readonly run: ConversationRunner = runConversation,
  ) {}

  /** Saniyede bir: bildirimler, durdurma isteği, bekleyen mesaj varsa yanıt. */
  tick(): Promise<void> | undefined {
    const { db, log } = this.ctx;
    try {
      postNotifications(db);
    } catch (error) {
      log.error({ err: error }, "could not write chat notification");
    }
    if (this.current) {
      const row = db
        .select({ status: chatMessages.status })
        .from(chatMessages)
        .where(eq(chatMessages.id, this.current.messageId))
        .get();
      if (row?.status === "durduruldu") this.current.abort.abort();
    }
    if (this.busy) return undefined;
    const pending = db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(eq(chatMessages.status, "bekliyor"))
      .get();
    if (!pending) return undefined;
    this.busy = true;
    return this.reply()
      .catch((error: unknown) => log.error({ err: error }, "chat reply error"))
      .finally(() => {
        this.busy = false;
        this.current = null;
      });
  }

  isBusy(): boolean {
    return this.busy;
  }

  private async reply(): Promise<void> {
    const { db, env, log } = this.ctx;
    const pending = db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.status, "bekliyor"))
      .orderBy(asc(chatMessages.id))
      .all();
    if (pending.length === 0) return;
    db.update(chatMessages)
      .set({ status: "islendi", updatedAt: nowIso() })
      .where(
        inArray(
          chatMessages.id,
          pending.map((m) => m.id),
        ),
      )
      .run();

    const lastReply = db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(eq(chatMessages.role, "koordinator"))
      .orderBy(desc(chatMessages.id))
      .get();
    const notices = db
      .select()
      .from(chatMessages)
      .where(gt(chatMessages.id, lastReply?.id ?? 0))
      .all()
      .filter((m) => m.role === "bildirim");

    const inserted = db
      .insert(chatMessages)
      .values({ role: "koordinator", status: "yaziyor", content: "" })
      .returning({ id: chatMessages.id })
      .get();
    const messageId = inserted.id;
    const abort = new AbortController();
    this.current = { messageId, abort };

    const projectId = pending.at(-1)?.projectId ?? null;
    const project = projectId
      ? db.select().from(projects).where(eq(projects.id, projectId)).get()
      : undefined;

    const header = [
      `Now: ${localTime()}`,
      project ? `Director's selected project: ${project.name} (${project.slug})` : null,
      `Summary: ${briefCounts(db)}`,
      `Director preferences (follow them):\n${preferencesText(readPreferences(db))}`,
    ]
      .filter(Boolean)
      .join("\n");
    const noticeText = notices.length
      ? `\n<bildirimler>\nNotices that landed in the chat since your last reply:\n${notices
          .map((n) => `- ${n.content} ${n.actions.map(actionRef).join(" ")}`)
          .join("\n")}\n</bildirimler>`
      : "";
    const uploads = uploadsDir(env.DB_PATH);
    const directorText = pending
      .map((m) => {
        const additions = m.actions.flatMap((a) =>
          a.kind === "ek"
            ? [
                `- ${a.name} (${a.mime}, ${Math.max(1, Math.round(a.size / 1024))} KB): ${join(uploads, ...a.path.split("/"))}`,
              ]
            : [],
        );
        return additions.length
          ? `${m.content}\n\n<ekler>\nThe Director attached these files (open them with Read: images and PDFs are displayed; use the cad tool for STL/STEP/SLDPRT; if you give the team a task, write the full path in the request, the team can open it read-only):\n${additions.join("\n")}\n</ekler>`
          : m.content;
      })
      .join("\n\n");
    const turnPrompt = `<durum>\n${header}\n</durum>${noticeText}\n\nDirector:\n${directorText}`;

    let content = "";
    const actions: ChatAction[] = [];
    let dirty = false;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      flushTimer = undefined;
      if (!dirty) return;
      dirty = false;
      updateMessage(db, messageId, { content, actions: [...actions] });
    };
    // İzin kartı hemen görünmeli (Direktör'ün tıklaması bekleniyor).
    const flushNow = () => {
      dirty = true;
      if (flushTimer) clearTimeout(flushTimer);
      flush();
    };
    const schedule = () => {
      dirty = true;
      if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
    };

    // Koordinatör Claude Code gibi çalışır: çalışma alanı Workspace kökü, istem Claude Code'un
    // kendi istemi + Workspace kuralları (sohbet.md).
    const cwd = env.WORKSPACE_ROOT;
    mkdirSync(cwd, { recursive: true });
    const systemPrompt = {
      type: "preset" as const,
      preset: "claude_code" as const,
      append: renderPrompt(loadPrompt("chat"), {
        calisma_koku: env.WORKSPACE_ROOT,
        sistem_deposu: this.ctx.selfRoot ?? repoRoot,
        ...teamPromptValues(env.WORKSPACE_ROOT),
      }),
    };
    // Canlı veritabanı ve bildirim özel anahtarı sohbetten okunamaz.
    const forbidden = [
      env.DB_PATH,
      `${env.DB_PATH}-wal`,
      `${env.DB_PATH}-shm`,
      pushKeyPath(env.DB_PATH),
    ];

    const session = readSession(db);
    const rotate = !session.sessionId || session.contextTokens > ROTATE_CONTEXT_TOKENS;
    const attempt = (resume: string | null) => {
      const options: ConversationOptions = {
        systemPrompt,
        prompt: resume ? turnPrompt : recapText(db, pending[0]!.id) + turnPrompt,
        cwd,
        model: modelFor("coordinator", env),
        resume,
        mcpServers: createChatTools({
          db,
          projectId,
          outputsDir: outputsRoot(env.DB_PATH),
          holdMeeting: async () => {
            const m = await holdMeeting(this.ctx, "anlik", new Date(), writeReport, false);
            return m && { rapor: m.rapor, actions: m.actions };
          },
          addAction: (a) => {
            actions.push(a);
            schedule();
          },
        }),
        builtinTools: CHAT_BUILTIN_TOOLS,
        settingSources: ["project"],
        maxTurns: CHAT_MAX_TURNS,
        permissionGate: createCoordinatorGate({
          db,
          root: env.WORKSPACE_ROOT,
          cwd,
          forbidden,
          worktreeRoot: env.WORKTREE_DIR,
          selfRoot: this.ctx.selfRoot ?? repoRoot,
          addAction: (a) => {
            actions.push(a);
            flushNow();
          },
          trust: () => readPreferences(db).trust,
        }),
        abortController: abort,
        onText: (text) => {
          content = text;
          schedule();
        },
        onTool: (description) => {
          actions.push({ kind: "iz", text: description });
          schedule();
        },
      };
      return this.run(options);
    };

    try {
      let result;
      try {
        result = await attempt(rotate ? null : session.sessionId);
      } catch (error) {
        // Oturum sürdürülemediyse (dosya yok, bozuk) ve henüz bir şey yapılmadıysa yeni oturumla dene.
        if (rotate || abort.signal.aborted || error instanceof QuotaExceededError) throw error;
        if (content || actions.length) throw error;
        log.warn({ err: error }, "chat session could not be resumed; new session");
        result = await attempt(null);
      }
      if (flushTimer) clearTimeout(flushTimer);
      writeSession(db, { sessionId: result.sessionId, contextTokens: result.contextTokens });
      updateMessage(db, messageId, {
        status: "tamam",
        content: result.text || content || "…",
        actions,
      });
      db.insert(quotaUsage)
        .values({
          source: "claude",
          taskId: null,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          costEstimate: result.costUsd,
          note: `chat · ${result.model ?? "?"} · ${result.numTurns} turns · ${Math.round(result.durationMs / 1000)} s`,
        })
        .run();
    } catch (error) {
      if (flushTimer) clearTimeout(flushTimer);
      if (abort.signal.aborted) {
        updateMessage(db, messageId, { status: "durduruldu", content, actions });
        return;
      }
      const lang = uiLanguage(db);
      const resetAt = (error as QuotaExceededError).resetsAt?.toLocaleTimeString(
        lang === "tr" ? "tr-TR" : "en-US",
        { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" },
      );
      const errorText = (error instanceof Error ? error.message : String(error)).slice(0, 300);
      const note =
        error instanceof QuotaExceededError
          ? pickText(lang, {
              en: `Claude usage limit reached${resetAt ? `; resets around ${resetAt}` : ""}. Send your message again later.`,
              tr: `Claude kullanım limiti doldu${resetAt ? `; ${resetAt} civarında sıfırlanır` : ""}. Mesajınızı sonra tekrar gönderin.`,
            })
          : pickText(lang, {
              en: `Could not produce a reply: ${errorText}`,
              tr: `Yanıt üretilemedi: ${errorText}`,
            });
      log.error({ err: error }, "chat reply failed");
      updateMessage(db, messageId, {
        status: "hata",
        content: [content, `_${note}_`].filter(Boolean).join("\n\n"),
        actions,
      });
    }
  }
}

function actionRef(a: ChatAction): string {
  switch (a.kind) {
    case "onay":
      return `(approval ${a.approvalId.slice(0, 8)})`;
    case "soru":
      return `(question ${a.questionId.slice(0, 8)})`;
    case "gorev":
    case "komut":
    case "iptal_onayi":
    case "dosyalar":
      return `(task ${a.taskId.slice(0, 8)})`;
    default:
      return "";
  }
}
