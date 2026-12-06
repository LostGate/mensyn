// Sesli mod tanı kaydı: yalnızca istemcide "tanı modu" açıkken, her sözün sunucuya gelen ham sesi
// (16 kHz mono PCM16 → WAV) ve Scribe'ın verdiği metin yerelde saklanır. Yazıya dökme hatalarını
// incelemek ve modelleri aynı kayıtla karşılaştırmak için. En fazla 20 tur; 24 saatten eski silinir.
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DIAGNOSE_MAX = 20;
export const DIAGNOSE_LIFESPAN_MS = 24 * 60 * 60 * 1000;
/** Tek tur için en fazla ~60 sn ses tutulur. */
const MAX_BYTE = 16_000 * 2 * 60;

export interface TurnInfo {
  /** Scribe'ın kesinleştirdiği metin ("" = bir şey duyulmadı). */
  metin: string;
  /** Söz bitişinden metnin gelişine kadar geçen süre (ms). */
  sttMs: number | null;
  hata?: string;
  /** Konuşmacı doğrulama kararı (açıksa). */
  konusmaci?: { uygun: boolean; benzerlik: number | null };
}

/** 16 kHz mono PCM16 için 44 baytlık WAV başlığı. */
export function wavTitle(dataByte: number, sampling = 16_000): Buffer {
  const b = Buffer.alloc(44);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + dataByte, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampling, 24);
  b.writeUInt32LE(sampling * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(dataByte, 40);
  return b;
}

export class TurnRecord {
  private readonly parts: Buffer[] = [];
  private byte = 0;
  private readonly baslangic: number;

  constructor(
    private readonly record: DiagnoseRecord,
    private readonly now: () => number,
  ) {
    this.baslangic = now();
  }

  voice(pcm: Buffer): void {
    if (this.byte + pcm.length > MAX_BYTE) return;
    this.parts.push(Buffer.from(pcm));
    this.byte += pcm.length;
  }

  bitir(info: TurnInfo): string | null {
    return this.record.write(this.baslangic, Buffer.concat(this.parts), info);
  }
}

export class DiagnoseRecord {
  constructor(
    readonly folder: string,
    private readonly now: () => number = Date.now,
  ) {}

  basla(): TurnRecord {
    return new TurnRecord(this, this.now);
  }

  /** WAV + JSON yazar, eskileri temizler; dosya adının kökünü döndürür. */
  write(start: number, pcm: Buffer, info: TurnInfo): string | null {
    if (pcm.length === 0) return null;
    mkdirSync(this.folder, { recursive: true });
    const name = new Date(start).toISOString().replace(/[:.]/g, "-");
    writeFileSync(join(this.folder, `${name}.wav`), Buffer.concat([wavTitle(pcm.length), pcm]));
    writeFileSync(
      join(this.folder, `${name}.json`),
      JSON.stringify(
        {
          zaman: new Date(start).toISOString(),
          sureSn: Math.round((pcm.length / 2 / 16_000) * 100) / 100,
          ...info,
        },
        null,
        2,
      ),
    );
    this.clear();
    return name;
  }

  /** 24 saatten eski ya da en yeni 20 turun dışındaki kayıtları siler. */
  clear(): void {
    if (!existsSync(this.folder)) return;
    const roots = [
      ...new Set(
        readdirSync(this.folder)
          .filter((f) => /\.(wav|json)$/.test(f))
          .map((f) => f.replace(/\.(wav|json)$/, "")),
      ),
    ].sort((a, b) => b.localeCompare(a));
    const now = this.now();
    roots.forEach((root, i) => {
      const files = [`${root}.wav`, `${root}.json`].map((f) => join(this.folder, f));
      const age = Math.max(...files.filter(existsSync).map((f) => now - statSync(f).mtimeMs));
      if (i >= DIAGNOSE_MAX || age > DIAGNOSE_LIFESPAN_MS) {
        for (const f of files) if (existsSync(f)) unlinkSync(f);
      }
    });
  }
}
