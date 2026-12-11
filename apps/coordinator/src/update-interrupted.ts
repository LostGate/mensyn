// Elle canlı güncelleme (Güncelle düğmesi) koordinatör oturumu çalışırken de uygulanır (en fazla
// ELLE_KOORDINATOR_BEKLEME_MS beklenir). Yeniden başlatmadan önce çalışan oturumlar dosyaya yazılır;
// yeni süreç açılınca her birine görünür bir sistem notu düşer ve model aynı oturumla (resume)
// kaldığı yerden sürdürür. Tur böylece sessizce kaybolmaz.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { storedRead, storedWrite, INTERRUPTED_RECORD_KEYS } from "@workspace/shared";
import { address } from "@workspace/shared";

export const INTERRUPTED_FILE = "guncelleme-kesilen.json";
/** Bundan eski kayıt bildirilmez (güncelleme çoktan bitmiş, bağlam değişmiştir). */
export const INTERRUPTED_VALIDITY_MS = 30 * 60_000;

export const interruptedNote = (): string =>
  "The live update (Update) restarted the coordinator; your turn in progress was cut short. " +
  "Check your last message and what you did, and continue from where you left off; if something is left unfinished, briefly tell " +
  address() +
  ".";

interface Record {
  zaman: number;
  hedef: string;
  /** Kesilen oturumların projesi (null: genel oturum). */
  oturumlar: (string | null)[];
}

export function saveInterrupted(
  file: string,
  sessions: (string | null)[],
  target: string,
  now: number = Date.now(),
): void {
  if (sessions.length === 0) {
    rmSync(file, { force: true });
    return;
  }
  const record: Record = { zaman: now, hedef: target, oturumlar: sessions };
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeFileSync(file, JSON.stringify(storedWrite(record, INTERRUPTED_RECORD_KEYS)));
}

/** Açılışta: kayıt tazeyse her kesilen oturuma not düşer; kayıt silinir. Bildirilen oturum sayısı. */
export function notifyInterrupted(
  file: string,
  notify: (project: string | null, text: string) => void,
  now: number = Date.now(),
): number {
  if (!existsSync(file)) return 0;
  let record: Record | null = null;
  try {
    record = storedRead<Record>(JSON.parse(readFileSync(file, "utf8")), INTERRUPTED_RECORD_KEYS);
  } catch {
    record = null;
  }
  rmSync(file, { force: true });
  if (!record || !Array.isArray(record.oturumlar) || now - record.zaman > INTERRUPTED_VALIDITY_MS)
    return 0;
  for (const project of new Set(record.oturumlar)) notify(project, interruptedNote());
  return new Set(record.oturumlar).size;
}
