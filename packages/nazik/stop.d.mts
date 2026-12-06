// stop.mjs türleri: `nazik durdur <pid>` (pid ya da atası nazik işi olmalı; ağacıyla kapatır).
export function stop(
  pid: number,
  o?: { selfPid?: number },
): Promise<{ nazik: number; closed: number[] }>;
