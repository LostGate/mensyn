// Teslim arşivi (kullanıcı kararı, 2026-11-25): Teslimler ekranı yalnız güncel işi göstersin.
//   - İçeriği 14 günden uzun süredir değişmeyen teslim dosyası `veri\arsiv\teslim\` altına taşınır;
//     özgün yer klasör yapısıyla korunur (`projeler\<proje>\teslim\a\b.pdf` → `arsiv\teslim\projeler\<proje>\a\b.pdf`,
//     `veri\ciktilar\x\y.png` → `arsiv\teslim\ciktilar\x\y.png`). Silinmez; kayıt `kayit.json`, günlük `gunluk.jsonl`.
//   - Arşivde 1 yılı dolduran dosya Geri Dönüşüm Kutusu'na gider (kalıcı silme yok).
//   - Taşınmayanlar: "Sakla" işaretli dosyalar, açık onay kartının önizlemesi (dosya ya da klasör içi),
//     git'te izlenen dosyalar (çalışma kopyası kirlenmesin), geri getirildikten sonra 14 gün dolmayanlar.
//   - Başka yerden verilmiş eski bağlantılar kırılmaz: dosya yolu çözülemezse arşivdeki karşılığına yönlenir.
//   - İlk açılışta yalnız kuru çalıştırma: `ayar.json` içinde `etkin: true` olmadan hiçbir şey taşınmaz.
import { dataPlaceResolve } from "./yerlesim.mjs";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { backToReturnSend } from "./geri-donusum";
import { type RecordInput, recordRead } from "./teslim-kaydi";
import {
  type Delivery,
  type DeliveryRoot,
  GENERAL_KEY,
  deliveryDir,
  listDeliveries,
  resolveDelivery,
} from "./teslimler";

const DAY = 24 * 60 * 60_000;
export const ARCHIVE_DURATION_MS = 14 * DAY;
export const BACK_RETURN_DURATION_MS = 365 * DAY;

export interface ArchiveInput {
  project: string;
  projectName: string;
  accentColor: string | null;
  /** Teslim klasörüne göre özgün yol ("/" ile). */
  path: string;
  name: string;
  size: number;
  /** İçeriğin son değiştiği zaman (ISO). */
  modifiedAt: string;
  /** Arşive taşındığı zaman (ISO); 1 yıl bu tarihten sayılır. */
  arsivlendi: string;
  /** Mutlak yollar: özgün yer ve arşivdeki yer. */
  kaynak: string;
  hedef: string;
  /** Teslim içerik kaydı (geri getirilince aynen geri yazılır, "yeni" sayılmaz). */
  icerik?: RecordInput;
}

interface ArchiveRecord {
  girdiler: ArchiveInput[];
  /** Geri getirilen dosyalar: anahtar → zaman; bu tarihten 14 gün geçmeden yeniden arşivlenmez. */
  geriGetirildi: Record<string, string>;
}

export interface ArchiveEnvironment {
  /** <kök> */
  workspaceRoot: string;
  /** <kök>\veri */
  veri: string;
  roots: DeliveryRoot[];
  /** Teslim içerik kaydı (`veri\teslim-kaydi.json`); yoksa disk tarihi kullanılır. */
  icerikKaydi?: string | null;
}

export const keyOf = (f: { project: string; path: string }) => `${f.project}/${f.path}`;

export function archiveRoot(data: string): string {
  // arsiv\teslim · archive\teslim (yeni ad): diskte hangisi varsa
  return join(dataPlaceResolve(data, "arsiv"), "teslim");
}

const archiveFiles = (data: string) => {
  const root = archiveRoot(data);
  return {
    kok: root,
    kayit: join(root, "kayit.json"),
    sakla: join(root, "sakla.json"),
    ayar: join(root, "ayar.json"),
    gunluk: join(root, "gunluk.jsonl"),
  };
};

function jsonRead<T>(path: string, defaultValue: T): T {
  try {
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function jsonWrite(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(data, null, 1));
  renameSync(temporary, path);
}

function archiveRecordRead(data: string): ArchiveRecord {
  const k = jsonRead<Partial<ArchiveRecord>>(archiveFiles(data).kayit, {});
  return {
    girdiler: Array.isArray(k.girdiler) ? k.girdiler : [],
    geriGetirildi: k.geriGetirildi && typeof k.geriGetirildi === "object" ? k.geriGetirildi : {},
  };
}

function toLogWrite(data: string, event: Record<string, unknown>): void {
  const g = archiveFiles(data).gunluk;
  mkdirSync(dirname(g), { recursive: true });
  appendFileSync(g, `${JSON.stringify({ zaman: new Date().toISOString(), ...event })}\n`);
}

/** Gerçek taşıma açık mı? İlk kurulumda kapalı: yalnız kuru çalıştırma listesi üretilir. */
export function isArchiveActive(data: string): boolean {
  return jsonRead<{ etkin?: boolean }>(archiveFiles(data).ayar, {}).etkin === true;
}

export function archiveActivate(data: string, active: boolean): void {
  jsonWrite(archiveFiles(data).ayar, { etkin: active, degisti: new Date().toISOString() });
}

export function stored(data: string): Set<string> {
  const s = jsonRead<unknown>(archiveFiles(data).sakla, []);
  return new Set(Array.isArray(s) ? s.filter((x): x is string => typeof x === "string") : []);
}

/** "Sakla" işareti: işaretli dosya arşivlenmez. */
export function keepAdjust(data: string, key: string, keep: boolean): void {
  const s = stored(data);
  if (keep) s.add(key);
  else s.delete(key);
  jsonWrite(archiveFiles(data).sakla, [...s].sort());
}

/** Teslim kökü + göreli yol → arşivdeki mutlak yer (özgün klasör yapısı korunur). */
export function archivePlace(
  environment: ArchiveEnvironment,
  root: DeliveryRoot,
  path: string,
): string {
  const archiveDir = archiveRoot(environment.veri);
  let base: string;
  if (root.key === GENERAL_KEY) base = basename(dataPlaceResolve(environment.veri, "ciktilar"));
  else {
    const r = relative(resolve(environment.workspaceRoot), resolve(root.repoPath));
    base = !r || r.startsWith("..") || isAbsolute(r) ? join("diger", root.key) : r;
  }
  return join(archiveDir, base, ...path.split("/"));
}

/** Teslim kökleri içinde git'in izlediği dosyalar (küçük harf mutlak yol). Taşınırsa depo kirlenir. */
export function gitTracked(roots: DeliveryRoot[]): Set<string> {
  const out = new Set<string>();
  for (const r of roots) {
    if (r.key === GENERAL_KEY || !existsSync(join(r.repoPath, ".git"))) continue;
    try {
      const output = execFileSync(
        "git",
        ["-C", r.repoPath, "ls-files", "-z", "--", deliveryDir(r)],
        {
          encoding: "utf8",
          windowsHide: true,
          timeout: 15_000,
        },
      );
      for (const y of output.split("\0").filter(Boolean))
        out.add(resolve(r.repoPath, y).toLowerCase());
    } catch {
      // git yoksa ya da depo değilse: izlenen yok sayılır
    }
  }
  return out;
}

export type SkippingReason = "sakla" | "onay-karti" | "git" | "geri-getirildi";

export interface ArchivePlan {
  tasinacak: (Delivery & { kaynak: string })[];
  atlanan: (Delivery & { sebep: SkippingReason })[];
}

/** Hangi dosyalar arşive gider? (Yan etkisiz; kuru çalıştırma ve testler bunu kullanır.) */
export function archivePlan(
  environment: ArchiveEnvironment,
  files: Delivery[],
  option: {
    simdi: Date;
    sakla: Set<string>;
    /** Açık onay kartlarının önizleme yolları (dosya ya da klasör). */
    korunan: string[];
    izlenen: Set<string>;
    geriGetirildi: Record<string, string>;
  },
): ArchivePlan {
  const limit = option.simdi.getTime() - ARCHIVE_DURATION_MS;
  const protectedValue = option.korunan.map((y) => resolve(y).toLowerCase());
  const isProtected = (full: string) =>
    protectedValue.some((k) => full === k || full.startsWith(k.endsWith(sep) ? k : k + sep));
  const plan: ArchivePlan = { tasinacak: [], atlanan: [] };
  for (const f of files) {
    if (Date.parse(f.modifiedAt) > limit) continue;
    const key = keyOf(f);
    const source = resolveDelivery(environment.roots, f.project, f.path.split("/"));
    if (!source) continue;
    const full = resolve(source).toLowerCase();
    const back = option.geriGetirildi[key];
    let reason: SkippingReason | null = null;
    if (option.sakla.has(key)) reason = "sakla";
    else if (isProtected(full)) reason = "onay-karti";
    else if (option.izlenen.has(full)) reason = "git";
    else if (back && Date.parse(back) > limit) reason = "geri-getirildi";
    if (reason) plan.atlanan.push({ ...f, sebep: reason });
    else plan.tasinacak.push({ ...f, kaynak: source });
  }
  return plan;
}

/** Aynı birimde rename; olmazsa kopyala + tarih koru + sil. */
function move(source: string, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  try {
    renameSync(source, target);
  } catch {
    const st = statSync(source);
    copyFileSync(source, target);
    utimesSync(target, st.atime, st.mtime);
    unlinkSync(source);
  }
}

/** Hedef doluysa "ad (2).ext" gibi boş bir ad bulur. */
function emptyName(path: string): string {
  if (!existsSync(path)) return path;
  const ext = extname(path);
  const body = path.slice(0, path.length - ext.length);
  for (let i = 2; ; i++) {
    const candidate = `${body} (${i})${ext}`;
    if (!existsSync(candidate)) return candidate;
  }
}

/** Taşınan dosyadan sonra boş kalan üst klasörleri `kok`e kadar kaldırır (yalnız boş olanları). */
function emptyFoldersRemove(start: string, root: string): void {
  const k = resolve(root).toLowerCase();
  let d = resolve(start);
  while (d.toLowerCase().startsWith(k + sep)) {
    try {
      if (readdirSync(d).length > 0) return;
      rmdirSync(d);
    } catch {
      return;
    }
    d = dirname(d);
  }
}

export interface ArchiveResult {
  kuru: boolean;
  tasinan: ArchiveInput[];
  atlanan: ArchivePlan["atlanan"];
  geriDonusume: ArchiveInput[];
  hatalar: { yol: string; hata: string }[];
}

/**
 * Günlük arşiv işi: eski teslimleri arşive taşır, 1 yılı dolan arşivi Geri Dönüşüm Kutusu'na gönderir.
 * `kuru` (ya da ayar kapalıyken) yalnız liste üretir, hiçbir dosyaya dokunmaz.
 */
export async function archiveRun(
  environment: ArchiveEnvironment,
  option: {
    simdi?: Date;
    korunan?: string[];
    kuru?: boolean;
    gonder?: (paths: string[]) => Promise<void>;
  } = {},
): Promise<ArchiveResult> {
  const now = option.simdi ?? new Date();
  const dry = option.kuru ?? !isArchiveActive(environment.veri);
  const record = archiveRecordRead(environment.veri);
  const files = listDeliveries(environment.roots, environment.icerikKaydi ?? null);
  const plan = archivePlan(environment, files, {
    simdi: now,
    sakla: stored(environment.veri),
    korunan: option.korunan ?? [],
    izlenen: gitTracked(environment.roots),
    geriGetirildi: record.geriGetirildi,
  });
  const result: ArchiveResult = {
    kuru: dry,
    tasinan: [],
    atlanan: plan.atlanan,
    geriDonusume: [],
    hatalar: [],
  };
  const content = recordRead(environment.icerikKaydi ?? null);

  for (const f of plan.tasinacak) {
    const root = environment.roots.find((r) => r.key === f.project)!;
    const g: ArchiveInput = {
      project: f.project,
      projectName: f.projectName,
      accentColor: f.accentColor,
      path: f.path,
      name: f.name,
      size: f.size,
      modifiedAt: f.modifiedAt,
      arsivlendi: now.toISOString(),
      kaynak: f.kaynak,
      hedef: emptyName(archivePlace(environment, root, f.path)),
      ...(content[keyOf(f)] ? { icerik: content[keyOf(f)] } : {}),
    };
    if (dry) {
      result.tasinan.push(g);
      continue;
    }
    try {
      move(f.kaynak, g.hedef);
      record.girdiler = record.girdiler.filter((x) => keyOf(x) !== keyOf(g));
      record.girdiler.push(g);
      delete record.geriGetirildi[keyOf(g)];
      result.tasinan.push(g);
      emptyFoldersRemove(dirname(f.kaynak), deliveryDir(root));
      toLogWrite(environment.veri, { olay: "arsivlendi", anahtar: keyOf(g), hedef: g.hedef });
    } catch (e) {
      result.hatalar.push({ yol: f.kaynak, hata: (e as Error).message });
    }
  }

  // Arşivde 1 yılı dolanlar: Geri Dönüşüm Kutusu (kalıcı silme yok).
  const yearLimit = now.getTime() - BACK_RETURN_DURATION_MS;
  const olds = record.girdiler.filter((g) => Date.parse(g.arsivlendi) <= yearLimit);
  if (olds.length) {
    if (dry) result.geriDonusume.push(...olds);
    else {
      const existing = olds.filter((g) => existsSync(g.hedef));
      try {
        if (existing.length)
          await (option.gonder ?? backToReturnSend)(existing.map((g) => g.hedef));
        const outgoing = new Set(olds.map(keyOf));
        record.girdiler = record.girdiler.filter((g) => !outgoing.has(keyOf(g)));
        result.geriDonusume.push(...olds);
        for (const g of olds) {
          emptyFoldersRemove(dirname(g.hedef), archiveRoot(environment.veri));
          toLogWrite(environment.veri, { olay: "geri-donusume", anahtar: keyOf(g), yol: g.hedef });
        }
      } catch (e) {
        result.hatalar.push({ yol: "geri-donusum", hata: (e as Error).message });
      }
    }
  }

  if (!dry && (result.tasinan.length || result.geriDonusume.length))
    jsonWrite(archiveFiles(environment.veri).kayit, record);
  toLogWrite(environment.veri, {
    olay: dry ? "kuru-calistirma" : "calistirma",
    tasinan: result.tasinan.length,
    atlanan: result.atlanan.length,
    geriDonusume: result.geriDonusume.length,
    hata: result.hatalar.length,
    ...(dry ? { liste: result.tasinan.map(keyOf) } : {}),
  });
  return result;
}

/** Arşivdeki (dosyası hâlâ yerinde olan) girdiler, en yeni arşivlenen üstte. */
export function archiveList(data: string): ArchiveInput[] {
  return archiveRecordRead(data)
    .girdiler.filter((g) => existsSync(g.hedef))
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

/** Eski bağlantı yönlendirmesi: proje + özgün göreli yol → arşivdeki dosya; yoksa null. */
export function fromArchiveResolve(data: string, project: string, path: string): string | null {
  const g = archiveRecordRead(data).girdiler.find((x) => x.project === project && x.path === path);
  if (!g) return null;
  const root = resolve(archiveRoot(data)).toLowerCase();
  const target = resolve(g.hedef);
  if (!target.toLowerCase().startsWith(root + sep)) return null;
  try {
    return statSync(target).isFile() ? target : null;
  } catch {
    return null;
  }
}

/** Mutlak özgün yol → arşivdeki karşılığı (sonuç kartı gibi mutlak yol tutan bağlantılar için). */
export function fromArchiveResolveAbsolute(data: string, source: string): string | null {
  const k = resolve(source).toLowerCase();
  const g = archiveRecordRead(data).girdiler.find((x) => resolve(x.kaynak).toLowerCase() === k);
  return g ? fromArchiveResolve(data, g.project, g.path) : null;
}

export class BackFetchingError extends Error {}

/** Arşivdeki dosyayı eski yerine koyar; yer doluysa dokunmaz (üzerine yazma yok). */
export function backFetch(
  environment: ArchiveEnvironment,
  project: string,
  path: string,
  now = new Date(),
) {
  const record = archiveRecordRead(environment.veri);
  const g = record.girdiler.find((x) => x.project === project && x.path === path);
  if (!g) throw new BackFetchingError("Arşivde böyle bir dosya yok");
  const root = environment.roots.find((r) => r.key === project);
  if (!root) throw new BackFetchingError("Projesi artık yok");
  const dir = resolve(deliveryDir(root));
  const source = resolve(dir, ...path.split("/"));
  if (!source.toLowerCase().startsWith(dir.toLowerCase() + sep))
    throw new BackFetchingError("Geçersiz yol");
  if (existsSync(source)) throw new BackFetchingError("Eski yerinde aynı adda bir dosya var");
  if (!existsSync(g.hedef)) throw new BackFetchingError("Arşivdeki dosya bulunamadı");
  move(g.hedef, source);
  emptyFoldersRemove(dirname(g.hedef), archiveRoot(environment.veri));
  record.girdiler = record.girdiler.filter((x) => x !== g);
  record.geriGetirildi[keyOf(g)] = now.toISOString();
  jsonWrite(archiveFiles(environment.veri).kayit, record);
  // İçerik kaydını geri yaz: dosya "yeni teslim" sayılmaz, eski tarihiyle görünür.
  if (g.icerik && environment.icerikKaydi) {
    const contentRecord = recordRead(environment.icerikKaydi);
    contentRecord[keyOf(g)] = g.icerik;
    jsonWrite(environment.icerikKaydi, contentRecord);
  }
  toLogWrite(environment.veri, { olay: "geri-getirildi", anahtar: keyOf(g), yol: source });
  return source;
}

/** Teslim dosyası; özgün yerinde yoksa arşivdeki karşılığı (önizleme, küçük resim, özet, "klasörde aç"). */
export function submitOrArchive(
  roots: DeliveryRoot[],
  data: string,
  project: string,
  parts: string[],
): string | null {
  return (
    resolveDelivery(roots, project, parts) ?? fromArchiveResolve(data, project, parts.join("/"))
  );
}
