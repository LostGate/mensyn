// Yazı kutusundaki `/` komut ve `@` dosya menülerinin mantığı: imlecin durduğu yerde menü açılır mı,
// seçilen öneri metne nasıl yazılır, komut listesi sorguya göre nasıl sıralanır.
import type { ChatCommand } from "@workspace/shared";

export type Trigger =
  /** Mesajın başındaki `/komut` (imleç komut adının içinde ya da sonunda). */
  | { tur: "komut"; sorgu: string; bas: number; son: number }
  /** Boşluktan sonra ya da başta yazılan `@yol`. */
  | { tur: "dosya"; sorgu: string; bas: number; son: number };

/** İmlecin durduğu yerdeki menü tetikleyicisi; yoksa null. `bas`–`son`: yerine yazılacak aralık. */
export function findTrigger(text: string, cursor: number): Trigger | null {
  const before = text.slice(0, cursor);
  // Komut yalnız mesajın en başında ve ilk boşluğa kadar.
  if (before.startsWith("/") && !/\s/.test(before)) {
    const remaining = text.slice(cursor).search(/\s/);
    return {
      tur: "komut",
      sorgu: before.slice(1),
      bas: 0,
      son: remaining < 0 ? text.length : cursor + remaining,
    };
  }
  const m = /(^|\s)@([^\s@]*)$/.exec(before);
  if (m) {
    const start = before.length - m[2]!.length - 1;
    const remaining = text.slice(cursor).search(/\s/);
    return {
      tur: "dosya",
      sorgu: m[2]!,
      bas: start,
      son: remaining < 0 ? text.length : cursor + remaining,
    };
  }
  return null;
}

/** Seçilen öneriyi yazar: `/ad ` ya da `@yol `; imleç eklenen boşluğun sonrasında. */
export function applyTrigger(
  text: string,
  trigger: Trigger,
  value: string,
): { metin: string; cursor: number } {
  const extra = `${trigger.tur === "komut" ? "/" : "@"}${value}`;
  const later = text.slice(trigger.son);
  const gap = later.startsWith(" ") ? "" : " ";
  const start = text.slice(0, trigger.bas) + extra + gap;
  return { metin: start + later, cursor: start.length + (gap ? 0 : 1) };
}

/** Sorguya uyan komutlar: adı sorguyla başlayanlar önce, sonra adında ya da açıklamasında geçenler. */
export function filterCommand(commands: readonly ChatCommand[], query: string): ChatCommand[] {
  const s = query.toLowerCase();
  // Boş sorguda Claude Code'un kendi komutları önce (compact, context…), sonra skill'ler.
  if (!s) return [...commands.filter((k) => k.builtin), ...commands.filter((k) => !k.builtin)];
  const atStart: ChatCommand[] = [];
  const inside: ChatCommand[] = [];
  const inDescription: ChatCommand[] = [];
  for (const k of commands) {
    const name = k.name.toLowerCase();
    if (name.startsWith(s)) atStart.push(k);
    else if (name.includes(s)) inside.push(k);
    else if (k.description.toLowerCase().includes(s)) inDescription.push(k);
  }
  return [...atStart, ...inside, ...inDescription];
}

/** "apps/web/src/a.ts" → { ad: "a.ts", klasor: "apps/web/src" }. */
export function splitPath(path: string): { ad: string; klasor: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { ad: path, klasor: "" } : { ad: path.slice(i + 1), klasor: path.slice(0, i) };
}
