// Teslim listesini sadeleştirir (saf; bileşen ve testler):
//   - Kopyalar: içeriği aynı dosyalar (aynı özet) tek öğede toplanır; sıralı listede ilk görülen kalır.
//   - Klasörler: bir işin birden çok dosyası (teslim kökünün altındaki aynı üst klasör) tek klasör
//     öğesi olur; klasör, en öndeki üyesinin yerinde durur. Arama ya da açık klasörde kapalıdır.
import type { Delivery } from "@/lib/deliveries";

export type Item<T extends Delivery = Delivery> =
  | { tur: "dosya"; anahtar: string; file: T; copies: T[]; modifiedAt: string }
  | {
      tur: "klasor";
      anahtar: string;
      project: string;
      projectName: string;
      accentColor: string | null;
      /** Teslim köküne göre üst klasör ("render-final"). */
      klasor: string;
      files: T[];
      modifiedAt: string;
      size: number;
    };

export const fileKey = (f: { project: string; path: string }) => `${f.project}:${f.path}`;
export const folderKey = (project: string, folder: string) => `d:${project}:${folder}`;

/** Dosyanın teslim kökü altındaki üst klasörü; kökteyse null. */
export function parentFolder(path: string): string | null {
  const i = path.indexOf("/");
  return i > 0 ? path.slice(0, i) : null;
}

/** En az bu kadar dosyası olan klasör tek öğede toplanır. */
export const FOLDER_THRESHOLD = 2;

export function edit<T extends Delivery>(
  deliveries: T[],
  option: { withFolder: boolean },
): Item<T>[] {
  // 1) Kopyalar
  const representative = new Map<string, Item<T> & { tur: "dosya" }>();
  const files: (Item<T> & { tur: "dosya" })[] = [];
  for (const f of deliveries) {
    const t = f.ozet ? representative.get(f.ozet) : undefined;
    if (t) {
      t.copies.push(f);
      continue;
    }
    const o = {
      tur: "dosya" as const,
      anahtar: fileKey(f),
      file: f,
      copies: [] as T[],
      modifiedAt: f.modifiedAt,
    };
    if (f.ozet) representative.set(f.ozet, o);
    files.push(o);
  }
  if (!option.withFolder) return files;

  // 2) Klasörler
  const members = new Map<string, (Item<T> & { tur: "dosya" })[]>();
  for (const o of files) {
    const k = parentFolder(o.file.path);
    if (!k) continue;
    const a = folderKey(o.file.project, k);
    members.set(a, [...(members.get(a) ?? []), o]);
  }
  const out: Item<T>[] = [];
  const added = new Set<string>();
  for (const o of files) {
    const k = parentFolder(o.file.path);
    const a = k ? folderKey(o.file.project, k) : null;
    const group = a ? members.get(a)! : null;
    if (!a || !k || !group || group.length < FOLDER_THRESHOLD) {
      out.push(o);
      continue;
    }
    if (added.has(a)) continue;
    added.add(a);
    const fs = group.map((g) => g.file);
    out.push({
      tur: "klasor",
      anahtar: a,
      project: o.file.project,
      projectName: o.file.projectName,
      accentColor: o.file.accentColor,
      klasor: k,
      files: fs,
      modifiedAt: fs.reduce((m, f) => (f.modifiedAt > m ? f.modifiedAt : m), fs[0]!.modifiedAt),
      size: fs.reduce((t, f) => t + f.size, 0),
    });
  }
  return out;
}

/** Arşive kalan gün (içerik tarihi + 14 gün); geçmişse 0. */
export function archiveDaysLeft(modifiedAt: string, now: number, durationDay = 14): number {
  const remaining = Date.parse(modifiedAt) + durationDay * 86_400_000 - now;
  return Math.max(0, Math.ceil(remaining / 86_400_000));
}
