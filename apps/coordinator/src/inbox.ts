// Gelen kutusu: Workspace dışındaki yerel uygulamalar (ör. Video Studio masaüstü uygulaması) telefona bildirim
// göndermek için `<veri>/gelen-kutusu/<kaynak>.jsonl` dosyasına satır ekler; koordinatör dakikada bir okur ve
// sohbete bildirim olarak yazar (push telefona taşır). Workspace kapalıyken yazılanlar açılınca iletilir.
// Yalnız bildirim: dış uygulamalar Workspace ekibine iş göndermez. Satır biçimi:
//   { "tur": "bildirim", "kaynak": "Video Studio", "baslik": "...", "govde": "..." }
import { existsSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chatMessages, type Db } from "@workspace/db";

export interface IncomingRecord {
  tur: "bildirim";
  kaynak: string;
  baslik: string;
  govde: string;
}

const text = (v: unknown, cutoff: number) =>
  typeof v === "string" && v.trim() ? v.slice(0, cutoff) : null;

/** Tek satırı doğrular (bozuk ya da tanınmayan satır — ör. eski "ekip" satırları — atlanır). */
export function readRecord(line: string): IncomingRecord | null {
  let x: Record<string, unknown>;
  try {
    x = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (x?.tur !== "bildirim") return null;
  const title = text(x.baslik, 300);
  if (!title) return null;
  return {
    tur: "bildirim",
    kaynak: text(x.kaynak, 60) ?? "External app",
    baslik: title,
    govde: text(x.govde, 4000) ?? "",
  };
}

/** Klasördeki kuyrukları yarışsız boşaltır (önce taşı, sonra oku, sonra sil). Yarım kalan taşınmışlar da okunur. */
export function emptyInbox(folder: string): IncomingRecord[] {
  if (!existsSync(folder)) return [];
  const out: IncomingRecord[] = [];
  for (const name of readdirSync(folder).sort()) {
    const f = join(folder, name);
    let taken: string;
    if (name.endsWith(".jsonl")) {
      taken = `${f}.${process.pid}.isleniyor`;
      try {
        renameSync(f, taken);
      } catch {
        continue;
      }
    } else if (name.endsWith(".isleniyor")) {
      taken = f; // önceki çalışma yarıda kaldı
    } else continue;
    try {
      for (const s of readFileSync(taken, "utf8").split(/\r?\n/)) {
        const k = s.trim() ? readRecord(s) : null;
        if (k) out.push(k);
      }
    } finally {
      rmSync(taken, { force: true });
    }
  }
  return out;
}

/** Bir tur: bildirimler sohbete (push telefona taşır). → yazılan bildirim sayısı */
export function processInbox(db: Db, folder: string): number {
  const records = emptyInbox(folder);
  for (const k of records) {
    db.insert(chatMessages)
      .values({
        role: "bildirim",
        status: "tamam",
        content: k.govde ? `${k.baslik}\n${k.govde}` : k.baslik,
        actions: [{ kind: "dis", source: k.kaynak }],
      })
      .run();
  }
  return records.length;
}
