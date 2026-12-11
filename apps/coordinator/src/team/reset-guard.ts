// Otomatik oturum sıfırlamasının engelleri (terminal sunucusu): koordinatör hiç sıfırlanmaz; elinde
// açık iş (farkındalık durumu) ya da commit'lenmemiş değişiklik olan çalışan da sıfırlanmaz.
import { readFileSync } from "node:fs";
import { stateFile } from "@workspace/shared/yerlesim";
import { dirtyWorks, submitNotDoneWorks } from "./dirty-worktree";

const COORDINATOR_ROLE = "koordinator";

/** Saf: engel metni ya da null (engel yok). */
export function computeResetBlocker(o: {
  rol: string;
  /** Farkındalık durumundaki açık işler; durum okunamadıysa null (bilinmiyor → engel). */
  isler: unknown[] | null;
  kirli: string[];
}): string | null {
  if (o.rol === COORDINATOR_ROLE) return "coordinator";
  if (o.isler === null) return "team state could not be read";
  if (o.isler.length) return "has an open task";
  if (o.kirli.length) return `uncommitted changes: ${o.kirli.join(", ")}`;
  return null;
}

/** Farkındalık dosyasından üyenin açık işleri (dosya yok/bozuk: null). */
export function openTasks(stateDir: string, role: string): unknown[] | null {
  try {
    const d = JSON.parse(readFileSync(stateFile(stateDir, "farkindalik.json"), "utf8")) as {
      uyeler?: { id: string; isler?: unknown[] }[];
    };
    const u = d.uyeler?.find((x) => x.id === role);
    return u ? (u.isler ?? []) : null;
  } catch {
    return null;
  }
}

export function resetBlocker(root: string, stateDir: string) {
  return (role: string): string | null => {
    if (role === COORDINATOR_ROLE) return "coordinator";
    const tasks = openTasks(stateDir, role);
    // git status yalnız diğer şartlar sağlanınca çalışır
    if (tasks === null || tasks.length)
      return computeResetBlocker({ rol: role, isler: tasks, kirli: [] });
    return computeResetBlocker({ rol: role, isler: tasks, kirli: dirtyWorks(root, role) });
  };
}

/** Sıfırlanan üyenin teslim edilmemiş işi (yoksa null): yeni oturuma devam mesajı için. */
export function submitPending(root: string) {
  return (role: string): string | null => {
    const l = submitNotDoneWorks(root, role);
    return l.length ? l.join(", ") : null;
  };
}
