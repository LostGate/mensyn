// Oturum kayıtlarının artımlı okunması: her dosyanın okunan ofseti ve dakikalık kovaları diskte
// tutulur (veri\onbellek\token-kullanimi.json); sonraki taramada yalnız büyüyen dosyaların yeni
// satırları okunur. İlk tarama (30 gün, birkaç GB) arka planda yürür; sayfa bu sırada eski değeri
// ya da "taranıyor" durumunu gösterir. Aynı anda tek tarama yürür.
// Günlük geçmiş (2026-11-26): dosyalar mtime'a bakılmadan okunur (geçmiş kayıtlar da sayılsın);
// diskten silinen dosyanın günlük kovaları veri/kullanim/token-gunluk.json arşivine katlanır.
import { dataPlaceResolve, keyedResolve } from "@workspace/shared/yerlesim";
import { existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { mkdir, open, readdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  ARCHIVE_DAY,
  pruneArchive,
  addToArchive,
  emptyArchive,
  addDay,
  addScope,
  type DailyArchive,
} from "./daily";
import { oldBucketsDrop, dayKey, processLine, newState, type FileState } from "./scan";

/** 2: dosya durumuna günlük kovalar eklendi (eski önbellek baştan kurulur, geçmiş de okunur). */
const VERSION = 2;
/** Dakikalık kovaların tutulduğu süre: en uzun pencere (30 gün) + pay. */
const RETENTION_MS = 32 * 86_400_000;
/** Arşivde hatırlanan son katlanmış dosya sayısı (çift sayımı önlemeye yeter). */
const ARCHIVED_LIMIT = 5000;
/** Bu süreden yeni tarama varsa yeniden taranmaz. */
const FRESH_MS = 30_000;
/** Artımlı tarama bu kadar sürede bitmezse sayfa eldeki değerle açılır. */
const WAITING_MS = 1_500;
const PART = 4 * 1024 * 1024;
const CONCURRENT = 4;

interface Entry {
  surum: number;
  taramaZamani: number;
  dosyalar: Record<string, FileState>;
}

export interface TokenRecords {
  dosyalar: ReadonlyMap<string, FileState>;
  arsiv: DailyArchive;
  /** Son tamamlanan taramanın zamanı; hiç tarama bitmediyse null. */
  taramaZamani: number | null;
  taraniyor: boolean;
}

interface Status {
  dosyalar: Map<string, FileState>;
  taramaZamani: number | null;
  arsiv: DailyArchive;
  /** Arşivin diskten son okunduğu (ya da yazıldığı) an. */
  arsivOkuma: number;
}

// Durum süreç genelinde tek: instrumentation (arka plan taraması) ve sayfalar ayrı paketlerde
// derlense de aynı arşivi kullanır; iki kopya birbirinin kaydının üstüne yazamaz.
const common = globalThis as {
  __tokenRecord?: { durum: Status | null; suren: Promise<void> | null };
};
const g = (common.__tokenRecord ??= { durum: null, suren: null });

export function projectsFolder(): string {
  return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
}

function recordPath(): string | null {
  const db = process.env.DB_PATH;
  return db
    ? keyedResolve(
        dataPlaceResolve(dirname(db), "onbellek"),
        "veri/onbellek",
        "token-kullanimi.json",
      )
    : null;
}

/** Kalıcı günlük arşiv: önbellek klasöründe değil (önbellek silinebilir, arşiv silinmemeli). */
function archivePath(): string | null {
  const db = process.env.DB_PATH;
  return db ? join(dataPlaceResolve(dirname(db), "kullanim"), "token-gunluk.json") : null;
}

function loadArchive(): DailyArchive {
  const path = archivePath();
  if (path && existsSync(path)) {
    try {
      const a = JSON.parse(readFileSync(path, "utf8")) as DailyArchive;
      if (a.surum === 1) return a;
    } catch {
      // Bozuk arşivin üstüne yazılmaz: kenara alınır, yeni arşiv boş başlar.
      renameSync(path, `${path}.bozuk-${Date.now()}`);
    }
  }
  return emptyArchive();
}

function load(): Status {
  const archive = loadArchive();
  const path = recordPath();
  if (path && existsSync(path)) {
    try {
      const k = JSON.parse(readFileSync(path, "utf8")) as Entry;
      if (k.surum === VERSION)
        return {
          dosyalar: new Map(Object.entries(k.dosyalar)),
          taramaZamani: k.taramaZamani,
          arsiv: archive,
          arsivOkuma: Date.now(),
        };
    } catch {
      // bozuk önbellek baştan kurulur
    }
  }
  return { dosyalar: new Map(), taramaZamani: null, arsiv: archive, arsivOkuma: Date.now() };
}

async function writeAtomic(path: string, data: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, data);
  await rename(temporary, path);
}

async function save(d: Status): Promise<void> {
  // Önce arşiv: arada kesilirse katlanan dosya arşivde işaretli kalır, iki kez sayılmaz.
  const month = archivePath();
  if (month) {
    await writeAtomic(month, JSON.stringify(d.arsiv));
    d.arsivOkuma = Date.now();
  }
  const path = recordPath();
  if (!path || d.taramaZamani === null) return;
  const k: Entry = {
    surum: VERSION,
    taramaZamani: d.taramaZamani,
    dosyalar: Object.fromEntries(d.dosyalar),
  };
  await writeAtomic(path, JSON.stringify(k));
}

/**
 * Kayıtları döndürür; bayatsa artımlı taramayı başlatır ve kısa süre bekler. Tarama o sürede
 * bitmezse eldeki (bir önceki) değer döner, tarama arka planda sürer.
 */
export async function tokenRecords(now = Date.now()): Promise<TokenRecords> {
  g.durum ??= load();
  const d = g.durum;
  if (!g.suren && (d.taramaZamani === null || now - d.taramaZamani >= FRESH_MS)) {
    // Aynı veri klasörünü kullanan başka bir süreç (deneme sunucusu) arşivi yazdıysa önce o okunur.
    const month = archivePath();
    if (month && existsSync(month) && statSync(month).mtimeMs > d.arsivOkuma) {
      d.arsiv = loadArchive();
      d.arsivOkuma = Date.now();
    }
    g.suren = scan(d, now)
      .then(() => save(d))
      .catch(() => {
        // okunamayan kayıt bir sonraki taramada yeniden denenir
      })
      .finally(() => {
        g.suren = null;
      });
  }
  if (g.suren) {
    await Promise.race([g.suren, new Promise((r) => setTimeout(r, WAITING_MS))]);
  }
  return {
    dosyalar: d.dosyalar,
    arsiv: d.arsiv,
    taramaZamani: d.taramaZamani,
    taraniyor: g.suren !== null,
  };
}

/** Bütün proje klasörlerindeki oturum ve yardımcı ajan dosyalarını artımlı tarar. */
/** Claude Code'un oturum kayıtlarını sakladığı gün (settings.json cleanupPeriodDays; varsayılan 30). */
export function recordRetentionDay(): number {
  try {
    const path = join(dirname(projectsFolder()), "settings.json");
    const v = (JSON.parse(readFileSync(path, "utf8")) as { cleanupPeriodDays?: unknown })
      .cleanupPeriodDays;
    if (typeof v === "number" && v > 0) return v;
  } catch {
    // ayar dosyası yoksa varsayılan
  }
  return 30;
}

export async function scan(
  d: { dosyalar: Map<string, FileState>; taramaZamani: number | null; arsiv?: DailyArchive },
  now: number,
  root = projectsFolder(),
  retentionDay = recordRetentionDay(),
): Promise<void> {
  const limit = now - RETENTION_MS;
  const candidates: { yol: string; ebeveyn: string | null }[] = [];
  for (const folder of await readdir(root).catch(() => [] as string[])) {
    const k = join(root, folder);
    const inputs = await readdir(k, { withFileTypes: true }).catch(() => []);
    for (const g of inputs) {
      if (g.isFile() && g.name.endsWith(".jsonl"))
        candidates.push({ yol: join(k, g.name), ebeveyn: null });
      else if (g.isDirectory()) {
        const sub = join(k, g.name, "subagents");
        const parent = join(k, `${g.name}.jsonl`);
        for (const a of await readdir(sub).catch(() => [] as string[])) {
          if (a.endsWith(".jsonl")) candidates.push({ yol: join(sub, a), ebeveyn: parent });
        }
      }
    }
  }
  const seen = new Set<string>();
  let i = 0;
  const worker = async () => {
    while (i < candidates.length) {
      const { yol: path, ebeveyn: parent } = candidates[i++]!;
      const s = await stat(path).catch(() => null);
      if (!s) continue;
      seen.add(path);
      let f = d.dosyalar.get(path);
      if (f && f.boyut === s.size && f.mtime === s.mtimeMs) continue;
      // Küçülen dosya yeniden yazılmıştır: baştan okunur.
      if (!f || s.size < f.ofset) {
        f = newState(parent);
        d.dosyalar.set(path, f);
      }
      await readFile(path, f, s.size);
      f.boyut = s.size;
      f.mtime = s.mtimeMs;
      oldBucketsDrop(f, Math.floor(limit / 60_000));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENT }, worker));
  const deleted = [...d.dosyalar.keys()].filter((path) => !seen.has(path));
  if (d.arsiv) {
    const a = d.arsiv;
    addToArchive(a, deleted, d.dosyalar);
    if (a.arsivlenen.length > ARCHIVED_LIMIT)
      a.arsivlenen.splice(0, a.arsivlenen.length - ARCHIVED_LIMIT);
    // Saklama süresinden yeni dosyalar Claude Code'ca silinmez: o günlerden sonrası eksiksizdir.
    const today = dayKey(now);
    addScope(a, addDay(dayKey(now - retentionDay * 86_400_000), 1), today);
    pruneArchive(a, addDay(today, -ARCHIVE_DAY));
  }
  for (const path of deleted) d.dosyalar.delete(path);
  d.taramaZamani = now;
}

const ASSISTANT = Buffer.from('"type":"assistant"');
const NAME = Buffer.from('{"type":"agent-name"');

/** Dosyayı ofsetten okur; yalnız tam satırları işler (yazılmakta olan son satır sonraki taramaya kalır). */
export async function readFile(path: string, f: FileState, size: number): Promise<void> {
  const fh = await open(path, "r");
  try {
    const buffer = Buffer.allocUnsafe(PART);
    let location = f.ofset;
    let now: Buffer | null = null;
    while (location < size) {
      const { bytesRead } = await fh.read(buffer, 0, Math.min(PART, size - location), location);
      if (bytesRead === 0) break;
      location += bytesRead;
      const part: Buffer = now
        ? Buffer.concat([now, buffer.subarray(0, bytesRead)])
        : buffer.subarray(0, bytesRead);
      const last = part.lastIndexOf(10);
      if (last < 0) {
        now = Buffer.from(part);
        continue;
      }
      // Satır sonu (0x0A) UTF-8 çok baytlı dizilerin içinde geçmez: satır sınırından kesmek güvenli.
      let start = 0;
      while (start <= last) {
        const bit = part.indexOf(10, start);
        const line = part.subarray(start, bit);
        // Ön eleme bayt düzeyinde: araç çıktısı gibi büyük satırlar metne çevrilmez.
        if (
          line.subarray(0, NAME.length).equals(NAME) ||
          line.indexOf(ASSISTANT) >= 0 ||
          f.giris === null
        ) {
          processLine(f, line.toString("utf8"));
        }
        start = bit + 1;
      }
      now = last + 1 < part.length ? Buffer.from(part.subarray(last + 1)) : null;
      f.ofset = location - (now?.length ?? 0);
    }
  } finally {
    await fh.close();
  }
}

/** Arka plan taraması: sayfa açılmasa da kayıtlar Claude Code silmeden arşive katlansın. */
export function backgroundScan(intervalMs = 6 * 3_600_000, firstMs = 60_000): void {
  const commonZ = globalThis as { __tokenRecordTimer?: boolean };
  if (commonZ.__tokenRecordTimer) return;
  commonZ.__tokenRecordTimer = true;
  const run = () => void tokenRecords().catch(() => {});
  setTimeout(run, firstMs).unref();
  setInterval(run, intervalMs).unref();
}
