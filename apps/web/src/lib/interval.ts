// HTTP Range başlığı (tek aralık): video oynatma ve ileri sarma için.
/** "bytes=a-b" → [a, b] (dahil); geçersizse null. */
export function resolveInterval(title: string | null, size: number): [number, number] | null {
  const m = title ? /^bytes=(\d*)-(\d*)$/.exec(title.trim()) : null;
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let last: number;
  if (m[1] === "") {
    start = Math.max(0, size - Number(m[2]));
    last = size - 1;
  } else {
    start = Number(m[1]);
    last = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start <= last && start < size ? [start, last] : null;
}
