// Yazı kutusundaki `@` menüsü için dosya araması: çalışma klasörü bir kez gezilir (kısa süre önbellekte
// durur), sorgu yol üzerinde eşleştirilir. Yollar çalışma klasörüne görelidir ve "/" ile yazılır;
// Claude Code `@yol` anmasını aynı klasöre göre kendisi açar.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ChatFile } from "@workspace/shared";

/** Gezilmeyen klasörler: bağımlılık, derleme çıktısı, taslak ve kayıtlar. */
const SKIP = new Set([
  "node_modules",
  ".git",
  ".next",
  ".next-b",
  ".turbo",
  ".calisma",
  ".worktrees",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  "out",
  "coverage",
  "gecici",
  "yuklemeler",
  "logs",
  "arsiv",
  "onbellek",
  // Yeni adlar (yerlesim.mjs): temp · uploads · archive · cache
  "temp",
  "uploads",
  "archive",
  "cache",
]);

const INVENTORY_MAX = 40_000;
const DEPTH_MAX = 9;
const CACHE_MS = 60_000;
export const FILE_RESULT_MAX = 12;
const QUERY_MAX = 200;

async function walk(root: string): Promise<ChatFile[]> {
  const list: ChatFile[] = [];
  // Genişlik öncelikli: sınır dolarsa üst düzey klasörler eksik kalmaz.
  let order: { absolute: string; relative: string; depth: number }[] = [
    { absolute: root, relative: "", depth: 0 },
  ];
  while (order.length && list.length < INVENTORY_MAX) {
    const next: typeof order = [];
    for (const k of order) {
      let inputs;
      try {
        inputs = await readdir(k.absolute, { withFileTypes: true });
      } catch {
        continue; // okunamayan klasör atlanır
      }
      for (const g of inputs) {
        if (list.length >= INVENTORY_MAX) break;
        const folder = g.isDirectory();
        if (!folder && !g.isFile()) continue;
        if (folder && SKIP.has(g.name)) continue;
        const relative = k.relative ? `${k.relative}/${g.name}` : g.name;
        list.push({ path: relative, folder: folder });
        if (folder && k.depth + 1 < DEPTH_MAX)
          next.push({ absolute: join(k.absolute, g.name), relative: relative, depth: k.depth + 1 });
      }
    }
    order = next;
  }
  return list;
}

/**
 * Sorgunun yola uyumu: büyük = daha iyi, 0 = uymuyor. Dosya adının başı > dosya adının içi > yolun
 * içi > harflerin sırayla geçmesi; kısa yol öne geçer.
 */
export function fileScore(path: string, query: string): number {
  const y = path.toLowerCase();
  const s = query.toLowerCase();
  if (!s) return 1 / (1 + y.split("/").length);
  const name = y.slice(y.lastIndexOf("/") + 1);
  const short = 1 / (1 + y.length);
  if (name === s) return 6 + short;
  if (name.startsWith(s)) return 5 + short;
  if (name.includes(s)) return 4 + short;
  if (y.startsWith(s)) return 3.5 + short;
  if (y.includes(s)) return 3 + short;
  // harfler sırayla geçiyor mu (ör. "kosoh" → koordinator-sohbet)
  let i = 0;
  for (const c of y) if (c === s[i]) i++;
  return i === s.length ? 1 + short : 0;
}

/** Envanterden sorguya en uygun yollar; `oncelik` ile başlayanlar (oturumun projesi) öne alınır. */
export function sortFile(
  inventory: readonly ChatFile[],
  query: string,
  priority: string | null = null,
  max = FILE_RESULT_MAX,
): ChatFile[] {
  const s = query.replace(/\\/g, "/").slice(0, QUERY_MAX);
  const on = priority ? `${priority.replace(/\/$/, "")}/` : null;
  const scored: { d: ChatFile; p: number }[] = [];
  for (const d of inventory) {
    // Proje oturumunda sorgu proje klasörüne göre de yazılabilir ("src/…").
    const local = on && d.path.startsWith(on) ? d.path.slice(on.length) : null;
    const p = Math.max(fileScore(d.path, s), local !== null ? fileScore(local, s) : 0);
    if (p <= 0) continue;
    scored.push({ d, p: p + (local !== null ? 10 : 0) });
  }
  scored.sort((a, b) => b.p - a.p || a.d.path.localeCompare(b.d.path));
  return scored.slice(0, max).map((x) => x.d);
}

export class FileFinder {
  private inventory: Promise<ChatFile[]> | null = null;
  private zaman = 0;

  constructor(
    private readonly root: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** `oncelik`: çalışma klasörüne göre proje klasörü (ör. "projeler/robot-projesi"). */
  async ara(query: string, priority: string | null = null): Promise<ChatFile[]> {
    if (!this.inventory || this.now() - this.zaman > CACHE_MS) {
      this.zaman = this.now();
      this.inventory = walk(this.root);
    }
    return sortFile(await this.inventory, query, priority);
  }
}
