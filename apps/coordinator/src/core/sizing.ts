// İş boyutlaması: modelin tahmini + deterministik sinyaller → boyut ve tek satırlık gerekçe.
// Saf fonksiyonlar; veritabanına ve diske dokunmaz. Korumalı çekirdeğin parçasıdır (core/).
// İlke: şüphede daha kontrollü akış. Tek istisna: modelin "orta" dediği, tek bilinen dosyalı,
// düşük belirsizlikli iş "küçük"e iner; hızlı yolun 2. kapısı (gerçek diff) yine koruma sağlar.
import type { TaskSize, TaskStatus } from "@workspace/shared";
import { EXTERNAL_MARKERS, INSTALL_MARKERS } from "./fast-path";
import { isProtectedPath } from "./protected";

export const UNCERTAINTY_LEVELS = ["dusuk", "orta", "yuksek"] as const;
export type Uncertainty = (typeof UNCERTAINTY_LEVELS)[number];

/** Bu sayıdan çok dosya → büyük iş. */
export const BIG_FILE_COUNT = 7;
/** Benzer geçmiş iş bu süreden uzun sürdüyse boyut bir basamak artar (dakika). */
export const SLOW_HISTORY_MINUTES = 60;
/** Başlık benzerliği eşiği (kelime kümesi Jaccard). */
export const SIMILARITY_THRESHOLD = 0.5;

const ORDER: readonly TaskSize[] = ["kucuk", "orta", "buyuk"];
const rank = (s: TaskSize) => ORDER.indexOf(s);
const maxSize = (a: TaskSize, b: TaskSize): TaskSize => (rank(a) >= rank(b) ? a : b);
const bump = (s: TaskSize): TaskSize => ORDER[Math.min(rank(s) + 1, ORDER.length - 1)] ?? "buyuk";

export type Flow = "hizli" | "normal" | "planli";

export const FLOW_LABELS: Readonly<Record<Flow, string>> = {
  hizli: "fast path",
  normal: "normal flow",
  planli: "planned large task",
};

/** Boyut ve hızlı yol kararından akış. */
export function flowFor(size: TaskSize, fastPath: boolean): Flow {
  if (size === "buyuk") return "planli";
  return size === "kucuk" && fastPath ? "hizli" : "normal";
}

/** Aynı projedeki kapanmış/iptal edilmiş görev özeti (benzerlik sinyali). */
export interface HistoryTask {
  title: string;
  size: TaskSize | null;
  status: TaskStatus;
  /** Talepten kapanışa dakika; bilinmiyorsa null. */
  minutes: number | null;
  attemptCount: number;
}

export interface SizingInput {
  modelSize: TaskSize;
  request: string;
  title: string;
  summary: string | null | undefined;
  /** Netleştirmenin tahmin ettiği dokunulacak dosyalar; bilinmiyorsa null/boş. */
  files: readonly string[] | null | undefined;
  externalEffect: boolean | null | undefined;
  uncertainty: Uncertainty | null | undefined;
  isSelf: boolean;
  history: readonly HistoryTask[];
}

export interface SizingDecision {
  size: TaskSize;
  /** Tek satır, Türkçe; görev kaydına yazılır. */
  reason: string;
}

function fold(text: string): string {
  return text.replace(/[İI]/g, "i").toLowerCase().replace(/ı/g, "i");
}

function words(text: string): Set<string> {
  return new Set(fold(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []);
}

/** Başlıklar arası kelime kümesi benzerliği (0–1). */
export function titleSimilarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / (x.size + y.size - common);
}

function normalizePath(p: string): string {
  return p
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "");
}

function touchesGuarded(file: string, isSelf: boolean): boolean {
  if (isSelf && isProtectedPath(file)) return true;
  const segs = fold(file).split("/");
  const name = segs[segs.length - 1] ?? "";
  return (
    name === "claude.md" ||
    name === "plan.md" ||
    name.startsWith(".env") ||
    segs.includes(".memory") ||
    segs.includes(".hafiza") ||
    segs.includes(".git")
  );
}

/** Benzer geçmiş işler uzun sürdü ya da sorunlu bittiyse gerekçe; yoksa null. */
export function historySignal(title: string, history: readonly HistoryTask[]): string | null {
  const similar = history.filter((h) => titleSimilarity(title, h.title) >= SIMILARITY_THRESHOLD);
  if (similar.length === 0) return null;
  const slow = similar.filter((h) => (h.minutes ?? 0) > SLOW_HISTORY_MINUTES);
  const troubled = similar.filter((h) => h.status === "iptal" || h.attemptCount > 1);
  if (slow.length > 0)
    return `${slow.length} similar task(s) took longer than ${SLOW_HISTORY_MINUTES} min`;
  if (troubled.length > 0) return `${troubled.length} similar task(s) ended with trouble`;
  return null;
}

export function decideSize(input: SizingInput): SizingDecision {
  const reasons: string[] = [];
  let floor: TaskSize = "kucuk";
  const raise = (to: TaskSize, why: string) => {
    if (rank(to) > rank(floor)) floor = to;
    reasons.push(why);
  };

  const files = [...new Set((input.files ?? []).map(normalizePath).filter(Boolean))];
  if (files.length === 0) raise("orta", "files unclear");
  else if (files.length >= BIG_FILE_COUNT) raise("buyuk", `${files.length} files`);
  else if (files.length > 1) raise("orta", `${files.length} files`);
  else reasons.push("single file");

  if (files.some((f) => touchesGuarded(f, input.isSelf))) raise("orta", "protected core");

  const text = fold([input.request, input.title, input.summary ?? ""].join("\n"));
  if (input.externalEffect === true || EXTERNAL_MARKERS.test(text))
    raise("orta", "external effect");
  if (INSTALL_MARKERS.test(text)) raise("orta", "package install");

  const uncertainty = input.uncertainty ?? "orta";
  if (uncertainty === "yuksek") raise("buyuk", "high uncertainty");
  else if (uncertainty === "orta") raise("orta", "medium uncertainty");

  const hist = historySignal(input.title, input.history);

  let size = maxSize(input.modelSize, floor);
  // Dar küçültme: yalnızca model "orta" dedi ve kurallar tek başına "küçük" diyorsa.
  if (input.modelSize === "orta" && floor === "kucuk" && !hist) {
    size = "kucuk";
    reasons.push("model said orta, signals say kucuk");
  } else if (rank(input.modelSize) > rank(floor)) {
    reasons.push(`model said ${input.modelSize}`);
  }
  if (hist) {
    size = bump(size);
    reasons.push(hist);
  }

  return { size, reason: reasons.join(", ").slice(0, 200) };
}

/** Görev kaydına yazılan tek satır: "orta · normal flow — 3 files, external effect". */
export function sizeLine(size: TaskSize, fastPath: boolean, reason: string): string {
  return `${size} · ${FLOW_LABELS[flowFor(size, fastPath)]} — ${reason}`.slice(0, 300);
}
