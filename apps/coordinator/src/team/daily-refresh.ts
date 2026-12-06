// Günlük oturum yenileme: her gün 05:00–08:00 (İstanbul) arasında, ekip boştaysa koordinatör SDK oturumu
// ve uzman terminalleri yeni oturumla (fresh) açılır. Uzun süren oturumların bağlamı şişmesin diye.
// Pencere içinde boşa çıkmazsa o gün atlanır; gün ortasında çalışan ekibi sıfırlamaz.
// Devir notu yok: proje ve kalıcı hafıza zaten her açılışta yüklenir. Sohbet geçmişi silinmez; sohbete
// küçük bir ayıraç (sistem notu) düşer. Biri çalışıyorsa ya da kuyrukta süren iş varsa 30 dk ertelenir.
import { inArray } from "drizzle-orm";
import { queueItems, type Db, readSetting, writeSetting } from "@workspace/db";
import type { Logger } from "../logger";
import { hasActiveWork } from "../power";
import { localParts } from "../time";
import { SESSION_REFRESH_LAST_DAY_KEY } from "@workspace/shared";

export const REFRESH_HOUR = 5;
/** Bu saatten (dahil değil) sonra o günün yenilemesi atlanır. */
export const REFRESH_END_HOUR = 8;
export const POSTPONEMENT_MS = 30 * 60_000;
/** Son bu kadar sürede çıktı üreten üye çalışıyor sayılır. */
const LAST_ACTIVITY_MS = 2 * 60_000;
export const REFRESH_NOTE = "New day · sessions refreshed";
const LAST_DAY = SESSION_REFRESH_LAST_DAY_KEY;

interface Member {
  busy: boolean;
  lastOutputAt: number;
}

export interface LogRefreshDependency {
  db: Db;
  log: Logger;
  coordinator: { snapshot(): Member; yenile(not: string): void };
  ekip: { snapshot(): Member[]; yenileHepsi(): void };
  now?: () => number;
}

export type RefreshResult = "yok" | "ilk" | "ertelendi" | "yenilendi" | "atlandi";

export class LogRefresh {
  private postponementEnd = 0;

  constructor(private readonly d: LogRefreshDependency) {}

  private ayar(): string | undefined {
    return readSetting(this.d.db, LAST_DAY);
  }

  private adjust(day: string): void {
    writeSetting(this.d.db, LAST_DAY, day);
  }

  /** Neden meşgul (boştaysa null). */
  busy(now: number): string | null {
    const { db, coordinator: coordinator, ekip: team } = this.d;
    const memberEntries = [coordinator.snapshot(), ...team.snapshot()];
    if (memberEntries.some((u) => u.busy)) return "a member is working";
    if (memberEntries.some((u) => u.lastOutputAt && now - u.lastOutputAt < LAST_ACTIVITY_MS))
      return "recent activity";
    if (hasActiveWork(db)) return "a task is in progress";
    const queue = db
      .select({ id: queueItems.id })
      .from(queueItems)
      .where(inArray(queueItems.status, ["suruyor", "onay_bekliyor"]))
      .get();
    return queue ? "a queue item is in progress" : null;
  }

  /** Dakikada bir çağrılır. */
  tick(): RefreshResult {
    const now = this.d.now?.() ?? Date.now();
    const { date, hour } = localParts(new Date(now));
    const last = this.ayar();
    if (last === undefined) {
      // İlk çalıştırma: canlıya alındığı gün gün ortasında yenilemesin; ilk yenileme sıradaki 05:00.
      this.adjust(hour >= REFRESH_HOUR ? date : localParts(new Date(now - 86_400_000)).date);
      return "ilk";
    }
    if (hour < REFRESH_HOUR || last === date || now < this.postponementEnd) return "yok";
    if (hour >= REFRESH_END_HOUR) {
      // Pencere kaçtı: gün ortasında yenileme yok, sıradaki 05:00 beklenir.
      this.adjust(date);
      this.d.log.info(
        { gun: date },
        "daily session refresh skipped (not idle between 05:00 and 08:00)",
      );
      return "atlandi";
    }
    const reason = this.busy(now);
    if (reason) {
      this.postponementEnd = now + POSTPONEMENT_MS;
      this.d.log.info({ neden: reason }, "daily session refresh postponed (30 min)");
      return "ertelendi";
    }
    this.adjust(date);
    this.d.log.info(
      { gun: date },
      "daily session refresh: coordinator and terminals start new sessions",
    );
    this.d.ekip.yenileHepsi();
    this.d.coordinator.yenile(REFRESH_NOTE);
    return "yenilendi";
  }
}
