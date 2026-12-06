// Kısa, tekrar eden seslendirmeler (ön cevaplar) için disk önbelleği: aynı metin + ses + model bir kez
// sentezlenir, sonra TTS beklenmeden çalınır ve kredi harcanmaz. Anahtar metnin özetidir.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Önbelleğe alınacak en uzun metin (ön cevaplar kısadır). */
const LONGEST = 60;
/** Önbellekten çalınırken parça boyu (≈ 100 ms, 24 kHz PCM16). */
const PART = 4800;

type Voice = (
  text: string,
  part: (pcm: Buffer) => void,
  signal: AbortSignal,
) => Promise<number>;

export function voiceCached(
  directory: string,
  voice: Voice,
  keyEki: () => string,
): Voice {
  return async (text, part, signal) => {
    if (text.length > LONGEST) return voice(text, part, signal);
    const key = createHash("sha1").update(`${keyEki()}|${text}`).digest("hex");
    const file = join(directory, `${key}.pcm`);
    if (existsSync(file)) {
      const pcm = readFileSync(file);
      for (let i = 0; i < pcm.length && !signal.aborted; i += PART)
        part(pcm.subarray(i, i + PART));
      return pcm.length;
    }
    const parts: Buffer[] = [];
    const n = await voice(
      text,
      (pcm) => {
        parts.push(pcm);
        part(pcm);
      },
      signal,
    );
    if (!signal.aborted && n > 0) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(file, Buffer.concat(parts));
    }
    return n;
  };
}
