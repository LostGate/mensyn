// Koordinatör sohbet arşivi (2026-10-30): uzun sohbetler arayüzü yormasın diye ekranda yalnız son mesajlar
// durur. Özeti çıkarılmış eski kısım (özet dosyasının `son` zamanına kadar) veritabanından diskteki arşiv
// dosyasına taşınır; hiçbir şey silinmez. Arşiv: <veri>/koordinator/arsiv/<slug|genel>.jsonl, satır başına
// { seq, project, item } (eskisi { seq, proje, oge }). Önce dosyaya yazılıp diske işlenir, sonra satırlar veritabanından kalkar; arada
// kesilirse yeniden taşınan öğe okurken kimliğiyle tekilleşir.
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { keyedResolve } from "@workspace/shared/yerlesim";
import {
  chatFirstLines,
  chatRowsBefore,
  chatLinesRemove,
  chatSeq,
  type Db,
  type ChatLine,
} from "@workspace/db";
import {
  CHAT_ITEM_LEGACY_KEYS,
  CHAT_WINDOW_MESSAGE,
  windowStart,
  withNewKeys,
  type ChatItem,
} from "@workspace/shared";

/** Pencerenin en çok öğe sayısı (çok araçlı turda da ekran şişmesin). */
export const WINDOW_MAX_ITEM = 300;
/** Veritabanından tek seferde okunan satır (sayfalama ve taşıma). */
const PART = 400;

export function archivePath(folder: string, project: string | null): string {
  return keyedResolve(folder, "veri/koordinator", "arsiv", `${project ?? "genel"}.jsonl`);
}

interface ArchiveLine {
  seq: number;
  project: string | null;
  item: ChatItem;
}

/** Alan 12 öncesi satırlar `{ seq, proje, oge }` biçiminde yazıldı; okurken ikisi de kabul edilir. */
type StoredArchiveLine = Partial<ArchiveLine> & { oge?: ChatItem };

const cache = new Map<string, { mtime: number; boyut: number; ogeler: ChatItem[] }>();

/** Arşivdeki öğeler, eskiden yeniye, kimliğe göre tekil (dosya değişmedikçe önbellekten). */
export function readArchive(path: string): ChatItem[] {
  let st;
  try {
    st = statSync(path);
  } catch {
    return [];
  }
  const o = cache.get(path);
  if (o && o.mtime === st.mtimeMs && o.boyut === st.size) return o.ogeler;
  const seen = new Set<string>();
  const items: ChatItem[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as StoredArchiveLine;
      const raw = parsed.item ?? parsed.oge;
      const item = raw ? withNewKeys<ChatItem>(raw, CHAT_ITEM_LEGACY_KEYS) : undefined;
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    } catch {
      // yarım kalmış son satır yok sayılır
    }
  }
  cache.set(path, { mtime: st.mtimeMs, boyut: st.size, ogeler: items });
  return items;
}

function archiveFull(path: string): boolean {
  try {
    return statSync(path).size > 0;
  } catch {
    return false;
  }
}

/** Kapanmamış öğe (akan yanıt, cevap bekleyen soru) arşive taşınmaz: güncellenmeye devam eder. */
const isOpen = (o: ChatItem) =>
  ((o.kind === "asistan" || o.kind === "dusunme") && o.done === false) ||
  (o.kind === "soru" && o.status === "bekliyor");

/** Ekrandaki son pencere: son SOHBET_PENCERE_MESAJ mesaj (araç satırlarıyla) ve öncesi var mı. */
export function lastWindow(
  db: Db,
  project: string | null,
  archive: string,
  message = CHAT_WINDOW_MESSAGE,
): { items: ChatItem[]; hasOlder: boolean } {
  const lines = chatRowsBefore(db, project, null, WINDOW_MAX_ITEM);
  const head = windowStart(
    lines.map((s) => s.oge),
    message,
  );
  const first = lines[head];
  const oldExists =
    head > 0 ||
    (first !== undefined && chatRowsBefore(db, project, first.seq, 1).length > 0) ||
    archiveFull(archive);
  return { items: lines.slice(head).map((s) => s.oge), hasOlder: oldExists };
}

/**
 * `onceId` kimlikli öğeden önceki sayfa (son `mesaj` mesaj), eskiden yeniye. Öğe veritabanındaysa önce
 * oradan geriye gidilir, yetmezse arşive geçilir; öğe arşivdeyse doğrudan arşivden. Bilinmeyen kimlik: boş.
 */
export function oldPage(
  db: Db,
  project: string | null,
  archive: string,
  beforeId: string,
  message: number,
): { items: ChatItem[]; hasOlder: boolean } {
  const seq = chatSeq(db, project, beforeId);
  if (seq === null) {
    const a = readArchive(archive);
    const i = a.findIndex((o) => o.id === beforeId);
    if (i < 0) return { items: [], hasOlder: false };
    const before = a.slice(0, i);
    const head = windowStart(before, message);
    return { items: before.slice(head), hasOlder: head > 0 };
  }
  // Veritabanından geriye doğru, yeterli mesaj birikene ya da satır bitene dek.
  let collected: ChatLine[] = [];
  let limit = seq;
  for (;;) {
    const part = chatRowsBefore(db, project, limit, PART);
    collected = [...part, ...collected];
    if (part.length < PART) break;
    if (collected.filter((s) => s.oge.kind !== "arac").length >= message) break;
    limit = part[0]!.seq;
  }
  const dbItems = collected.map((s) => s.oge);
  const sufficient = dbItems.filter((o) => o.kind !== "arac").length >= message;
  if (sufficient) {
    const head = windowStart(dbItems, message);
    const first = collected[head]!;
    const oldExists =
      head > 0 || chatRowsBefore(db, project, first.seq, 1).length > 0 || archiveFull(archive);
    return { items: dbItems.slice(head), hasOlder: oldExists };
  }
  // Veritabanı bitti: arşivin sonuyla birleştirilir (yinelenen kimlik veritabanındaki kalır).
  const dbIdentity = new Set(dbItems.map((o) => o.id));
  const all = [...readArchive(archive).filter((o) => !dbIdentity.has(o.id)), ...dbItems];
  const head = windowStart(all, message);
  return { items: all.slice(head), hasOlder: head > 0 };
}

/**
 * Özetlenmiş eski kısmı arşive taşır: zamanı `son`a kadar olan (özetin kapsadığı), ekran penceresinden
 * önceki ve kapanmış öğeler, baştan kesintisiz. Taşınan öğe sayısını döner.
 */
export function moveArchive(
  db: Db,
  project: string | null,
  archive: string,
  last: string,
  message = CHAT_WINDOW_MESSAGE,
): number {
  const window = chatRowsBefore(db, project, null, WINDOW_MAX_ITEM);
  const head = windowStart(
    window.map((s) => s.oge),
    message,
  );
  const windowFirst = window[head]?.seq;
  if (windowFirst === undefined) return 0;
  let toplam = 0;
  for (;;) {
    const lines = chatFirstLines(db, project, windowFirst, PART);
    const moved: ChatLine[] = [];
    for (const s of lines) {
      if (s.oge.at > last || isOpen(s.oge)) break;
      moved.push(s);
    }
    if (!moved.length) return toplam;
    mkdirSync(dirname(archive), { recursive: true });
    const text = moved
      .map((s) => JSON.stringify({ seq: s.seq, project, item: s.oge } satisfies ArchiveLine))
      .join("\n");
    const fd = openSync(archive, "a");
    try {
      writeSync(fd, `${text}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chatLinesRemove(db, project, moved.at(-1)!.seq);
    toplam += moved.length;
    if (moved.length < lines.length || lines.length < PART) return toplam;
  }
}

/**
 * Oturumu kalmayan sohbetin (genel koordinatöre katılan proje, GENEL_KOORDINATOR_PROJELERI) veritabanında
 * kalan bütün öğelerini arşivin sonuna taşır; ekran penceresi ve özet sınırı gözetilmez (o sohbet bir daha
 * açılmaz, güncellenmez). Önce yaz + fsync, sonra veritabanından kaldır. Taşınan öğe sayısını döner.
 */
export function moveAllArchive(db: Db, project: string, archive: string): number {
  let toplam = 0;
  for (;;) {
    const lines = chatFirstLines(db, project, Number.MAX_SAFE_INTEGER, PART);
    if (!lines.length) return toplam;
    mkdirSync(dirname(archive), { recursive: true });
    const text = lines
      .map((s) => JSON.stringify({ seq: s.seq, project, item: s.oge } satisfies ArchiveLine))
      .join("\n");
    const fd = openSync(archive, "a");
    try {
      writeSync(fd, `${text}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chatLinesRemove(db, project, lines.at(-1)!.seq);
    toplam += lines.length;
    if (lines.length < PART) return toplam;
  }
}
