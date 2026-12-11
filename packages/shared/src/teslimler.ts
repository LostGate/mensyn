// Teslimler: projelerin `teslim\` klasörlerindeki dosyalar + projeye bağlı olmayan çıktılar ("Genel":
// `veri\ciktilar\<konu>\`). Yalnızca bu klasörlerin içi okunur;
// proje anahtarı bilinen köklerle eşleşmeli, yol kaçışı ve bağlantı (junction/symlink) kaçışı reddedilir.
import { projectPlaceResolve, dataPlaceResolve, placeResolve } from "./yerlesim.mjs";
import { type Dirent, existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { contentTime, recordRead, recordWrite } from "./teslim-kaydi";

export const DELIVERY_DIR = "teslim";

export interface DeliveryRoot {
  /** URL'de kullanılan proje anahtarı (DB slug'ı ya da klasör adı). */
  key: string;
  name: string;
  accentColor: string | null;
  /** Proje deposu kökü; teslim klasörü `<repo>\teslim`. */
  repoPath: string;
  /** Teslim klasörü açıkça (Genel kök: `veri\ciktilar`); yoksa `<repo>\teslim`. */
  dir?: string;
  /** Bu kalıba uyan üst düzey klasörler listelenmez ve sunulmaz. */
  skip?: RegExp;
}

/** Projeye bağlı olmayan çıktıların kökü (alt klasör = konu); nötr renk. */
export const GENERAL_KEY = "genel";
/** Eski görev çıktıları (görev UUID'li klasör): Genel'de gösterilmez. */
const UUID_DIR = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function generalRoot(outputs: string): DeliveryRoot {
  return {
    key: GENERAL_KEY,
    name: "Genel",
    accentColor: "neutral",
    repoPath: outputs,
    dir: outputs,
    skip: UUID_DIR,
  };
}

export interface Delivery {
  project: string;
  projectName: string;
  accentColor: string | null;
  /** Teslim klasörüne göre yol ("/" ile). */
  path: string;
  name: string;
  size: number;
  /** İçeriğin son değiştiği zaman (ISO); aynı içerikle yeniden yazılan dosyada eski zaman kalır. */
  modifiedAt: string;
  /** İçerik özetinin ilk 16 hanesi (kopya dosyaları tek satırda toplamak için); kayıt yoksa yok. */
  ozet?: string;
}

/**
 * Teslimlerde yalnız son çıktılar listelenir; ara dosyalar gizlenir (kural tek yerde):
 * - ara klasörler: kaynak, src, img, assets, node_modules… ve kaydedilmiş sayfa klasörleri (`*_files`),
 * - site klasörü: `index.html` taşıyan alt klasörün tamamı (sayfa ve içindeki görseller),
 * - sayfa kaynak dosyaları: html, css, js, ts, kaynak haritası.
 */
const INTERMEDIATE_FOLDER =
  /^(kaynak|src|source|img|images?|assets?|static|fonts?|node_modules|__pycache__)$|_files$/i;
const PAGE_SOURCE = /\.(html?|css|s[ac]ss|less|[cm]?js|jsx|tsx?|map)$/i;

export function isIntermediateFolder(name: string): boolean {
  return INTERMEDIATE_FOLDER.test(name);
}

export function isIntermediateFile(name: string): boolean {
  return PAGE_SOURCE.test(name);
}

/** Alt klasör bir sitenin kendisi mi (içinde index.html var)? Teslim kökünün kendisi sayılmaz. */
function isSiteFolder(inputs: Dirent[]): boolean {
  return inputs.some((e) => e.isFile() && e.name.toLowerCase() === "index.html");
}

const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const MAX_DEPTH = 4;
const MAX_FILES = 2000;

/**
 * Kökler: DB'deki projeler + `<workspace>\projeler\*` altında DB'de olmayan klasörler.
 * Aynı depo iki kez eklenmez; geçersiz anahtarlar atlanır.
 */
export function deliveryRoots(
  workspaceRoot: string,
  projects: { slug: string; name: string; repoPath: string; accentColor?: string | null }[],
  outputs?: string,
): DeliveryRoot[] {
  const roots: DeliveryRoot[] = [];
  const seen = new Set<string>();
  const add = (r: DeliveryRoot) => {
    const id = resolve(r.repoPath).toLowerCase();
    if (!KEY.test(r.key) || seen.has(id) || roots.some((x) => x.key === r.key)) return;
    seen.add(id);
    roots.push(r);
  };
  for (const p of projects) {
    add({ key: p.slug, name: p.name, accentColor: p.accentColor ?? null, repoPath: p.repoPath });
  }
  // projeler · projects (yeni ad): eski yerde kalan uyarı dosyası klasör sayılmaz
  const dir = placeResolve(workspaceRoot, "projeler");
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith(".")) {
        add({ key: e.name, name: e.name, accentColor: null, repoPath: join(dir, e.name) });
      }
    }
  }
  if (outputs && existsSync(outputs)) add(generalRoot(outputs));
  return roots;
}

export function deliveryDir(root: DeliveryRoot): string {
  // teslim\ · deliverables\ (yeni ad): diskte hangisi varsa
  return root.dir ?? projectPlaceResolve(root.repoPath, DELIVERY_DIR);
}

/** Gerçek yolu (bağlantılar çözülmüş) `dir` içinde mi? */
function inside(dir: string, full: string): boolean {
  try {
    const realDir = realpathSync(dir);
    const real = realpathSync(full);
    return real.startsWith(realDir + sep);
  } catch {
    return false;
  }
}

/** İçerik kaydının yeri: `<veri>/teslim-kaydi.json` (DB klasörü); DB yoksa kayıt tutulmaz. */
export function defaultSubmitRecord(): string | null {
  return process.env.DB_PATH
    ? dataPlaceResolve(join(process.env.DB_PATH, ".."), "teslim-kaydi.json")
    : null;
}

/** Tüm teslim dosyaları, en yeni üstte. Gizli dosyalar/klasörler atlanır. */
export function listDeliveries(
  roots: DeliveryRoot[],
  recordFile: string | null = defaultSubmitRecord(),
): Delivery[] {
  const out: Delivery[] = [];
  const record = recordRead(recordFile);
  const seen = new Set<string>();
  let recordChanged = false;
  for (const root of roots) {
    const dir = deliveryDir(root);
    if (!existsSync(dir)) continue;
    const walk = (d: string, depth: number) => {
      let entries;
      try {
        entries = readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      if (depth > 1 && isSiteFolder(entries)) return;
      for (const e of entries) {
        if (out.length >= MAX_FILES || e.name.startsWith(".")) continue;
        const full = join(d, e.name);
        if (e.isDirectory()) {
          if (depth === 1 && root.skip?.test(e.name)) continue;
          if (isIntermediateFolder(e.name)) continue;
          if (depth < MAX_DEPTH) walk(full, depth + 1);
        } else if (e.isFile() && !isIntermediateFile(e.name)) {
          const st = statSync(full);
          const path = relative(dir, full).replace(/\\/g, "/");
          const key = `${root.key}/${path}`;
          seen.add(key);
          const z = recordFile
            ? contentTime(record, key, full, st)
            : { degisti: st.mtime.toISOString(), guncellendi: false };
          if (z.guncellendi) recordChanged = true;
          out.push({
            project: root.key,
            projectName: root.name,
            accentColor: root.accentColor,
            path,
            name: e.name,
            size: st.size,
            modifiedAt: z.degisti,
            ...(record[key]?.ozet ? { ozet: record[key].ozet.slice(0, 16) } : {}),
          });
        }
      }
    };
    walk(dir, 1);
  }
  if (recordChanged || Object.keys(record).length !== seen.size)
    recordWrite(recordFile, record, seen);
  return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

const CACHE_MS = 3_000;
let cache: { key: string; at: number; files: Delivery[] } | null = null;

/**
 * Sayfa geçişleri için kısa ömürlü önbellekli liste: aynı kökler 3 sn içinde yeniden taranmaz
 * (Durum, Teslimler ve ofis aynı taramayı paylaşır). Yeni dosya en geç 3 sn sonra görünür.
 */
export function listDeliveriesCached(roots: DeliveryRoot[], now = Date.now()): Delivery[] {
  const key = JSON.stringify(roots.map((r) => [r.key, r.repoPath, r.name, r.accentColor]));
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.files;
  const files = listDeliveries(roots);
  cache = { key, at: now, files };
  return files;
}

/** Proje anahtarı + göreli yol → teslim klasörü içindeki mevcut dosya; aksi hâlde null. */
export function resolveDelivery(
  roots: DeliveryRoot[],
  project: string,
  parts: string[],
): string | null {
  const root = roots.find((r) => r.key === project);
  if (!root || parts.length === 0) return null;
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.startsWith("."))) return null;
  if (parts.length > 1 && root.skip?.test(parts[0]!)) return null;
  const dir = resolve(deliveryDir(root));
  const full = resolve(dir, ...parts);
  if (!full.startsWith(dir + sep)) return null;
  if (!existsSync(full) || !statSync(full).isFile()) return null;
  if (!inside(dir, full)) return null;
  return full;
}

/** Uygulamanın veri klasörü (`<kök>\veri`): DB klasörü, yoksa `<WORKSPACE_ROOT>\veri`. */
export function currentData(): string {
  const root = process.env.WORKSPACE_ROOT || join(process.env.DB_PATH ?? "", "..", "..");
  return process.env.DB_PATH ? join(process.env.DB_PATH, "..") : placeResolve(root, "veri");
}

/** Uygulamanın kökleri: `WORKSPACE_ROOT` (yoksa DB klasörünün üstü) + DB'deki projeler. */
export function currentRoots(
  projects: { slug: string; name: string; repoPath: string; accentColor?: string | null }[],
): DeliveryRoot[] {
  const root = process.env.WORKSPACE_ROOT || join(process.env.DB_PATH ?? "", "..", "..");
  return deliveryRoots(root, projects, dataPlaceResolve(currentData(), "ciktilar"));
}

/** Liste önbelleğini boşaltır (silme sonrası bir sonraki istek diski yeniden tarar). */
export function clearDeliveriesCache(): void {
  cache = null;
}

/** Silme isteği en fazla bu kadar dosya içerir. */
export const MAX_DELETE = 500;

/**
 * Silinecek öğeleri teslim klasörleri içindeki mutlak yollara çevirir. Biri bile geçersizse
 * (bilinmeyen proje, yol kaçışı, klasör dışına bağlantı, olmayan dosya) hiçbiri silinmez: null.
 */
export function resolveDeletions(
  roots: DeliveryRoot[],
  items: { project: string; path: string }[],
): string[] | null {
  if (items.length === 0 || items.length > MAX_DELETE) return null;
  const out = new Set<string>();
  for (const it of items) {
    const full = resolveDelivery(roots, it.project, it.path.split("/"));
    if (!full) return null;
    out.add(full);
  }
  return [...out];
}
