// Taslak temizliği (Direktör kararı, 2026-10-10): `veri\gecici\<konu>` deneme ve ara çıktılar içindir;
// beğenilen iş `veri\referanslar\`e tarifiyle kaydedilir, taslaklar yer kaplamasın.
//   - Onaylanan kartın önizlemesi `gecici\<konu>\` altındaysa klasöre `.onaylandi` damgası yazılır;
//     7 gün sonra klasör silinir (onay sonrası "şunu da değiştir" için denemeler bir süre elde kalır).
//   - Damgasız taslak (klasör ya da dosya) 30 gün hiç değişmezse silinir.
//   - Açık kartın (karar bekleyen, revizede, koordinatörde) önizleme klasörüne ve `.kalici` damgalı
//     klasörlere dokunulmaz. `tiktok` bir video projesinin canlı veri klasörüdür, hep kalır.
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export const APPROVAL_STAMP = ".onaylandi";
export const PERSISTENT_STAMP = ".kalici";
const ALWAYS_STAYS = new Set(["tiktok"]);
export const APPROVAL_AFTER_MS = 7 * 24 * 60 * 60_000;
export const ABANDON_MS = 30 * 24 * 60 * 60_000;

/** Yol taslak klasörünün içindeyse ilk düzey konu klasörü (`gecici\<konu>`), değilse null. */
export function topicFolder(temporary: string, path: string): string | null {
  const r = relative(resolve(temporary), resolve(path));
  if (!r || r.startsWith("..") || isAbsolute(r)) return null;
  const topic = r.split(sep)[0]!;
  const full = join(temporary, topic);
  return existsSync(full) && statSync(full).isDirectory() ? full : null;
}

/** Onaylanan kartın önizlemesi taslak klasöründeyse konu klasörüne onay damgası yazar. */
export function stampApproval(temporary: string, preview: string | null | undefined, now: Date) {
  if (!preview) return;
  const k = topicFolder(temporary, preview);
  if (k) writeFileSync(join(k, APPROVAL_STAMP), now.toISOString());
}

/** Klasördeki en yeni değişiklik (ms); `sinir`dan yenisi bulununca erken döner. */
function lastChange(path: string, cutoff: number): number {
  let en = statSync(path).mtimeMs;
  const stack = [path];
  while (stack.length) {
    const d = stack.pop()!;
    let inputs;
    try {
      inputs = readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const g of inputs) {
      const p = join(d, g.name);
      try {
        en = Math.max(en, statSync(p).mtimeMs);
      } catch {
        continue;
      }
      if (en >= cutoff) return en;
      if (g.isDirectory()) stack.push(p);
    }
  }
  return en;
}

export interface DraftResult {
  deleted: string[];
  remaining: string[];
}

export async function clearDrafts(
  temporary: string,
  option: {
    /** Açık kartların önizleme yolları: konu klasörleri korunur. */
    korunan?: string[];
    simdi?: Date;
    kuru?: boolean;
    log?: ((s: string) => void) | undefined;
  } = {},
): Promise<DraftResult> {
  const result: DraftResult = { deleted: [], remaining: [] };
  if (!existsSync(temporary)) return result;
  const now = (option.simdi ?? new Date()).getTime();
  const protectedValue = new Set(
    (option.korunan ?? [])
      .map((y) => topicFolder(temporary, y))
      .filter((k): k is string => !!k)
      .map((k) => resolve(k).toLowerCase()),
  );
  for (const name of readdirSync(temporary)) {
    if (ALWAYS_STAYS.has(name.toLowerCase())) continue;
    const path = join(temporary, name);
    let st;
    try {
      st = statSync(path);
    } catch {
      continue;
    }
    let remove = false;
    if (st.isDirectory()) {
      if (
        protectedValue.has(resolve(path).toLowerCase()) ||
        existsSync(join(path, PERSISTENT_STAMP))
      )
        continue;
      const stamp = join(path, APPROVAL_STAMP);
      if (existsSync(stamp)) remove = now - statSync(stamp).mtimeMs >= APPROVAL_AFTER_MS;
      else remove = now - lastChange(path, now - ABANDON_MS) >= ABANDON_MS;
    } else {
      remove = now - st.mtimeMs >= ABANDON_MS;
    }
    if (!remove) continue;
    if (option.kuru) {
      result.deleted.push(path);
      continue;
    }
    try {
      await rm(path, { recursive: true, force: true, maxRetries: 2, retryDelay: 500 });
      result.deleted.push(path);
      option.log?.(`Draft deleted: ${path}`);
    } catch (e) {
      result.remaining.push(path);
      option.log?.(`Could not delete draft: ${path}: ${(e as Error).message}`);
    }
  }
  return result;
}
