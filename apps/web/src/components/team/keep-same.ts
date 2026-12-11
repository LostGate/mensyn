/**
 * Değişmeyen üyenin eski nesnesini korur (memo'lu kart yalnız kendi verisi değişince çizilsin);
 * hiçbir üye değişmediyse eski kaydın kendisi döner (React çizmez).
 */
export function keepTheSame<T>(
  prev: Record<string, T>,
  next: Record<string, T>,
): Record<string, T> {
  let changed = Object.keys(prev).length !== Object.keys(next).length;
  const result: Record<string, T> = {};
  for (const [id, v] of Object.entries(next)) {
    const old = prev[id];
    if (id in prev && JSON.stringify(old) === JSON.stringify(v)) result[id] = old as T;
    else {
      result[id] = v;
      changed = true;
    }
  }
  return changed ? result : prev;
}
