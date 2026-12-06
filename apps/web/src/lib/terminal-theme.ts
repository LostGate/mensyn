// xterm teması: renkler globals.css token'larından (--terminal-*, --brand) okunur; tema tek yerden değişir.
// Sunucuda ya da token yoksa yedek değerler kullanılır.
const BACKUP = { bg: "#1b1a19", fg: "#faf9f5", brand: "#d66e4c" };

function read(name: string, backup: string): string {
  if (typeof document === "undefined") return backup;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || backup;
}

/** imlecGizli: salt okunur görünümde imleç zeminle aynı renkte. */
export function terminalTheme({ imlecGizli: cursorHidden = false } = {}) {
  const bg = read("--terminal-bg", BACKUP.bg);
  return {
    background: bg,
    foreground: read("--terminal-fg", BACKUP.fg),
    cursor: cursorHidden ? bg : read("--brand", BACKUP.brand),
    cursorAccent: bg,
    selectionBackground: "rgba(217, 119, 87, 0.35)",
  };
}
