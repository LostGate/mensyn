import { withNewKeys, type KeyTable } from "./legacy-keys";
// Günlük özet + iş önerisi (2026-11-16): her gün öğlen Toplantı > Günlük özet sekmesine tek kart düşer: dün
// bitenler, kararını bekleyenler, bugün yapılabilecek 2–3 iş. İş yalnız kullanıcı "Başlat" deyince
// kuyruğa girer. Önerilerden başlayan işler haftalık kotanın en fazla ONERI_BUTCE_YUZDE'sini harcar.

/** Önerilerden başlayan işlerin haftalık kotadan alabileceği en büyük pay (yüzde puanı). */
export const SUGGESTION_BUDGET_PERCENT = 20;

/** `settings` anahtarları. */
/** Son kartlar (en yeni başta, en çok GUNLUK_OZET_KAYIT_SINIRI); sohbetten ayrı tutulur. */
export const LOG_SUMMARY_RECORD_LIMIT = 14;

export type SuggestionSize = "kucuk" | "orta" | "buyuk";
export const SIZE_LABEL: Record<SuggestionSize, string> = {
  kucuk: "Küçük",
  orta: "Orta",
  buyuk: "Büyük",
};

export interface LogSuggestion {
  id: string;
  /** Proje slug'ı (kuyruğa bu projeyle girer). */
  project: string;
  projectName: string;
  title: string;
  /** Tek satır fayda. */
  benefit: string;
  magnitude: SuggestionSize;
  /** Kuyruğa yazılacak görev metni (koordinatöre giden iş tarifi). */
  task: string;
  status: "bekliyor" | "baslatildi";
  queueNo?: number;
}

export interface LogPending {
  text: string;
  /** "Onay kartı #12" ya da proje adı. */
  source: string;
  /** Kesin kimlik (ör. "onay:12"); durum notundan çıkan maddede yok. */
  identity?: string;
}

export interface SuggestionBudget {
  /** Önerilerden başlayan işlerin bu hafta harcadığı yüzde puanı; ölçülemiyorsa null. */
  used: number | null;
  limit: number;
  full: boolean;
}

export interface LogSummary {
  /** İstanbul tarihi (YYYY-AA-GG). */
  date: string;
  finished: string[];
  pending: LogPending[];
  suggestions: LogSuggestion[];
  budget: SuggestionBudget;
  /** Özet yazılırken kullanıcının odağı (proje adı); belirsizse yok. */
  focus?: string;
  /** Yeni gün kartı geldiğinde eskisi kapanır: "Başlat" yalnız son kartta çalışır. */
  stale?: boolean;
  /** Öneri üretilemediyse kısa neden. */
  warning?: string;
}

/** Öneriden başlayan bir kuyruk işinin haftalık kullanım izi (yüzde, iş başında ve sonunda). */
export interface BudgetTask {
  queueId: string;
  start: number | null;
  end: number | null;
  /** İş bitti/takıldı/iptal: ölçü donar. */
  closed: boolean;
}

export interface BudgetStatus {
  /** Haftalık pencerenin sıfırlanma zamanı; değişince yeni hafta başlar. */
  week: string | null;
  jobs: BudgetTask[];
}

export function emptyBudget(): BudgetStatus {
  return { week: null, jobs: [] };
}

/** `settings.daily_summary_budget` / `daily_summary_cards` için eski (Türkçe) alan adları (alan 12). */
export const BUDGET_LEGACY_KEYS: KeyTable = {
  hafta: "week",
  isler: {
    to: "jobs",
    keys: { kuyrukId: "queueId", basla: "start", son: "end", kapandi: "closed" },
  },
};

export const LOG_SUMMARY_RECORD_LEGACY_KEYS: KeyTable = {
  zaman: "time",
  tur: "kind",
  metin: "text",
  ozet: {
    to: "summary",
    keys: {
      tarih: "date",
      bitenler: "finished",
      bekleyenler: { to: "pending", keys: { metin: "text", kaynak: "source", kimlik: "identity" } },
      oneriler: {
        to: "suggestions",
        keys: {
          proje: "project",
          projeAdi: "projectName",
          baslik: "title",
          fayda: "benefit",
          buyukluk: "magnitude",
          gorev: "task",
          durum: "status",
          kuyrukNo: "queueNo",
        },
      },
      butce: { to: "budget", keys: { kullanilan: "used", sinir: "limit", dolu: "full" } },
      odak: "focus",
      eski: "stale",
      uyari: "warning",
    },
  },
};

export function budgetResolve(raw: string | null | undefined): BudgetStatus {
  try {
    const v = raw ? withNewKeys<BudgetStatus>(JSON.parse(raw), BUDGET_LEGACY_KEYS) : null;
    return v && Array.isArray(v.jobs) ? { week: v.week ?? null, jobs: v.jobs } : emptyBudget();
  } catch {
    return emptyBudget();
  }
}

type LogTaskStatus = "bekliyor" | "suruyor" | "bitti" | "takildi" | "onay_bekliyor" | "iptal";

/**
 * Bütçe izini günceller. Ölçü, iş sürerken haftalık yüzdedeki artıştır: aynı anda başka iş de
 * çalışıyorsa artış ona da ait olabilir, yani sayaç fazla sayar (sınır güvenli tarafta kalır).
 * hafta: haftalık pencerenin sıfırlanma zamanı; değişirse biten işler düşer, sürenler yeniden ölçülür.
 */
export function budgetAdvance(
  d: BudgetStatus,
  week: string | null,
  percent: number | null,
  states: ReadonlyMap<string, LogTaskStatus>,
): BudgetStatus {
  let tasks = d.jobs;
  if (week && d.week && week !== d.week) {
    tasks = tasks.filter((i) => !i.closed).map((i) => ({ ...i, start: null, end: null }));
  }
  tasks = tasks.map((i) => {
    if (i.closed) return i;
    const status = states.get(i.queueId);
    if (status === undefined || status === "bekliyor") return i;
    const begin = i.start ?? (status === "suruyor" ? percent : null);
    const end = begin === null ? null : (percent ?? i.end);
    // bitti, takıldı, onay bekliyor, iptal: ölçü kapanır
    return { ...i, start: begin, end: end, closed: status !== "suruyor" };
  });
  return { week: week ?? d.week, jobs: tasks };
}

/** Önerilerden başlayan işlerin bu hafta harcadığı toplam yüzde puanı. */
export function budgetUsed(d: BudgetStatus): number {
  let t = 0;
  for (const i of d.jobs) {
    if (i.start === null) continue;
    t += Math.max(0, (i.end ?? i.start) - i.start);
  }
  return Math.round(t * 10) / 10;
}

export function budgetSummary(d: BudgetStatus, measurable: boolean): SuggestionBudget {
  const used = budgetUsed(d);
  return {
    used: measurable || used > 0 ? used : null,
    limit: SUGGESTION_BUDGET_PERCENT,
    full: used >= SUGGESTION_BUDGET_PERCENT,
  };
}

/** Kartta "Başlat"ın durumu: pasifse neden. */
export function startStatus(
  summary: LogSummary,
  suggestion: LogSuggestion,
): { aktif: boolean; neden?: string } {
  if (suggestion.status === "baslatildi")
    return {
      aktif: false,
      neden: `Kuyrukta${suggestion.queueNo ? ` (#${suggestion.queueNo})` : ""}`,
    };
  if (summary.stale) return { aktif: false, neden: "Yeni günün özeti geldi" };
  if (summary.budget.full)
    return {
      aktif: false,
      neden: `Bu haftaki öneri payı doldu (kotanın %${summary.budget.limit}'si)`,
    };
  return { aktif: true };
}

/** Günlük özet kartı (Toplantı > Günlük özet sekmesi); kimlik `gunluk-ozet-<tarih>`. */
export interface LogSummaryRecord {
  id: string;
  /** ISO zaman */
  time: string;
  kind: "gunluk_ozet";
  /** Tek satır özet (ör. "2 öneri · 1 karar bekliyor"). */
  text: string;
  summary: LogSummary;
}
