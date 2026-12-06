// Görev ekranı için sadeleştirme yardımcıları: kısa adım başlığı, kilometre taşı olayları.
// Teknik ayrıntı (araç çağrıları, komutlar) varsayılan gizlidir; "Teknik günlük" altında kalır.
import type { TaskEvent } from "@workspace/db";
import type { PlanStep } from "@workspace/shared";
import { taskLibText } from "./strings-lib";

/** Adım başlığı: planda `title` varsa o; yoksa açıklamanın ilk cümlesi, yol ve parantez temizlenmiş. */
export function stepTitle(step: PlanStep): string {
  if (step.title?.trim()) return step.title.trim();
  const first = step.description
    .replace(/\r?\n/g, " ")
    .split(/(?<=[^\d\s][.!?:;])\s/)[0]!
    .replace(/\([^)]*\)/g, "")
    .replace(/`[^`]*`/g, "")
    .replace(/\b[\w.-]+\/[\w./-]+\b/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s,.:;]+$/, "")
    .trim();
  return first.length > 90
    ? `${first.slice(0, 88).replace(/\s+\S*$/, "")}…`
    : first || taskLibText.step;
}

/** Direktör'ün takip etmek isteyeceği olaylar: durum geçişleri, ekip adımları, kararlar, sonuçlar. */
export function isMilestone(e: TaskEvent): boolean {
  if (e.kind === "durum") return true;
  if (e.role === "director") return true;
  if (
    e.kind === "eylem" &&
    /^(?:Adım \d+\/\d+ başladı|Kalite kontrol|Düzeltme turu|Step \d+\/\d+ started|Quality check|Fix round)/.test(
      e.message,
    )
  ) {
    return true;
  }
  // "KG sonucu" günlüğü atlanır: aynı bilgi "Kalite kontrol geçti/geçmedi" durum satırında var.
  if (
    e.kind === "log" &&
    /^(?:Adım \d+ tamamlandı|Düzeltme tamamlandı|Step \d+ completed|Fix completed)/.test(e.message)
  ) {
    return true;
  }
  return false;
}

/**
 * Kilometre taşı metnini sadeleştirir: commit/dal gibi teknik parantezler atılır, "Adım N başladı"
 * satırında ekibe verilen talimat yerine planın kısa başlığı yazılır, özetlerden ilk cümle kalır.
 */
export function milestoneText(e: TaskEvent, plan: PlanStep[] = []): string {
  const text = e.message
    .replace(/\s+/g, " ")
    .replace(/\s*\((?:[^)]*\b[0-9a-f]{7,}\b|main|origin)[^)]*\)/g, "")
    .trim();
  const started = /^(?:Adım|Step) (\d+)\/(\d+) (?:başladı|started)/.exec(text);
  if (started) {
    const step = plan.find((s) => s.step === Number(started[1]));
    return `${taskLibText.stepStarted(started[1]!, started[2]!)}${step ? `: ${stepTitle(step)}` : ""}`;
  }
  const m =
    /^(Adım \d+ tamamlandı|Düzeltme tamamlandı|Step \d+ completed|Fix completed)\s*[—:-]?\s*(.*)$/.exec(
      text,
    );
  if (!m) return text.length > 160 ? `${text.slice(0, 158)}…` : text;
  const rest = (m[2]!.split(/(?<=[.!?])\s/)[0] ?? "").replace(/^\d+[.)]\s*/, "");
  const short = rest.length > 120 ? `${rest.slice(0, 118)}…` : rest;
  // Önek koordinatörün olay metninden gelir (eski kayıtlar Türkçe, yenileri İngilizce); arayüz dilinde yeniden yazılır.
  const step = /^(?:Adım|Step) (\d+)/.exec(m[1]!);
  const prefix = step ? taskLibText.stepCompleted(step[1]!) : taskLibText.correctionCompleted;
  return short.length > 3 ? `${prefix}: ${short}` : prefix;
}

/** Ardışık aynı metinli kilometre taşlarını (ör. yönlendirmeyle yeniden başlayan adım) teke indirir. */
export function dedupeMilestones(events: TaskEvent[], plan: PlanStep[] = []): TaskEvent[] {
  const out: TaskEvent[] = [];
  for (const e of events) {
    const prev = out.at(-1);
    if (prev && milestoneText(prev, plan) === milestoneText(e, plan)) continue;
    out.push(e);
  }
  return out;
}

/** Eski teslimlerde `resultSummary` ekibin adım özetlerinin birleşimiydi ("• " ile başlar). */
export function isLegacySummary(summary: string | null | undefined): boolean {
  return !summary || summary.startsWith("• ");
}
