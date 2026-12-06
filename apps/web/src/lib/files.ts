// Görev teslim dosyaları: koordinatör `veri/ciktilar/<görev>/` altına kopyalar; web listeler ve sunar.
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export interface TaskFile {
  /** Görev klasörüne göre yol ("/" ile). */
  ad: string;
  boyut: number;
}

const TASK_ID = /^[0-9a-f-]{36}$/;

function outputsRoot(): string {
  const db = process.env.DB_PATH;
  if (!db) throw new Error("DB_PATH is not set");
  return dataPlaceResolve(dirname(db), "ciktilar");
}

/** Görev klasörü; geçersiz kimlikte null. */
export function taskFilesDir(taskId: string): string | null {
  return TASK_ID.test(taskId) ? join(outputsRoot(), taskId) : null;
}

/** Görev klasörü içinde kalan güvenli dosya yolu; dışarı çıkan veya olmayan yolda null. */
export function resolveTaskFile(taskId: string, parts: string[]): string | null {
  const dir = taskFilesDir(taskId);
  if (!dir || parts.length === 0) return null;
  const full = resolve(dir, ...parts);
  if (!full.startsWith(resolve(dir) + sep)) return null;
  if (!existsSync(full) || !statSync(full).isFile()) return null;
  return full;
}

export function listTaskFiles(taskId: string): TaskFile[] {
  const dir = taskFilesDir(taskId);
  if (!dir || !existsSync(dir)) return [];
  const out: TaskFile[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        out.push({ ad: relative(dir, full).replace(/\\/g, "/"), boyut: statSync(full).size });
      }
    }
  };
  walk(dir);
  const depth = (f: TaskFile) => f.ad.split("/").length;
  return out.sort((a, b) => depth(a) - depth(b) || a.ad.localeCompare(b.ad, "tr"));
}
