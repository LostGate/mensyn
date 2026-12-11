// Günlük token geçmişi (saf): rol ve model başına günlük kovalar, en az 1 yıl. Claude Code oturum
// kayıtlarını 30 günde siler; silinmeden önce dosyanın günlük kovaları arşive katlanır (bir dosya
// ya canlıdır ya arşivde, iki kez sayılmaz). Kapsam: kayıtların eksiksiz olduğu bilinen gün
// aralıkları; kapsam dışındaki gün "kısmi" (yalnız silinmemiş oturumlar) ya da "veri yok"tur.
import { projectFolder, roleClass, type FileState, type Bucket, type RoleGroup } from "./scan";

/** gün (YYYY-AA-GG) → rol kimliği → model → kova. */
export type DailyData = Record<string, Record<string, Record<string, Bucket>>>;

export interface DailyArchive {
  surum: 1;
  gunler: DailyData;
  /** Arşive katlanmış oturum dosyaları (ikinci kez katlanmasın). */
  arsivlenen: string[];
  /** Kaydı eksiksiz günler: birleşik, sıralı [ilk, son] aralıkları. */
  kapsam: [string, string][];
}

/** Arşivde tutulan en uzun süre: 1 yıllık görünüm + önceki dönem karşılaştırması için pay. */
export const ARCHIVE_DAY = 800;

export function emptyArchive(): DailyArchive {
  return { surum: 1, gunler: {}, arsivlenen: [], kapsam: [] };
}

// ---- gün aritmetiği (yerel takvim, öğlen üzerinden: yaz saati kaymasından etkilenmez) ----

export function dayDate(day: string): Date {
  const [y, a, g] = day.split("-").map(Number);
  return new Date(y!, a! - 1, g!, 12);
}

export function writeDay(t: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
}

export function addDay(day: string, n: number): string {
  const t = dayDate(day);
  t.setDate(t.getDate() + n);
  return writeDay(t);
}

export function dayDifference(a: string, b: string): number {
  return Math.round((dayDate(b).getTime() - dayDate(a).getTime()) / 86_400_000);
}

// ---- toplama ----

function add(data: DailyData, day: string, role: string, model: string, k: Bucket): void {
  const roles = (data[day] ??= {});
  const models = (roles[role] ??= {});
  const existing = models[model];
  if (existing) for (let i = 0; i < 4; i++) existing[i]! += k[i]!;
  else models[model] = [...k];
}

/** Dosyanın sahibinin rolü (yardımcı ajan dosyası sahibinin rolüne yazılır). */
export function fileRole(
  path: string,
  d: FileState,
  files: ReadonlyMap<string, FileState>,
): string {
  const owner = d.ebeveyn ? files.get(d.ebeveyn) : d;
  return roleClass(owner?.ad ?? null, owner?.giris ?? d.giris, projectFolder(path)).id;
}

function addFile(data: DailyData, role: string, d: FileState): void {
  for (const [key, k] of Object.entries(d.gunler ?? {})) {
    const separator = key.indexOf("|");
    add(data, key.slice(0, separator), role, key.slice(separator + 1), k);
  }
}

/** Canlı dosyaların günlük toplamı. */
export function liveLog(
  files: ReadonlyMap<string, FileState>,
  excluded: ReadonlySet<string> = new Set(),
): DailyData {
  const data: DailyData = {};
  for (const [path, d] of files)
    if (!excluded.has(path)) addFile(data, fileRole(path, d, files), d);
  return data;
}

/**
 * Silinmek üzere olan dosyaları arşive katlar. Roller silmeden önce bütün durum haritasından
 * çözülür (yardımcı ajan ile sahibi aynı anda silinebilir).
 */
export function addToArchive(
  archive: DailyArchive,
  paths: readonly string[],
  files: ReadonlyMap<string, FileState>,
): void {
  const folded = new Set(archive.arsivlenen);
  for (const path of paths) {
    const d = files.get(path);
    if (!d || folded.has(path)) continue;
    addFile(archive.gunler, fileRole(path, d, files), d);
    folded.add(path);
    archive.arsivlenen.push(path);
  }
}

/** Arşiv + canlı veri. */
export function combinedLog(
  archive: DailyArchive,
  files: ReadonlyMap<string, FileState>,
): DailyData {
  // Arşive katlanmış ama önbellekte kalmış dosya (kayıt arasında kesinti) iki kez sayılmaz.
  const data = liveLog(files, new Set(archive.arsivlenen));
  for (const [day, roles] of Object.entries(archive.gunler))
    for (const [role, models] of Object.entries(roles))
      for (const [model, k] of Object.entries(models)) add(data, day, role, model, k);
  return data;
}

/** Kapsama [ilk, son] aralığını ekler; bitişik ve örtüşen aralıklar birleşir. */
export function addScope(archive: DailyArchive, first: string, last: string): void {
  const all = [...archive.kapsam, [first, last] as [string, string]].sort((a, b) =>
    a[0].localeCompare(b[0]),
  );
  const result: [string, string][] = [];
  for (const [a, b] of all) {
    const previous = result[result.length - 1];
    if (previous && a <= addDay(previous[1], 1)) {
      if (b > previous[1]) previous[1] = b;
    } else result.push([a, b]);
  }
  archive.kapsam = result;
}

export function inScope(scope: readonly [string, string][], day: string): boolean {
  return scope.some(([a, b]) => day >= a && day <= b);
}

/** Çok eski günleri atar (arşiv sınırsız büyümesin). */
export function pruneArchive(archive: DailyArchive, oldest: string): void {
  for (const day of Object.keys(archive.gunler)) if (day < oldest) delete archive.gunler[day];
  archive.kapsam = archive.kapsam
    .filter(([, b]) => b >= oldest)
    .map(([a, b]) => [a < oldest ? oldest : a, b] as [string, string]);
}

// ---- dönem görünümü ----

export type Period = "7g" | "30g" | "3a" | "6a" | "1y";
export const PERIODS: Period[] = ["7g", "30g", "3a", "6a", "1y"];
export type Grouping = "gun" | "hafta" | "ay";

export function resolvePeriod(v: string | undefined): Period {
  return PERIODS.includes(v as Period) ? (v as Period) : "30g";
}

const PERIOD_SETTING: Record<Period, { gruplama: Grouping; adet: number }> = {
  "7g": { gruplama: "gun", adet: 7 },
  "30g": { gruplama: "gun", adet: 30 },
  "3a": { gruplama: "hafta", adet: 13 },
  "6a": { gruplama: "hafta", adet: 26 },
  "1y": { gruplama: "ay", adet: 12 },
};

export type ScopeStatus = "tam" | "kismi" | "yok";

export interface Slice {
  /** İlk gün (dahil). */
  bas: string;
  /** Son gün (dahil; bugünü geçmez). */
  bit: string;
  /** Rol kimliği → önbellek hariç token. */
  roller: Record<string, number>;
  toplam: number;
  okuma: number;
  kapsam: ScopeStatus;
  /** Dilim bugünü içeriyor (henüz bitmedi). */
  suruyor: boolean;
}

export interface RoleTotal {
  id: string;
  grup: RoleGroup;
  toplam: number;
  giris: number;
  yazma: number;
  okuma: number;
  cikis: number;
}

export interface PeriodView {
  donem: Period;
  gruplama: Grouping;
  bas: string;
  bit: string;
  dilimler: Slice[];
  roller: RoleTotal[];
  modeller: { model: string; toplam: number }[];
  toplam: number;
  okuma: number;
  giris: number;
  yazma: number;
  cikis: number;
  /** Kaydı eksiksiz gün sayısı. */
  kapsananGun: number;
  gunSayisi: number;
  /** Kaydı eksiksiz, bitmiş günlerin ortalaması. */
  gunlukOrtalama: number | null;
  enYogun: { gun: string; toplam: number } | null;
  /** Önceki eşit uzunluktaki döneme göre değişim (%); önceki dönem eksiksiz değilse null. */
  degisim: number | null;
  /** Kaydı olan ilk gün (kısmi dahil). */
  ilkKayit: string | null;
}

function weekStart(day: string): string {
  const t = dayDate(day);
  return addDay(day, -((t.getDay() + 6) % 7));
}

function nextSlice(start: string, g: Grouping): string {
  if (g === "gun") return addDay(start, 1);
  if (g === "hafta") return addDay(start, 7);
  const t = dayDate(start);
  return writeDay(new Date(t.getFullYear(), t.getMonth() + 1, 1, 12));
}

export function roleGroup(id: string): RoleGroup {
  if (/^calisan\d+$/.test(id)) return "calisan";
  if (/^koordinator(-.+)?$/.test(id)) return "koordinator";
  if (id === "elle") return "elle";
  return "arka-plan";
}

const tokenOf = (k: Bucket) => k[0] + k[1] + k[3];

function dayTotal(data: DailyData, day: string): number {
  let s = 0;
  for (const models of Object.values(data[day] ?? {}))
    for (const k of Object.values(models)) s += tokenOf(k);
  return s;
}

function intervalTotal(data: DailyData, start: string, bit: string): number {
  let s = 0;
  for (let g = start; g <= bit; g = addDay(g, 1)) s += dayTotal(data, g);
  return s;
}

export function periodView(
  data: DailyData,
  scope: readonly [string, string][],
  period: Period,
  today: string,
): PeriodView {
  const { gruplama: grouping, adet: count } = PERIOD_SETTING[period];
  let first: string;
  if (grouping === "gun") first = addDay(today, -(count - 1));
  else if (grouping === "hafta") first = addDay(weekStart(today), -7 * (count - 1));
  else {
    const t = dayDate(today);
    first = writeDay(new Date(t.getFullYear(), t.getMonth() - (count - 1), 1, 12));
  }

  const roles = new Map<string, RoleTotal>();
  const models = new Map<string, number>();
  const slices: Slice[] = [];
  let coveredDay = 0;
  let averageTotal = 0;
  let averageDay = 0;
  let busiest: PeriodView["enYogun"] = null;

  for (let start = first; start <= today; start = nextSlice(start, grouping)) {
    const next = nextSlice(start, grouping);
    const bit = addDay(next, -1) > today ? today : addDay(next, -1);
    const slice: Slice = {
      bas: start,
      bit,
      roller: {},
      toplam: 0,
      okuma: 0,
      kapsam: "yok",
      suruyor: bit === today,
    };
    let covered = 0;
    let day = 0;
    for (let g = start; g <= bit; g = addDay(g, 1)) {
      day++;
      const full = inScope(scope, g);
      if (full) covered++;
      let gt = 0;
      for (const [role, ms] of Object.entries(data[g] ?? {})) {
        for (const [model, k] of Object.entries(ms)) {
          const t = tokenOf(k);
          gt += t;
          slice.roller[role] = (slice.roller[role] ?? 0) + t;
          slice.okuma += k[2];
          models.set(model, (models.get(model) ?? 0) + t);
          let r = roles.get(role);
          if (!r) {
            r = {
              id: role,
              grup: roleGroup(role),
              toplam: 0,
              giris: 0,
              yazma: 0,
              okuma: 0,
              cikis: 0,
            };
            roles.set(role, r);
          }
          r.toplam += t;
          r.giris += k[0];
          r.yazma += k[1];
          r.okuma += k[2];
          r.cikis += k[3];
        }
      }
      slice.toplam += gt;
      // Ortalama bitmiş ve kaydı eksiksiz günlerden (bugün sürdüğü için dışarıda).
      if (full && g !== today) {
        averageTotal += gt;
        averageDay++;
      }
      if (gt > 0 && (!busiest || gt > busiest.toplam)) busiest = { gun: g, toplam: gt };
    }
    coveredDay += covered;
    slice.kapsam = covered === day ? "tam" : covered > 0 || slice.toplam > 0 ? "kismi" : "yok";
    slices.push(slice);
  }

  const roleList = [...roles.values()].sort((a, b) => b.toplam - a.toplam);
  const collect = (f: keyof Omit<RoleTotal, "id" | "grup">) =>
    roleList.reduce((s, r) => s + r[f], 0);
  const total = collect("toplam");
  const dayCount = dayDifference(first, today) + 1;

  // Önceki dönem: aynı gün sayısı, hemen öncesi; ancak bütün günleri kapsamdaysa karşılaştırılır.
  const previousHead = addDay(first, -dayCount);
  const previousBit = addDay(first, -1);
  let previousFull = true;
  for (let g = previousHead; g <= previousBit && previousFull; g = addDay(g, 1))
    if (!inScope(scope, g)) previousFull = false;
  const previous = previousFull ? intervalTotal(data, previousHead, previousBit) : 0;

  const savedDays = Object.keys(data).filter((g) => dayTotal(data, g) > 0);

  return {
    donem: period,
    gruplama: grouping,
    bas: first,
    bit: today,
    dilimler: slices,
    roller: roleList,
    modeller: [...models]
      .filter(([, t]) => t > 0)
      .map(([model, t]) => ({ model, toplam: t }))
      .sort((a, b) => b.toplam - a.toplam),
    toplam: total,
    okuma: collect("okuma"),
    giris: collect("giris"),
    yazma: collect("yazma"),
    cikis: collect("cikis"),
    kapsananGun: coveredDay,
    gunSayisi: dayCount,
    gunlukOrtalama: averageDay > 0 ? averageTotal / averageDay : null,
    enYogun: busiest,
    degisim: previousFull && previous > 0 ? ((total - previous) / previous) * 100 : null,
    ilkKayit: savedDays.length ? savedDays.sort()[0]! : null,
  };
}
