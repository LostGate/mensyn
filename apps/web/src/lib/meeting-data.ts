// Gündem yardımcıları (sunucu): "Hepsi"ye mesajın oturumları, teslim bloğunun "Bitti:" satırı, kenar çubuğu
// rozeti. Bugün görünümünün verisi lib/komuta-veri.ts'te (2026-12-03, #129; eski proje özeti kalktı).
import {
  activeChatProjects,
  meetingPending,
  meetingProjects,
  type MeetingPending,
} from "@workspace/db";
import { getDb } from "./db";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Hepsi"nin oturumları: genel (null) + son 24 saatte sohbeti olan bilinen projeler. */
export function allSessions(now = Date.now()): (string | null)[] {
  const db = getDb();
  const known = new Set(meetingProjects(db).map((p) => p.slug));
  const active = activeChatProjects(db, new Date(now - DAY_MS).toISOString());
  return [null, ...active.filter((s) => known.has(s))];
}

/** Teslim mesajından tek satır: "Bitti: …" (ilk " · " ya da satır sonuna dek); yoksa null. */
export function doneLine(text: string): string | null {
  const m = /(?:^|\n)\s*(?:\[[^\]]+\]\s*)?(?:Bitti|Done):\s*(.+)/.exec(text);
  if (!m) return null;
  const line = m[1]!
    .split(/\s+·\s+/)[0]!
    .replace(/[*_`]/g, "")
    .trim();
  if (!line) return null;
  return line.length > 160 ? `${line.slice(0, 159)}…` : line;
}

function safe<T>(f: () => T, backup: T): T {
  try {
    return f();
  } catch {
    return backup;
  }
}

/** Kenar çubuğu rozeti ve canlı akış: bekleyen sayısı ve imza (değişince gönderilir). */
export function pendingSummary(): { sayi: number; imza: string; liste: MeetingPending[] } {
  const list = safe(() => meetingPending(getDb()), []);
  return { sayi: list.length, imza: list.map((b) => b.anahtar).join("|"), liste: list };
}
