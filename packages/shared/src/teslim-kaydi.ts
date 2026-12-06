// Teslim içerik kaydı: bir dosyanın "değişme zamanı" diskteki tarihine değil içeriğine bağlıdır. Git işlemi
// (checkout, rebase) dosyayı aynı içerikle yeniden yazınca tarihi değişir; içerik özeti aynıysa ilk görülen
// zaman korunur, Teslimler onu "yeni" saymaz. Kayıt `<veri>/teslim-kaydi.json`.
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { storedRead, storedWrite } from "./legacy-keys";
import { DELIVERY_RECORD_KEYS } from "./stored-keys";

export interface RecordInput {
  boyut: number;
  mtimeMs: number;
  /** İçeriğin sha1 özeti. */
  ozet: string;
  /** İçeriğin bu hâlinin ilk görüldüğü zaman (ISO); listede "değişiklik" zamanı olarak gösterilir. */
  degisti: string;
}
export type SubmitRecord = Record<string, RecordInput>;

/** Dosyanın sha1 özeti (parça parça; büyük dosya belleğe alınmaz). */
export function fileSummary(path: string): string {
  const h = createHash("sha1");
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(1 << 20);
    let n: number;
    while ((n = readSync(fd, buffer, 0, buffer.length, null)) > 0) h.update(buffer.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return h.digest("hex");
}

/**
 * Dosyanın içerik değişme zamanı. Boyut ve tarih kayıtla aynıysa özet hesaplanmaz. Tarih değişip içerik
 * aynıysa kayıttaki zaman kalır; içerik değiştiyse (ya da ilk kez görülüyorsa) diskteki tarih kullanılır.
 */
export function contentTime(
  record: SubmitRecord,
  key: string,
  path: string,
  st: { size: number; mtimeMs: number; mtime: Date },
  summaryGet: (path: string) => string = fileSummary,
): { degisti: string; guncellendi: boolean } {
  const e = record[key];
  if (e && e.boyut === st.size && e.mtimeMs === st.mtimeMs)
    return { degisti: e.degisti, guncellendi: false };
  let summary: string;
  try {
    summary = summaryGet(path);
  } catch {
    return { degisti: e?.degisti ?? st.mtime.toISOString(), guncellendi: false }; // okunamadı: dokunma
  }
  const changed = e && e.ozet === summary ? e.degisti : st.mtime.toISOString();
  record[key] = { boyut: st.size, mtimeMs: st.mtimeMs, ozet: summary, degisti: changed };
  return { degisti: changed, guncellendi: true };
}

export function recordRead(file: string | null): SubmitRecord {
  if (!file || !existsSync(file)) return {};
  try {
    const k = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!k || typeof k !== "object" || Array.isArray(k)) return {};
    return Object.fromEntries(
      Object.entries(k).map(([key, v]) => [key, storedRead<RecordInput>(v, DELIVERY_RECORD_KEYS)]),
    );
  } catch {
    return {};
  }
}

/** Yalnız görülen anahtarlar kalır (silinen dosyalar kayıttan düşer); atomik yazım. */
export function recordWrite(file: string | null, record: SubmitRecord, seen: Set<string>): void {
  if (!file) return;
  const clean: SubmitRecord = {};
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  for (const k of seen) if (record[k]) clean[k] = storedWrite(record[k], DELIVERY_RECORD_KEYS);
  try {
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(clean));
    renameSync(temporary, file);
  } catch {
    // yazılamazsa bir sonraki taramada yeniden denenir
  }
}
