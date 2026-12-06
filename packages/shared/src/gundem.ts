import { withNewKeys, type KeyTable } from "./legacy-keys";
// Gündem (2026-11-24): Toplantı'nın dört sekmesinin yerini alan tek sayfanın saf mantığı.
// - Konu defteri: kullanıcının "bitti" dediği ya da ertelediği maddeler; ayıklama kodda yapılır, modele bırakılmaz.
// - Odak: kullanıcının şu an neye yoğunlaştığı; sinyallerden (sohbet, iş defteri, commit, onay) kural tabanlı
//   çıkar, model çağrısı yoktur. Yanlışsa tek tıkla düzeltilir; düzeltme proje ağırlığı olarak öğrenilir.
// - Parmak izi: özet girdisi değişmediyse model çağrılmaz.

/** `settings` anahtarları. */

// ---------------------------------------------------------------- konu defteri

export const TOPIC_LIMIT = 400;
/** İki metin bu oranda ortak kök taşıyorsa aynı konudur. */
export const TOPIC_SIMILARITY = 0.6;

/** not: durum notlarından çıkan bekleyen · oneri: günlük öneri · onay: onay kartı · guncelleme: Anthropic güncellemesi. */
export type TopicType = "not" | "oneri" | "onay" | "guncelleme";
export type TopicStatus = "kapandi" | "ertelendi";

export interface TopicRecord {
  /** Kesin kimlik (ör. "onay:12"); yoksa metinden türetilir ("not:<kökler>"). */
  identity: string;
  kind: TopicType;
  status: TopicStatus;
  text: string;
  /** Proje adı ya da kaynak etiketi (gösterim için). */
  source: string;
  /** ISO: ne zaman kapatıldı/ertelendi. */
  time: string;
  /** Erteleme sonu (ISO); yalnız `ertelendi`. */
  end?: string;
}

const TR_SMALL: Record<string, string> = { İ: "i", I: "ı", Ş: "ş", Ğ: "ğ", Ü: "ü", Ö: "ö", Ç: "ç" };
const PADDING = new Set([
  "icin",
  "ile",
  "ve",
  "veya",
  "bir",
  "bu",
  "su",
  "olan",
  "olarak",
  "gibi",
  "daha",
  "sizin",
  "siz",
  "bekleniyor",
  "bekliyor",
  "gerekiyor",
  "lazim",
  "hala",
  "henuz",
]);

/** Metnin anlam taşıyan kelime kökleri (Türkçe ekler için ilk 5 harf); sıra ve tekrar önemsiz. */
export function topicRoots(text: string): string[] {
  const plain = text
    .replace(/[İIŞĞÜÖÇ]/g, (c) => TR_SMALL[c] ?? c)
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");
  const roots = new Set<string>();
  for (const k of plain.split(/[^a-z0-9]+/)) {
    if (k.length < 3 || PADDING.has(k)) continue;
    roots.add(k.slice(0, 5));
  }
  return [...roots].sort();
}

/** Jaccard benzerliği (0–1). */
export function topicSimilarity(a: string, b: string): number {
  const x = new Set(topicRoots(a));
  const y = new Set(topicRoots(b));
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const k of x) if (y.has(k)) common++;
  return common / (x.size + y.size - common);
}

/** Kesin kimliği olmayan madde için metinden kimlik. */
export function textIdentity(kind: TopicType, text: string): string {
  return `${kind}:${topicRoots(text).join("-").slice(0, 120)}`;
}

/** Kalıcı JSON'lardaki eski (Türkçe) alan adları (alan 12): okurken yeni adlara çevrilir. */
export const TOPIC_LEGACY_KEYS: KeyTable = {
  kimlik: "identity",
  tur: "kind",
  durum: "status",
  metin: "text",
  kaynak: "source",
  zaman: "time",
  bitis: "end",
};
export const FOCUS_SIGNAL_LEGACY_KEYS: KeyTable = {
  zaman: "time",
  adaylar: {
    to: "candidates",
    keys: { proje: "project", ad: "name", puan: "score", konu: "topic" },
  },
  projeler: { to: "projects", keys: { proje: "project", ad: "name" } },
};
export const FOCUS_CORRECTION_LEGACY_KEYS: KeyTable = {
  sabit: { to: "pinned", keys: { proje: "project", zaman: "time" } },
  agirlik: "weight",
};
export const SUMMARY_TRACE_LEGACY_KEYS: KeyTable = {
  tarih: "date",
  iz: "trace",
  sayi: "count",
  zaman: "time",
  odak: "focus",
  biten: "finished",
  pencere: "window",
  degisiklikYok: "noChange",
};

/** Defterden bozuk ve süresi dolmuş erteleme kayıtlarını atar. */
export function ledgerResolve(raw: string | null | undefined, now = new Date()): TopicRecord[] {
  try {
    const v: unknown = raw ? withNewKeys(JSON.parse(raw), TOPIC_LEGACY_KEYS) : [];
    if (!Array.isArray(v)) return [];
    const nowIso = now.toISOString();
    return (v as TopicRecord[]).filter(
      (k) =>
        k &&
        typeof k.identity === "string" &&
        typeof k.text === "string" &&
        (k.status === "kapandi" || (k.status === "ertelendi" && !!k.end && k.end > nowIso)),
    );
  } catch {
    return [];
  }
}

export interface TopicCandidate {
  kind: TopicType;
  text: string;
  identity?: string | undefined;
}

/** Madde defterde kapalı ya da ertelenmiş mi: kesin kimlik eşleşir, yoksa aynı türde benzer metin. */
export function topicRecordFind(
  ledger: readonly TopicRecord[],
  a: TopicCandidate,
): TopicRecord | null {
  if (a.identity) {
    const k = ledger.find((d) => d.identity === a.identity);
    if (k) return k;
  }
  // Kesin kimlikli türlerde (onay kartı, güncelleme) metin benzerliğine bakılmaz: farklı kart aynı başlığı taşıyabilir.
  if (a.kind === "onay" || a.kind === "guncelleme") return null;
  return (
    ledger.find((d) => d.kind === a.kind && topicSimilarity(d.text, a.text) >= TOPIC_SIMILARITY) ??
    null
  );
}

export function isTopicHidden(ledger: readonly TopicRecord[], a: TopicCandidate): boolean {
  return topicRecordFind(ledger, a) !== null;
}

/** Kaydı ekler (aynı kimlik varsa yerine yazar); en yeni başta, sınırda kırpılır. */
export function ledgerAdd(ledger: readonly TopicRecord[], k: TopicRecord): TopicRecord[] {
  return [k, ...ledger.filter((d) => d.identity !== k.identity)].slice(0, TOPIC_LIMIT);
}

/** Geri al: kayıt defterden çıkar, madde yeniden görünür. */
export function ledgerExtract(ledger: readonly TopicRecord[], identity: string): TopicRecord[] {
  return ledger.filter((d) => d.identity !== identity);
}

// ---------------------------------------------------------------- odak

export type FocusSignalType = "sohbet" | "is" | "onay" | "kuyruk" | "commit";

export interface FocusSignal {
  /** Proje slug'ı. */
  project: string;
  kind: FocusSignalType;
  /** ISO zaman. */
  time: string;
  /** Konu adayı (iş konusu, kart başlığı); sohbet ve commit'te boş. */
  title?: string;
}

/** Sinyal ağırlıkları: kullanıcının kendi mesajı en güçlü işaret, ekibin commit'i en zayıf. */
export const FOCUS_WEIGHT: Record<FocusSignalType, number> = {
  sohbet: 3,
  onay: 2,
  is: 1.5,
  kuyruk: 1,
  commit: 0.4,
};
/** Sinyal bu sürede yarı değerine iner. */
export const FOCUS_HALF_LIFESPAN_HOUR = 12;
export const FOCUS_WINDOW_HOUR = 72;
/** Bir türden tek projeye sayılan en çok sinyal (commit yağmuru odağı ele geçirmesin). */
const KIND_LIMIT: Record<FocusSignalType, number> = {
  sohbet: 12,
  onay: 6,
  is: 8,
  kuyruk: 6,
  commit: 10,
};
/** Konu seçerken kaynak önceliği. */
const TOPIC_PRIORITY: FocusSignalType[] = ["is", "onay", "kuyruk"];

export interface FocusCandidate {
  project: string;
  name: string;
  /** Ham puan (düzeltme ağırlığı uygulanmadan). */
  score: number;
  topic: string | null;
}

/** Koordinatörün yazdığı sinyal özeti; web düzeltmeleri bunun üstüne anında uygular. */
export interface FocusSignalSummary {
  time: string;
  candidates: FocusCandidate[];
  /** Odak olabilecek bütün projeler (kapalı, bırakılan ve raftakiler hariç). */
  projects: { project: string; name: string }[];
}

export function signalSummaryResolve(raw: string | null | undefined): FocusSignalSummary | null {
  try {
    const v = raw
      ? withNewKeys<FocusSignalSummary>(JSON.parse(raw), FOCUS_SIGNAL_LEGACY_KEYS)
      : null;
    return v && Array.isArray(v.candidates) && Array.isArray(v.projects) ? v : null;
  } catch {
    return null;
  }
}

/** Konu metnini tek kısa ifadeye indirir: yol, kod, numara ve işaret içermez (sesli modda da okunur). */
export function topicSimplify(s: string): string {
  return s
    .replace(/`[^`]*`/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^\s()]*[\\/][^\s()]*/g, " ")
    .replace(/\b[\w-]+\.(?:tsx?|jsx?|md|json|py|css|html)\b/g, " ")
    .replace(/#\d+/g, " ")
    .replace(/\b[0-9a-f]{7,40}\b/g, " ")
    .replace(/[*_~<>{}|]/g, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:·,.-]+|[\s:·,-]+$/g, "")
    .split(/(?<=[.!?])\s/)[0]!
    .slice(0, 80)
    .trim();
}

/** Sinyalleri proje başına zamanla sönen puana çevirir. */
export function focusScore(
  signals: readonly FocusSignal[],
  names: ReadonlyMap<string, string>,
  now = new Date(),
): FocusCandidate[] {
  const t = now.getTime();
  const window = FOCUS_WINDOW_HOUR * 3600_000;
  const groups = new Map<string, FocusSignal[]>();
  for (const s of signals) {
    const z = Date.parse(s.time);
    if (!names.has(s.project) || Number.isNaN(z) || z > t + 60_000 || t - z > window) continue;
    const g = groups.get(s.project) ?? [];
    g.push(s);
    groups.set(s.project, g);
  }
  const candidates: FocusCandidate[] = [];
  for (const [project, g] of groups) {
    g.sort((a, b) => (a.time < b.time ? 1 : -1));
    const counter = new Map<FocusSignalType, number>();
    let score = 0;
    for (const s of g) {
      const n = (counter.get(s.kind) ?? 0) + 1;
      counter.set(s.kind, n);
      if (n > KIND_LIMIT[s.kind]) continue;
      const hour = Math.max(0, t - Date.parse(s.time)) / 3600_000;
      score += FOCUS_WEIGHT[s.kind] * 0.5 ** (hour / FOCUS_HALF_LIFESPAN_HOUR);
    }
    let topic: string | null = null;
    for (const kind of TOPIC_PRIORITY) {
      const s = g.find((x) => x.kind === kind && x.title && topicSimplify(x.title));
      if (s?.title) {
        topic = topicSimplify(s.title);
        break;
      }
    }
    candidates.push({
      project: project,
      name: names.get(project) ?? project,
      score: Math.round(score * 1000) / 1000,
      topic: topic,
    });
  }
  return candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "tr"));
}

/** Kullanıcının düzeltmeleri: son sabitleme ve projelerin öğrenilmiş ağırlıkları. */
export interface FocusCorrection {
  /** Son elle seçim; proje null = "belirli bir odak yok". */
  pinned: { project: string | null; time: string } | null;
  /** Öğrenilmiş çarpanlar (1 = etkisiz): doğru diye seçilen proje büyür, yanlış çıkan küçülür. */
  weight: Record<string, number>;
}

export const WEIGHT_LOWER = 0.5;
export const WEIGHT_UPPER = 2;
const WEIGHT_INCREASE = 0.25;
const WEIGHT_DECREASE = 0.15;
/** Sabitleme bu süre tartışmasız geçerlidir; sonra sönen bir ek puana döner. */
export const FIXED_EXACT_HOUR = 12;
const FIXED_BONUS_SCORE = 8;
const FIXED_HALF_LIFESPAN_HOUR = 24;
/** En iyi aday bu puanın altındaysa odak "belirsiz"dir. */
export const FOCUS_THRESHOLD = 0.75;

export function emptyCorrection(): FocusCorrection {
  return { pinned: null, weight: {} };
}

export function correctionResolve(raw: string | null | undefined): FocusCorrection {
  try {
    const v = raw
      ? withNewKeys<Partial<FocusCorrection>>(JSON.parse(raw), FOCUS_CORRECTION_LEGACY_KEYS)
      : null;
    if (!v || typeof v !== "object") return emptyCorrection();
    const weight: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.weight ?? {}))
      if (typeof n === "number" && Number.isFinite(n))
        weight[k] = Math.min(WEIGHT_UPPER, Math.max(WEIGHT_LOWER, n));
    const s = v.pinned;
    const fixed =
      s && typeof s.time === "string" && (s.project === null || typeof s.project === "string")
        ? { project: s.project, time: s.time }
        : null;
    return { pinned: fixed, weight: weight };
  } catch {
    return emptyCorrection();
  }
}

export interface Focus {
  /** Odak projesi; null = belirgin odak yok. */
  project: string | null;
  name: string | null;
  topic: string | null;
  /** cikarim: sinyallerden · duzeltme: kullanıcı seçti. */
  source: "cikarim" | "duzeltme";
  /** Düzeltme listesinde gösterilecek diğer projeler (puan sırasıyla). */
  others: { project: string; name: string }[];
}

interface Scored extends FocusCandidate {
  effective: number;
}

function activeScores(summary: FocusSignalSummary | null, d: FocusCorrection, now: Date): Scored[] {
  const fixed = d.pinned;
  const age = fixed ? (now.getTime() - Date.parse(fixed.time)) / 3600_000 : Infinity;
  const suffix =
    fixed && age >= FIXED_EXACT_HOUR
      ? FIXED_BONUS_SCORE * 0.5 ** ((age - FIXED_EXACT_HOUR) / FIXED_HALF_LIFESPAN_HOUR)
      : 0;
  return (summary?.candidates ?? [])
    .map((a) => ({
      ...a,
      effective: a.score * (d.weight[a.project] ?? 1) + (fixed?.project === a.project ? suffix : 0),
    }))
    .sort((a, b) => b.effective - a.effective);
}

/**
 * Odağı hesaplar. Sabitleme ilk SABIT_KESIN_SAAT saat kesin kazanır; sonra sönen bir ek puan olur ve
 * sinyaller belirgin biçimde başka projeye kayınca odak kendiliğinden değişir.
 */
export function focusCompute(
  summary: FocusSignalSummary | null,
  d: FocusCorrection,
  names: ReadonlyMap<string, string>,
  now = new Date(),
): Focus {
  const scored = activeScores(summary, d, now);
  const fixed = d.pinned;
  const exact =
    fixed && (now.getTime() - Date.parse(fixed.time)) / 3600_000 < FIXED_EXACT_HOUR ? fixed : null;
  const other = (excluded: string | null) => {
    const ordered = scored
      .filter((p) => p.project !== excluded)
      .map((p) => ({ project: p.project, name: p.name }));
    const remaining = [...names]
      .filter(([slug]) => slug !== excluded && !ordered.some((s) => s.project === slug))
      .map(([project, name]) => ({ project: project, name: name }));
    return [...ordered, ...remaining];
  };
  if (exact) {
    if (exact.project === null || !names.has(exact.project))
      return { project: null, name: null, topic: null, source: "duzeltme", others: other(null) };
    const a = scored.find((p) => p.project === exact.project);
    return {
      project: exact.project,
      name: names.get(exact.project) ?? exact.project,
      topic: a?.topic ?? null,
      source: "duzeltme",
      others: other(exact.project),
    };
  }
  const first = scored[0];
  if (!first || first.effective < FOCUS_THRESHOLD)
    return { project: null, name: null, topic: null, source: "cikarim", others: other(null) };
  return {
    project: first.project,
    name: first.name,
    topic: first.topic,
    source: fixed?.project === first.project ? "duzeltme" : "cikarim",
    others: other(first.project),
  };
}

/**
 * Kullanıcı odağı düzeltti: seçilen proje sabitlenir ve ağırlığı artar; o an gösterilen (yanlış) projenin
 * ağırlığı azalır. Böylece aynı yanlış tahmin giderek zorlaşır.
 */
export function focusFix(
  d: FocusCorrection,
  selected: string | null,
  shown: string | null,
  now = new Date(),
): FocusCorrection {
  const weight = { ...d.weight };
  if (selected !== shown) {
    if (selected)
      weight[selected] = Math.min(WEIGHT_UPPER, (weight[selected] ?? 1) + WEIGHT_INCREASE);
    if (shown) weight[shown] = Math.max(WEIGHT_LOWER, (weight[shown] ?? 1) - WEIGHT_DECREASE);
  }
  return { pinned: { project: selected, time: now.toISOString() }, weight: weight };
}

/** Sabitlemeyi kaldırır (öğrenilmiş ağırlıklar kalır): odak yeniden sinyallerden çıkar. */
export function focusFreeRelease(d: FocusCorrection): FocusCorrection {
  return { ...d, pinned: null };
}

/** Odağın tek kısa cümlesi (ekranda ve sesli modda aynı): yol, kod ve numara içermez. */
export function focusSentence(o: Focus): string {
  if (!o.project || !o.name) return "Şu an belirgin bir odağınız yok.";
  return o.topic
    ? `Şu an ${o.name} üzerinde çalışıyorsunuz: ${o.topic}.`
    : `Şu an ${o.name} üzerinde çalışıyorsunuz.`;
}

// ---------------------------------------------------------------- değişiklik parmak izi

/** Günde en çok bu kadar özet (model çağrısı): sabah özeti + gün içinde bir tazeleme. */
export const SUMMARY_LOG_LIMIT = 2;
/** Tazeleme için son özetten bu yana geçmesi gereken süre. */
export const SUMMARY_REFRESH_INTERVAL_HOUR = 4;
/** Tazelemeyi tetikleyen yeni biten iş sayısı. */
export const SUMMARY_REFRESH_FINISHED = 5;

export interface SummaryTrace {
  /** İstanbul tarihi. */
  date: string;
  /** Son özetin girdi parmak izi. */
  trace: string;
  /** O gün yapılan model çağrısı sayısı. */
  count: number;
  /** Son çağrının zamanı (ISO). */
  time: string;
  /** Son özetteki odak projesi ve ham biten sayısı (tazeleme kararı için). */
  focus: string | null;
  finished: number;
  /** Son özetin "bitenler" penceresinin başı (ISO); gün içi tazeleme aynı pencereyi kullanır. */
  window?: string;
  /** Girdi değişmediği için özet üretilmeyen son gün. */
  noChange?: string;
}

export function summaryTraceResolve(raw: string | null | undefined): SummaryTrace | null {
  try {
    const v = raw ? withNewKeys<SummaryTrace>(JSON.parse(raw), SUMMARY_TRACE_LEGACY_KEYS) : null;
    return v && typeof v.trace === "string" && typeof v.date === "string" ? v : null;
  } catch {
    return null;
  }
}

/** Kısa, kararlı parmak izi (FNV-1a, 64 bit'e yakın iki tur); kripto amaçlı değil. */
export function fingerTrace(parts: readonly string[]): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const p of parts) {
    for (let i = 0; i < p.length; i++) {
      const c = p.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ (c + i), 0x85ebca6b) >>> 0;
    }
    a = Math.imul(a ^ 0x1f, 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export type SummaryDecision = "yaz" | "tazele" | "degisiklik-yok" | "bekle";

/**
 * Özet üretilsin mi (model çağrısı yapılsın mı):
 * - günün ilk özeti: girdi dünküyle aynıysa "degisiklik-yok" (çağrı yok), değilse "yaz";
 * - aynı gün içinde: odak değiştiyse ya da çok iş bittiyse, aralık dolduysa ve sınır aşılmadıysa "tazele".
 */
export function summaryDecision(
  previous: SummaryTrace | null,
  g: {
    date: string;
    trace: string;
    focus: string | null;
    finished: number;
    /** Ayar açık ve günün özet saati geçti. */
    zamaniGeldi: boolean;
  },
  now = new Date(),
): SummaryDecision {
  if (!previous || previous.date !== g.date) {
    if (!g.zamaniGeldi) return "bekle";
    if (previous && previous.trace === g.trace)
      return previous.noChange === g.date ? "bekle" : "degisiklik-yok";
    return "yaz";
  }
  // Bugün zaten ele alındı.
  if (previous.count >= SUMMARY_LOG_LIMIT || previous.trace === g.trace) return "bekle";
  const hour = (now.getTime() - Date.parse(previous.time)) / 3600_000;
  if (hour < SUMMARY_REFRESH_INTERVAL_HOUR) return "bekle";
  const focusChanged = g.focus !== null && g.focus !== previous.focus;
  return focusChanged || g.finished - previous.finished >= SUMMARY_REFRESH_FINISHED
    ? "tazele"
    : "bekle";
}
