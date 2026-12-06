// Eski teslimlerin özetini Direktör diliyle yeniden yazar (bir kerelik geçiş, 2026-09-26).
// Eski sürüm `resultSummary`'ye ekibin adım özetlerini "• " ile birleştirip yazıyordu; yeni sürüm
// kısa düz özet yazar. Kullanım: npm run ozet-yenile -w apps/coordinator
import { desc, eq, inArray } from "drizzle-orm";
import pino from "pino";
import { approvals, openDatabase, tasks } from "@workspace/db";
import { configureClaudeAuth } from "../claude/client";
import { loadEnv } from "../env";
import type { Context } from "../pipeline/context";
import { directorSummary } from "../pipeline/deliver";

const env = loadEnv();
configureClaudeAuth(env.CLAUDE_AUTH);
const { db, sqlite } = openDatabase({ path: env.DB_PATH });
const ctx: Context = { db, env, log: pino({ level: "warn" }) };

try {
  const rows = db
    .select()
    .from(tasks)
    .where(inArray(tasks.status, ["karar", "kapandi"]))
    .all()
    .filter((t) => t.resultSummary?.startsWith("• "));
  console.log(`${rows.length} tasks will be refreshed`);
  for (const task of rows) {
    const summaries = (task.progress?.stepResults ?? []).map((r) => r.summary);
    const out = await directorSummary(ctx, task, {
      stepSummaries: summaries,
      files: [],
      outputs: [],
    });
    const text = [out.ozet, ...out.maddeler.map((m) => `• ${m}`)].join("\n");
    db.update(tasks).set({ resultSummary: text }).where(eq(tasks.id, task.id)).run();

    const approval = db
      .select()
      .from(approvals)
      .where(eq(approvals.taskId, task.id))
      .orderBy(desc(approvals.createdAt))
      .all()
      .find((a) => a.kind === "teslim" || a.kind === "kritik");
    if (approval) {
      // Özet biçimi: başlık, [korumalı uyarısı], adım özetleri, "Değişen dosya" satırı.
      const blocks = approval.summary.split("\n\n");
      const head = blocks[0] ?? "";
      const tail = blocks.at(-1) ?? "";
      const guard = blocks.find(
        // Eski özetler Türkçe ("Korumalı çekirdek"), yenileri İngilizce ("Protected core").
        (b) => b.startsWith("Protected core") || b.startsWith("Korumalı çekirdek"),
      );
      const summary = [head, guard, text, tail].filter(Boolean).join("\n\n");
      db.update(approvals).set({ summary }).where(eq(approvals.id, approval.id)).run();
    }
    console.log(`✓ ${task.title}\n  ${out.ozet}`);
  }
} finally {
  sqlite.close();
}
