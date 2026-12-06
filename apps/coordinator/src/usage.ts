// Claude Max kullanım yoklaması. Kaynak: SDK'nın deneysel `usage_EXPERIMENTAL…` yöntemi —
// Claude Code `/usage` ekranının verisi; alttaki claude.ai kullanım uç noktası belgelenmemiştir.
// Kimlik bilgisini Anthropic'in CLI'ı kendisi kullanır; bu kod token görmez. İstek yalnızca
// Anthropic'e gider; model çağrısı yapılmaz (kullanıcı mesajı gönderilmez).
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { chatMessages, type Db, readSetting, writeSetting } from "@workspace/db";
import {
  USAGE_POLL_KEY,
  USAGE_SNAPSHOT_KEY,
  USAGE_WARN_KEY_PREFIX,
  USAGE_WARN_PERCENT,
  parseUsageSnapshot,
  usagePeak,
  usageView,
  type UsagePollState,
  type UsageSnapshot,
  type UsageWindow,
} from "@workspace/shared";
import { claudeBackend } from "./claude/backend";
import { getClaudeAuthMode, sdkEnvironment } from "./claude/client";
import { fetchPlanUsageCli } from "./claude/usage-cli";
import { pickText, uiLanguage } from "./ui-language";

/** Yoklama aralığı: uç noktanın kendi hız sınırı var. */
export const USAGE_POLL_MINUTES = 1;
/** Hata geri çekilmesinin tabanı: sık yoklama, hız sınırına takılınca çabuk seyrekleşsin. */
const USAGE_BACKOFF_BASE_MINUTES = 5;
/** Hatada üstel geri çekilmenin üst sınırı. */
export const USAGE_MAX_BACKOFF_MINUTES = 30;
const FETCH_TIMEOUT_MS = 45_000;

type RawWindow = { utilization: number | null; resets_at: string | null } | null | undefined;

function toWindow(w: RawWindow): UsageWindow | null {
  return w ? { utilization: w.utilization, resetsAt: w.resets_at } : null;
}

/** Hiç mesaj üretmeyen akış girdisi: oturum açılır ama model çağrılmaz. */
function idle(signal: AbortSignal): AsyncIterable<SDKUserMessage> {
  return {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise<IteratorResult<SDKUserMessage>>((resolve) =>
          signal.addEventListener("abort", () => resolve({ done: true, value: undefined }), {
            once: true,
          }),
        ),
    }),
  };
}

/** Planın kullanım pencerelerini getirir; yöntem yoksa veya veri yoksa null. */
export async function fetchPlanUsage(cwd: string): Promise<UsageSnapshot | null> {
  if (claudeBackend("usage") === "cli") {
    // Kurulu claude kendi kimliğiyle çağırır; SDK istemci etiketi verilmez.
    const env = sdkEnvironment(getClaudeAuthMode());
    delete env.CLAUDE_AGENT_SDK_CLIENT_APP;
    return fetchPlanUsageCli(cwd, env);
  }
  const abort = new AbortController();
  const q = query({
    prompt: idle(abort.signal),
    options: {
      cwd,
      tools: [],
      settingSources: [],
      persistSession: false,
      strictMcpConfig: true,
      settings: { disableClaudeAiConnectors: true },
      env: sdkEnvironment(getClaudeAuthMode()),
      abortController: abort,
    },
  });
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
  try {
    const method = (q as unknown as Record<string, unknown>)
      .usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
    if (typeof method !== "function") return null;
    const res = (await (method as (o: { skipBehaviors: boolean }) => Promise<unknown>).call(q, {
      skipBehaviors: true,
    })) as {
      subscription_type: string | null;
      rate_limits_available: boolean;
      rate_limits: { five_hour?: RawWindow; seven_day?: RawWindow };
    };
    if (!res.rate_limits_available) return null;
    return {
      fetchedAt: new Date().toISOString(),
      subscription: res.subscription_type,
      session: toWindow(res.rate_limits.five_hour),
      week: toWindow(res.rate_limits.seven_day),
    };
  } finally {
    clearTimeout(timer);
    abort.abort();
    q.close();
  }
}

export function readSnapshot(db: Db): UsageSnapshot | null {
  return parseUsageSnapshot(readSetting(db, USAGE_SNAPSHOT_KEY));
}

/** Güncel en yüksek kullanım yüzdesi (0–100); taze veri yoksa null. Paralellik kısma kancası. */
export function currentUsagePeak(db: Db, now = Date.now()): number | null {
  return usagePeak(usageView(readSnapshot(db), now));
}

/** Eşiği aşan pencere için, pencere başına (sıfırlanma zamanına göre) tek sohbet bildirimi. */
export function postUsageWarnings(db: Db, snapshot: UsageSnapshot): number {
  let posted = 0;
  const lang = uiLanguage(db);
  const labels = {
    session: pickText(lang, { en: "5-hour session", tr: "5 saatlik oturum" }),
    week: pickText(lang, { en: "weekly limit", tr: "haftalık sınır" }),
  } as const;
  for (const key of ["session", "week"] as const) {
    const w = snapshot[key];
    if (!w || w.utilization === null || w.utilization < USAGE_WARN_PERCENT) continue;
    const marker = w.resetsAt ?? "bilinmiyor";
    if (readSetting(db, USAGE_WARN_KEY_PREFIX + key) === marker) continue;
    const reset = w.resetsAt
      ? new Date(w.resetsAt).toLocaleString(lang === "tr" ? "tr-TR" : "en-US", {
          weekday: key === "week" ? "long" : undefined,
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
    db.insert(chatMessages)
      .values({
        role: "bildirim",
        status: "tamam",
        content: pickText(lang, {
          en: `Claude usage: ${labels[key]} ${Math.round(w.utilization)}%${reset ? ` · resets ${reset}` : ""}`,
          tr: `Claude kullanımı: ${labels[key]} %${Math.round(w.utilization)}${reset ? ` · sıfırlanma ${reset}` : ""}`,
        }),
        actions: [],
      })
      .run();
    writeSetting(db, USAGE_WARN_KEY_PREFIX + key, marker);
    posted++;
  }
  return posted;
}

/** Olay sonrası (ajan turu bitti) yoklamayı öne çeker; son denemeden en az bu kadar geçmiş olmalı. */
export const USAGE_EVENT_MIN_GAP_MS = 30_000;

/**
 * Ajan turu bitince kullanım tazelensin: sıradaki yoklamayı (en erken son denemeden
 * USAGE_EVENT_MIN_GAP_MS sonra) öne çeker. Hata geri çekilmesindeyken dokunmaz (hız sınırı).
 */
export function usageRefreshSoon(db: Db, now = new Date()): boolean {
  let state: UsagePollState | null = null;
  try {
    state = JSON.parse(readSetting(db, USAGE_POLL_KEY) ?? "null") as UsagePollState | null;
  } catch {
    return false;
  }
  if (!state || state.failures > 0) return false;
  const earliest = Math.max(
    Date.parse(state.lastAttemptAt) + USAGE_EVENT_MIN_GAP_MS,
    now.getTime(),
  );
  if (!(earliest < Date.parse(state.nextAttemptAt))) return false;
  writeSetting(
    db,
    USAGE_POLL_KEY,
    JSON.stringify({ ...state, nextAttemptAt: new Date(earliest).toISOString() }),
  );
  return true;
}

/** Yoklama zamanı geldiyse kullanım verisini tazeler; hatada geri çekilir. Asla fırlatmaz. */
export async function refreshUsageIfDue(
  db: Db,
  cwd: string,
  fetcher: (cwd: string) => Promise<UsageSnapshot | null> = fetchPlanUsage,
  now = new Date(),
): Promise<"atlandi" | "guncellendi" | "veri_yok" | "hata"> {
  let state: UsagePollState | null = null;
  try {
    state = JSON.parse(readSetting(db, USAGE_POLL_KEY) ?? "null") as UsagePollState | null;
  } catch {
    state = null;
  }
  if (state && Date.parse(state.nextAttemptAt) > now.getTime()) return "atlandi";

  const failures = state?.failures ?? 0;
  const save = (next: UsagePollState) => writeSetting(db, USAGE_POLL_KEY, JSON.stringify(next));
  const after = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
  try {
    const snapshot = await fetcher(cwd);
    save({
      lastAttemptAt: now.toISOString(),
      nextAttemptAt: after(USAGE_POLL_MINUTES),
      failures: 0,
      lastError: snapshot ? null : "Plan usage data could not be read",
    });
    if (!snapshot) return "veri_yok";
    writeSetting(db, USAGE_SNAPSHOT_KEY, JSON.stringify(snapshot));
    postUsageWarnings(db, snapshot);
    return "guncellendi";
  } catch (error) {
    const backoff = Math.min(
      USAGE_BACKOFF_BASE_MINUTES * 2 ** (failures + 1),
      USAGE_MAX_BACKOFF_MINUTES,
    );
    save({
      lastAttemptAt: now.toISOString(),
      nextAttemptAt: after(backoff),
      failures: failures + 1,
      lastError: (error instanceof Error ? error.message : String(error)).slice(0, 300),
    });
    return "hata";
  }
}
