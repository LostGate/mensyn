// Teslimler görünümü için saf yardımcılar: filtre, sıralama, tarih grupları ve önizleme türü.
import type { Delivery } from "./deliveries";
import { matchesQuery } from "./deliveries-group";
import { fileType, dayKey, type FileType } from "./panel-data";

export type Sorting = "yeni" | "eski" | "ad" | "boyut";

export interface Filter {
  sorgu: string;
  proje: string | null;
  tur: FileType | null;
}

export function filter(files: Delivery[], f: Filter): Delivery[] {
  return files.filter(
    (d) =>
      (!f.proje || d.project === f.proje) &&
      (!f.tur || fileType(d.name) === f.tur) &&
      matchesQuery(d, f.sorgu),
  );
}

export function sort(files: Delivery[], s: Sorting): Delivery[] {
  const out = [...files];
  if (s === "yeni") out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  else if (s === "eski") out.sort((a, b) => a.modifiedAt.localeCompare(b.modifiedAt));
  else if (s === "ad") out.sort((a, b) => a.name.localeCompare(b.name, "tr", { numeric: true }));
  else out.sort((a, b) => b.size - a.size);
  return out;
}

export type DateGroup = "bugun" | "dun" | "hafta" | "ay" | "eski";

const DAY_MS = 86_400_000;

export function dateGroup(iso: string, now: number): DateGroup {
  const day = dayKey(iso);
  if (day === dayKey(now)) return "bugun";
  if (day === dayKey(now - DAY_MS)) return "dun";
  const diff = now - Date.parse(iso);
  if (diff < 7 * DAY_MS) return "hafta";
  if (diff < 30 * DAY_MS) return "ay";
  return "eski";
}

/** Sıralı listeyi tarih gruplarına böler (yalnızca tarih sıralamalarında anlamlı). */
export function dateGroups<T extends { modifiedAt: string }>(
  files: T[],
  now: number,
): { grup: DateGroup; files: T[] }[] {
  const out: { grup: DateGroup; files: T[] }[] = [];
  for (const f of files) {
    const g = dateGroup(f.modifiedAt, now);
    const last = out.at(-1);
    if (last?.grup === g) last.files.push(f);
    else out.push({ grup: g, files: [f] });
  }
  return out;
}

export type PreviewType =
  "gorsel" | "pdf" | "video" | "markdown" | "tablo" | "kod" | "metin" | "model" | "yok";

const CODE =
  /\.(ts|tsx|js|jsx|mjs|cjs|json|py|c|h|cpp|hpp|ino|ps1|sh|yml|yaml|toml|ini|css|html?|xml|sql|rs|go|java|kt|cs)$/i;

export function previewType(name: string): PreviewType {
  if (/\.(png|jpe?g|gif|webp)$/i.test(name)) return "gorsel";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.(mp4|webm|mov|m4v)$/i.test(name)) return "video";
  if (/\.md$/i.test(name)) return "markdown";
  if (/\.(csv|tsv)$/i.test(name)) return "tablo";
  if (CODE.test(name)) return "kod";
  if (/\.(txt|log)$/i.test(name)) return "metin";
  if (/\.(stl|glb)$/i.test(name)) return "model";
  return "yok";
}

export interface CalendarDay {
  /** Yerel gün anahtarı (YYYY-AA-GG). */
  gun: string;
  n: number;
  /** Bugünden sonraki günler (son haftanın kalanı) boş çizilir. */
  future: boolean;
}

/**
 * Katkı takvimi: son `hafta` haftanın günleri, hafta başına bir sütun (Pazartesi başlar, bugünün
 * haftası en sağda). Her gün o gün değişen dosya sayısını taşır.
 */
export function deliveryCalendar(files: Delivery[], now: number, week = 16): CalendarDay[][] {
  const count = new Map<string, number>();
  for (const f of files) {
    const k = dayKey(f.modifiedAt);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const today = dayKey(now);
  const [y, a, g] = today.split("-").map(Number) as [number, number, number];
  const todayUtc = Date.UTC(y, a - 1, g);
  const monday = todayUtc - ((new Date(todayUtc).getUTCDay() + 6) % 7) * DAY_MS;
  const start = monday - (week - 1) * 7 * DAY_MS;
  const out: CalendarDay[][] = [];
  for (let w = 0; w < week; w++) {
    const column: CalendarDay[] = [];
    for (let d = 0; d < 7; d++) {
      const t = start + (w * 7 + d) * DAY_MS;
      const day = new Date(t).toISOString().slice(0, 10);
      column.push({ gun: day, n: count.get(day) ?? 0, future: t > todayUtc });
    }
    out.push(column);
  }
  return out;
}

/** Takvim karesinin yoğunluğu: 0 boş, 1 tek dosya, 2: 2–4, 3: 5–9, 4: 10+. */
export function calendarLevel(n: number): 0 | 1 | 2 | 3 | 4 {
  return n <= 0 ? 0 : n === 1 ? 1 : n < 5 ? 2 : n < 10 ? 3 : 4;
}

/** Bu ay (yerel takvim) değişen dosya sayısı. */
export function thisMonthCount(files: Delivery[], now: number): number {
  const month = dayKey(now).slice(0, 7);
  return files.filter((f) => dayKey(f.modifiedAt).startsWith(month)).length;
}

/** Basit CSV/TSV ayrıştırıcı (tırnaklı alanlar, kaçışlı tırnak, satır içi yeni satır). */
export function parseCsv(text: string, separator?: string): string[][] {
  const sep =
    separator ??
    (text.split("\n", 1)[0]!.includes("\t")
      ? "\t"
      : text.includes(";") && !text.split("\n", 1)[0]!.includes(",")
        ? ";"
        : ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quote = false;
      else cell += c;
    } else if (c === '"') quote = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Izgara/liste klavye gezinmesi: yeni indeks (sınırlarda kalır). */
export function browse(
  index: number,
  total: number,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End",
  column: number,
): number {
  if (total === 0) return -1;
  if (index < 0) return 0;
  const d =
    key === "ArrowLeft"
      ? -1
      : key === "ArrowRight"
        ? 1
        : key === "ArrowUp"
          ? -column
          : key === "ArrowDown"
            ? column
            : 0;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  return Math.min(Math.max(index + d, 0), total - 1);
}

/**
 * Çoklu seçim: Shift ile çapadan hedefe kadarki aralık eklenir; aksi hâlde hedef tersine çevrilir.
 * `sirali` ekrandaki sıradır; çapa listede yoksa yalnızca hedef eklenir.
 */
export function changeSelection(
  selected: ReadonlySet<string>,
  ordered: readonly string[],
  anchor: string | null,
  target: string,
  interval: boolean,
): Set<string> {
  const newValue = new Set(selected);
  const a = anchor === null ? -1 : ordered.indexOf(anchor);
  const b = ordered.indexOf(target);
  if (interval && a >= 0 && b >= 0) {
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) newValue.add(ordered[i]!);
  } else if (interval) newValue.add(target);
  else if (newValue.has(target)) newValue.delete(target);
  else newValue.add(target);
  return newValue;
}

/** Silinenler listeden çıkınca seçili dosyanın yerine geçecek komşu (sonraki, yoksa önceki). */
export function selectAfterDelete(
  ordered: readonly string[],
  selected: string | null,
  deleted: ReadonlySet<string>,
): string | null {
  if (selected === null || !deleted.has(selected)) return selected;
  const i = ordered.indexOf(selected);
  for (let j = i + 1; j < ordered.length; j++) if (!deleted.has(ordered[j]!)) return ordered[j]!;
  for (let j = i - 1; j >= 0; j--) if (!deleted.has(ordered[j]!)) return ordered[j]!;
  return null;
}
