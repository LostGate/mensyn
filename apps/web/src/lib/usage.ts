// Claude Max kullanım göstergesi (salt okunur): koordinatörün yazdığı anlık görüntü + Workspace'in
// kendi çağrılarının token dökümü (`quota_usage`; claude.ai ve diğer cihazlar dahil değil).
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { projects, quotaUsage, subscriptions, tasks, readSetting } from "@workspace/db";
import {
  USAGE_POLL_KEY,
  USAGE_SNAPSHOT_KEY,
  parseUsageSnapshot,
  usageView,
  type UsagePollState,
  type UsageView,
  BACKUP_STATE_KEY,
  VOICE_CREDIT_KEY,
} from "@workspace/shared";
import type { VoiceCredit } from "@workspace/shared";
import { getDb } from "./db";
import { shortNumber, number } from "./language";

/** Ayar değeri (canlı akış imzası için de; anlık görüntü değişince değişir). */
export function usageSetting(key: string): string | undefined {
  return readSetting(getDb(), key);
}

export function getUsageView(now = Date.now()): UsageView {
  return usageView(parseUsageSnapshot(usageSetting(USAGE_SNAPSHOT_KEY)), now);
}

export function getUsagePollState(): UsagePollState | null {
  try {
    return JSON.parse(usageSetting(USAGE_POLL_KEY) ?? "null") as UsagePollState | null;
  } catch {
    return null;
  }
}

export interface UsageRow {
  id: string;
  name: string;
  tokens: number;
  calls: number;
}

export interface UsageBreakdown {
  total: number;
  byProject: (UsageRow & { color: string })[];
  topTasks: (UsageRow & { projectName: string })[];
}

/** Son `days` günde Workspace çağrılarının token dökümü (girdi + önbellek + çıktı). */
export function getUsageBreakdown(days = 7, now = Date.now()): UsageBreakdown {
  const db = getDb();
  const since = new Date(now - days * 86_400_000).toISOString();
  const tokens = sql<number>`sum(${quotaUsage.inputTokens} + ${quotaUsage.outputTokens})`;
  const calls = sql<number>`count(*)`;
  const where = and(gte(quotaUsage.at, since), isNotNull(quotaUsage.taskId));

  const byProject = db
    .select({
      id: projects.id,
      name: projects.name,
      color: projects.accentColor,
      tokens,
      calls,
    })
    .from(quotaUsage)
    .innerJoin(tasks, eq(tasks.id, quotaUsage.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(where)
    .groupBy(projects.id)
    .orderBy(desc(tokens))
    .all();

  const topTasks = db
    .select({
      id: tasks.id,
      name: sql<string>`coalesce(nullif(${tasks.title}, ''), ${tasks.requestText})`,
      projectName: projects.name,
      tokens,
      calls,
    })
    .from(quotaUsage)
    .innerJoin(tasks, eq(tasks.id, quotaUsage.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(where)
    .groupBy(tasks.id)
    .orderBy(desc(tokens))
    .limit(8)
    .all();

  return {
    total: byProject.reduce((s, p) => s + (p.tokens ?? 0), 0),
    byProject,
    topTasks,
  };
}

export interface BackupState {
  at: string;
  files: number;
  bytes: number;
  copied: number;
  errors: string[];
}

/** Büyük dosya yedeğinin son durumu (koordinatör `yedek_durum` anahtarına yazar). */
export function getBackupState(): BackupState | null {
  try {
    return JSON.parse(usageSetting(BACKUP_STATE_KEY) ?? "null") as BackupState | null;
  } catch {
    return null;
  }
}

/** Sesli modun ElevenLabs kredisi (koordinatör `ses.kredi` anahtarına yazar). */
export function getVoiceCredit(): VoiceCredit | null {
  try {
    return JSON.parse(usageSetting(VOICE_CREDIT_KEY) ?? "null") as VoiceCredit | null;
  } catch {
    return null;
  }
}

export function shortBytes(n: number): string {
  if (n >= 1024 ** 3) return `${number(n / 1024 ** 3, { maximumFractionDigits: 1 })} GB`;
  if (n >= 1024 ** 2) return `${number(Math.round(n / 1024 ** 2))} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function getSubscriptions() {
  return getDb()
    .select()
    .from(subscriptions)
    .all()
    .map((s) => ({
      id: s.id,
      name: s.name,
      fee: s.monthlyFee,
      currency: s.currency,
      period: s.period,
      renewalDate: s.renewalDate,
      notes: s.notes,
      active: s.active,
    }));
}

/** "1,2 M" / "340 B" (İngilizce "1.2M" / "340K") gibi kısa token gösterimi. */
export function shortTokens(n: number): string {
  return shortNumber(n);
}

export type UsageRange = "24s" | "7g" | "30g";
export const USAGE_RANGES: UsageRange[] = ["24s", "7g", "30g"];

export function parseRange(v: string | undefined): UsageRange {
  return USAGE_RANGES.includes(v as UsageRange) ? (v as UsageRange) : "7g";
}

const RANGE_SPEC: Record<UsageRange, { buckets: number; ms: number }> = {
  "24s": { buckets: 24, ms: 3_600_000 },
  "7g": { buckets: 7, ms: 86_400_000 },
  "30g": { buckets: 30, ms: 86_400_000 },
};

export interface SeriesProject {
  id: string;
  name: string;
  color: string;
  tokens: number;
}

export interface UsageSeries {
  range: UsageRange;
  /** Kova başlangıçları (ISO), eskiden yeniye. */
  buckets: string[];
  /** Kova başına proje token'ı: stacks[i][projectId]. */
  stacks: Record<string, number>[];
  tokensPerBucket: number[];
  callsPerBucket: number[];
  projects: SeriesProject[];
  tokens: number;
  calls: number;
  prevTokens: number;
  prevCalls: number;
}

/** Görevsiz çağrılar (koordinatör sohbeti vb.) bu kimlikle toplanır. */
export const OTHER_PROJECT = "_diger";

/**
 * Seçili aralıkta Workspace çağrılarının zaman serisi ve proje dağılımı; trend için bir önceki
 * eşit uzunluktaki dönemin toplamı. Kovalar saat (24s) ya da gün başına hizalanır.
 */
export function getUsageSeries(range: UsageRange, now = Date.now()): UsageSeries {
  const { buckets: n, ms } = RANGE_SPEC[range];
  const end = new Date(now);
  if (ms === 3_600_000) end.setMinutes(0, 0, 0);
  else end.setHours(0, 0, 0, 0);
  const firstStart = end.getTime() - (n - 1) * ms;
  const prevStart = firstStart - n * ms;

  const rows = getDb()
    .select({
      at: quotaUsage.at,
      tokens: sql<number>`${quotaUsage.inputTokens} + ${quotaUsage.outputTokens}`,
      projectId: projects.id,
      projectName: projects.name,
      color: projects.accentColor,
    })
    .from(quotaUsage)
    .leftJoin(tasks, eq(tasks.id, quotaUsage.taskId))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(gte(quotaUsage.at, new Date(prevStart).toISOString()))
    .all();

  const stacks: Record<string, number>[] = Array.from({ length: n }, () => ({}));
  const tokensPerBucket = Array<number>(n).fill(0);
  const callsPerBucket = Array<number>(n).fill(0);
  const byProject = new Map<string, SeriesProject>();
  let prevTokens = 0;
  let prevCalls = 0;

  for (const r of rows) {
    const t = Date.parse(r.at);
    const tokens = r.tokens ?? 0;
    if (t < firstStart) {
      prevTokens += tokens;
      prevCalls += 1;
      continue;
    }
    const i = Math.min(Math.floor((t - firstStart) / ms), n - 1);
    const id = r.projectId ?? OTHER_PROJECT;
    stacks[i]![id] = (stacks[i]![id] ?? 0) + tokens;
    tokensPerBucket[i] = tokensPerBucket[i]! + tokens;
    callsPerBucket[i] = callsPerBucket[i]! + 1;
    const p = byProject.get(id) ?? {
      id,
      name: r.projectName ?? "",
      color: r.color ?? "",
      tokens: 0,
    };
    p.tokens += tokens;
    byProject.set(id, p);
  }

  return {
    range,
    buckets: Array.from({ length: n }, (_, i) => new Date(firstStart + i * ms).toISOString()),
    stacks,
    tokensPerBucket,
    callsPerBucket,
    projects: [...byProject.values()].sort((a, b) => b.tokens - a.tokens),
    tokens: tokensPerBucket.reduce((s, v) => s + v, 0),
    calls: callsPerBucket.reduce((s, v) => s + v, 0),
    prevTokens,
    prevCalls,
  };
}
