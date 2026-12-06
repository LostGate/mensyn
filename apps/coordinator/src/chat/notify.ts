// Sohbete bildirim: yeni onay, yeni soru ve engellenen görev, kartıyla birlikte sohbete düşer.
// İlk çalıştırmada imleç yalnızca "şimdi"ye ayarlanır (eski kayıtlar sohbeti doldurmasın).
import { and, eq, gt, inArray, lte } from "drizzle-orm";
import {
  approvals,
  chatMessages,
  questions,
  taskEvents,
  tasks,
  type Db,
  readSetting,
  writeSetting,
} from "@workspace/db";
import type { ApprovalKind, ChatAction } from "@workspace/shared";
import { pickText, uiLanguage, type UiLanguage } from "../ui-language";
import { CHAT_NOTIFY_CURSOR_KEY } from "@workspace/shared";

const CURSOR_KEY = CHAT_NOTIFY_CURSOR_KEY;

const KIND_LABEL: Record<ApprovalKind, { en: string; tr: string }> = {
  plan: { en: "Plan approval", tr: "Plan onayı" },
  teslim: { en: "Delivery", tr: "Teslim" },
  sinir: { en: "Limit approval", tr: "Sınır onayı" },
  kritik: { en: "Critical change", tr: "Kritik değişiklik" },
};

function title(db: Db, taskId: string): string {
  const t = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
  return (t?.title || t?.requestText || "").replace(/\s+/g, " ").slice(0, 120);
}

function setCursor(db: Db, value: string): void {
  writeSetting(db, CURSOR_KEY, value);
}

/** Takip edilen görevin sohbete düşen olayı: adım bitişi, düzeltme bitişi, reddedilen komut. */
export function progressNote(
  message: string,
  totalSteps: number,
  lang: UiLanguage = "en",
): string | null {
  const step = /^(?:Adım|Step) (\d+) (?:tamamlandı|completed)/.exec(message);
  if (step) {
    return pickText(lang, {
      en: `${step[1]}/${totalSteps} steps done`,
      tr: `${step[1]}/${totalSteps} adım bitti`,
    });
  }
  // Eski kayıtlar Türkçe ("Düzeltme tamamlandı"), yenileri İngilizce.
  if (message.startsWith("Düzeltme tamamlandı") || message.startsWith("Fix completed")) {
    return pickText(lang, {
      en: "fix done, in quality check",
      tr: "düzeltme bitti, kalite kontrolde",
    });
  }
  const rejected = /^(?:Komut uygulanamadı|Command could not be applied) \([^)]*\): (.*)$/s.exec(
    message,
  );
  if (rejected) {
    const reason = rejected[1]!.slice(0, 160);
    return pickText(lang, {
      en: `feedback not applied: ${reason}`,
      tr: `geri bildirim uygulanamadı: ${reason}`,
    });
  }
  return null;
}

/**
 * Yeni bildirimleri sohbete yazar; yazılan bildirim sayısını döndürür. Varsayılan üst sınır 1 sn
 * geridedir: imleçle aynı milisaniyede sonradan yazılan bir kayıt atlanmasın.
 */
export function postNotifications(db: Db, now = new Date(Date.now() - 1000).toISOString()): number {
  const cursor = readSetting(db, CURSOR_KEY);
  if (!cursor) {
    setCursor(db, now);
    return 0;
  }

  const lang = uiLanguage(db);
  const notes: { content: string; actions: ChatAction[] }[] = [];
  for (const a of db
    .select()
    .from(approvals)
    .where(and(gt(approvals.createdAt, cursor), lte(approvals.createdAt, now)))
    .all()) {
    // Eski kayıtların notu Türkçe ("Otomatik teslim"), yenisi İngilizce ("Auto-delivery").
    const note = a.decisionNote ?? "";
    const auto =
      a.status === "onaylandi" &&
      (note.startsWith("Auto-delivery") || note.startsWith("Otomatik teslim"));
    notes.push({
      content: auto
        ? pickText(lang, {
            en: `Auto-delivered (QC passed): ${title(db, a.taskId)}`,
            tr: `Otomatik teslim edildi (KG geçti): ${title(db, a.taskId)}`,
          })
        : pickText(lang, {
            en: `${KIND_LABEL[a.kind].en} waiting: ${title(db, a.taskId)}`,
            tr: `${KIND_LABEL[a.kind].tr} bekliyor: ${title(db, a.taskId)}`,
          }),
      actions: [{ kind: "onay", approvalId: a.id }],
    });
  }
  for (const q of db
    .select()
    .from(questions)
    .where(and(gt(questions.createdAt, cursor), lte(questions.createdAt, now)))
    .all()) {
    notes.push({
      content: pickText(lang, {
        en: `Question: ${title(db, q.taskId)}`,
        tr: `Soru: ${title(db, q.taskId)}`,
      }),
      actions: [{ kind: "soru", questionId: q.id }],
    });
  }
  for (const e of db
    .select()
    .from(taskEvents)
    .where(and(eq(taskEvents.kind, "durum"), gt(taskEvents.at, cursor), lte(taskEvents.at, now)))
    .all()) {
    const move = (e.data ?? {}) as { from?: string; to?: string };
    if (move.to === "engellendi") {
      notes.push({
        content: pickText(lang, {
          en: `Task blocked: ${title(db, e.taskId)} — ${e.message.slice(0, 200)}`,
          tr: `Görev engellendi: ${title(db, e.taskId)} — ${e.message.slice(0, 200)}`,
        }),
        actions: [{ kind: "gorev", taskId: e.taskId }],
      });
    }
    // Ara aşamalar (plan hazır, başladı, KG) sohbete düşmez (Direktör tercihi); görev sayfasında görünür.
  }
  // İstisna: Direktör'ün sohbetten geri bildirim verdiği görevlerin kısa ilerlemesi (karşılıklı çalışma).
  for (const e of db
    .select()
    .from(taskEvents)
    .where(
      and(
        inArray(taskEvents.kind, ["log", "not"]),
        gt(taskEvents.at, cursor),
        lte(taskEvents.at, now),
      ),
    )
    .all()) {
    const task = db.select().from(tasks).where(eq(tasks.id, e.taskId)).get();
    if (!task?.chatFollow) continue;
    const text = progressNote(e.message, task.plan?.length ?? 0, lang);
    if (!text) continue;
    notes.push({
      content: `${title(db, e.taskId)} — ${text}`,
      actions: [{ kind: "gorev", taskId: e.taskId }],
    });
  }

  for (const n of notes) {
    db.insert(chatMessages)
      .values({ role: "bildirim", status: "tamam", content: n.content, actions: n.actions })
      .run();
  }
  setCursor(db, now);
  return notes.length;
}
