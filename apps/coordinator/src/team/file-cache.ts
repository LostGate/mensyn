// Sık sorulan küçük dosyalar için ucuz önbellekler. Koordinatör ve terminal sunucusu ekip durumunu
// 100 ms'de bir hesaplıyor; her turda yol çözümü (klasör yoklama) ve JSON okuma olay döngüsünü
// doyuruyordu (2026-12-06 ölçümü: iki süreç de tek çekirdeğin ~%80'i).
import { readFileSync, statSync } from "node:fs";

/** Yol çözümü gibi nadiren değişen değerler en fazla bu kadar eski kalır. */
export const PATH_MEMO_MS = 1000;

/** `fn` sonucunu `ttlMs` boyunca saklar. */
export function memoFor<T>(
  fn: () => T,
  ttlMs = PATH_MEMO_MS,
  now: () => number = Date.now,
): () => T {
  let cached: { value: T; at: number } | null = null;
  return () => {
    const t = now();
    if (!cached || t - cached.at >= ttlMs || t < cached.at) cached = { value: fn(), at: t };
    return cached.value;
  };
}

/** Anahtar başına `memoFor` (ör. stateDir başına yol). */
export function keyedMemo<T>(fn: (key: string) => T, ttlMs = PATH_MEMO_MS): (key: string) => T {
  const memos = new Map<string, () => T>();
  return (key) => {
    let m = memos.get(key);
    if (!m) memos.set(key, (m = memoFor(() => fn(key), ttlMs)));
    return m();
  };
}

const jsonCache = new Map<string, { mtimeMs: number; size: number; value: unknown }>();

/**
 * JSON dosyası; dosya (mtime + boyut) değişmedikçe ayrıştırılmış önbellekten. Dönen nesne
 * paylaşılır: değiştirilmemeli. Dosya yoksa ya da bozuksa `readFileSync`/`JSON.parse` gibi hata atar.
 */
export function readJsonCached<T>(path: string): T {
  const st = statSync(path);
  const hit = jsonCache.get(path);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value as T;
  const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
  jsonCache.set(path, { mtimeMs: st.mtimeMs, size: st.size, value });
  return value as T;
}
