// nazik render sırası (packages/nazik/queue.mjs): her `nazik calistir` sıra klasörüne
// <ms>-<pid>.json yazar, iş bitince siler. Çıktı yazmayan arka plan render'ının sürdüğü buradan anlaşılır.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { QUEUE_DIR } from "@workspace/nazik/queue.mjs";

export interface ThrottleEntry {
  pid: number;
  cmd: string;
  /** Sıraya giriş anı (ISO). */
  sirayaGiris: string;
}

export const THROTTLE_ORDER_DIRECTORY = (): string => QUEUE_DIR();

/** Sıradaki girişler (okunamayan atlanır). */
export function throttleEntries(dir = THROTTLE_ORDER_DIRECTORY()): ThrottleEntry[] {
  if (!existsSync(dir)) return [];
  const out: ThrottleEntry[] = [];
  for (const n of readdirSync(dir)) {
    if (!/^\d+-\d+\.json$/.test(n)) continue;
    try {
      const g = JSON.parse(readFileSync(join(dir, n), "utf8")) as Partial<ThrottleEntry>;
      if (Number.isInteger(g.pid) && typeof g.cmd === "string" && typeof g.sirayaGiris === "string")
        out.push({ pid: g.pid!, cmd: g.cmd, sirayaGiris: g.sirayaGiris });
    } catch {
      // yarım yazılmış ya da silinmekte olan giriş
    }
  }
  return out;
}

/** Süreç yaşıyor mu (sinyal 0: yalnız varlık denetimi). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Tırnak ve boşluk farkı yok sayılır: kayıttaki komut ile nazik'in yazdığı aynı karşılaştırılır. */
export const commandPlain = (s: string) => s.replace(/["']/g, "").replace(/\s+/g, " ").trim();
