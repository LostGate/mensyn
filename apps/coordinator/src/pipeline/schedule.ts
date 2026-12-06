// Paralel yürütme kuralları (saf fonksiyonlar). Farklı projelerin görevleri serbestçe, aynı projenin
// görevleri yalnızca bağımsızlıkları gösterilebiliyorsa aynı anda yürür; şüphede seri.
import type { TaskSize } from "@workspace/shared";

export interface ScheduleTask {
  id: string;
  projectId: string;
  parentId: string | null;
  size: TaskSize | null;
  /** Netleştirmenin tahmin ettiği dokunulacak dosyalar; bilinmiyorsa null/boş. */
  estimatedFiles: readonly string[] | null;
}

/** Kota bu yüzdeyi aşınca paralellik yarıya, QUOTA_SERIAL'ı aşınca teke iner. */
export const QUOTA_THROTTLE = 80;
export const QUOTA_SERIAL = 90;

/** Eşzamanlı görev sınırı: yapılandırılan üst sınır, kalan kotaya göre kısılır (kanca). */
export function parallelLimit(max: number, usagePeak: number | null): number {
  if (usagePeak === null || usagePeak < QUOTA_THROTTLE) return max;
  if (usagePeak >= QUOTA_SERIAL) return 1;
  return Math.max(1, Math.floor(max / 2));
}

function normalize(p: string): string {
  return p
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

const MANIFESTS =
  /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|cargo\.(toml|lock)|go\.(mod|sum))$/;
/** Sıralı dosyalar üreten klasörler: iki görev aynı anda yazarsa numara/günlük çakışır. */
const SEQUENCED_DIR = /(^|\/)(drizzle|migrations)\//;

/** İki dosya aynı anda değiştirilirse çakışabilir mi? */
export function filesOverlap(a: string, b: string): boolean {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return true;
  if (x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)) return true;
  if (MANIFESTS.test(x) && MANIFESTS.test(y)) return true;
  return SEQUENCED_DIR.test(x) && SEQUENCED_DIR.test(y);
}

export type ParallelVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Aday görev, şu an çalışan görevlerin yanında başlayabilir mi? (Toplam sınır ayrıca denetlenir.)
 * `openIds`: kapanmamış görevlerin kimlikleri (bağımlılık denetimi için).
 */
export function canRunAlongside(
  candidate: ScheduleTask,
  running: readonly ScheduleTask[],
  opts: { selfProjectId: string | null; openIds: ReadonlySet<string> },
): ParallelVerdict {
  if (candidate.parentId && opts.openIds.has(candidate.parentId)) {
    return { ok: false, reason: "the task it depends on is not finished" };
  }
  const sameProject = running.filter((r) => r.projectId === candidate.projectId);
  if (sameProject.length === 0) return { ok: true };

  if (candidate.projectId === opts.selfProjectId) {
    return { ok: false, reason: "Mensyn's own repo runs serially" };
  }
  const files = candidate.estimatedFiles ?? [];
  if (candidate.size === "buyuk" || files.length === 0) {
    return { ok: false, reason: "independence cannot be shown" };
  }
  for (const other of sameProject) {
    const theirs = other.estimatedFiles ?? [];
    if (other.size === "buyuk" || theirs.length === 0) {
      return { ok: false, reason: "scope of the running task is unclear" };
    }
    if (other.id === candidate.parentId || other.parentId === candidate.id) {
      return { ok: false, reason: "tasks depend on each other" };
    }
    const clash = files.find((f) => theirs.some((g) => filesOverlap(f, g)));
    if (clash) return { ok: false, reason: `same files (${clash})` };
  }
  return { ok: true };
}
