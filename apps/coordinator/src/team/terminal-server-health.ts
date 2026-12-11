// Terminal sunucusu sağlığı (2026-12-04 olayı): sunucu canlı güncellemede yeniden başlamaz; klasör
// taşınmadan önceki koddan çalışan sunucu yeniden adlandırılmış istem dosyasını bulamadı ve oturumu
// yenilenen dört terminal sessizce kapalı kaldı.
//
// - Eski kod: sunucunun yüklediği/okuduğu dosyalar değiştiyse (live-update.ts TERMINAL_SERVER_PATHS)
//   ya da sunucu başka depo klasöründen çalışıyorsa, ekip boşa çıkınca sunucu kapatılır ve yeni kodla,
//   kayıtlı oturumlar sürdürülerek açılır. Boşluk şartı: kimse çalışmıyor, onay/soru bekleyen yok, son
//   IDLE_MS içinde çıktı yok. Üst üste denemeler RESTART_INTERVAL_MS aralıklı.
// - Sağlık uyarısı (genel koordinatöre): terminal açılırken hata verdi (`acilisHatasi`), terminal
//   CLOSED_ALERT_MS'den uzun kapalı (hatayı bildirmeyen eski sunucu için de), ya da sunucuya
//   DOWN_ALERT_MS'dir bağlanılamıyor. Her arıza bir kez bildirilir; düzelince yeniden kurulur.
import type { Logger } from "../logger";
import type { MemberStatus } from "./terminal-server";

/** Her üyenin son çıktısından bu kadar süre geçmeli (bitişik turlar arasında kesmesin). */
export const IDLE_MS = 2 * 60_000;
/** Eski sunucuyu yenileme denemeleri arası en az süre. */
export const RESTART_INTERVAL_MS = 15 * 60_000;
/** Terminal bu kadar kapalı kalırsa uyarılır. */
export const CLOSED_ALERT_MS = 3 * 60_000;
/** Sunucuya bu kadar bağlanılamazsa uyarılır. */
export const DOWN_ALERT_MS = 3 * 60_000;

export interface HealthTeam {
  readonly bagli: boolean;
  snapshot(): MemberStatus[];
  sunucuEskiMi(): boolean;
  sunucuyuYenile(): boolean;
  kopukMs(now: number): number;
}

export interface ServerHealthDependency {
  team: HealthTeam;
  log: Logger;
  /** Genel koordinatöre sağlık uyarısı. */
  notify: (text: string) => void;
  /** Ekip dışı meşguliyet (ör. süren onaylı birleştirme); boşsa null. */
  busy?: () => string | null;
  /** Sunucu çökme çıktısının yolu (uyarıda gösterilir). */
  outputLog?: string;
  now?: () => number;
}

export type HealthResult = "kopuk" | "guncel" | "ertelendi" | "yenilendi";

export class TerminalServerHealth {
  private lastRestart = 0;
  private downNotified = false;
  private staleSince = 0;
  /** Rol → bildirilen açılış hatasının ilk anı. */
  private readonly startErrors = new Map<string, string>();
  /** Rol → kapalı görüldüğü ilk an. */
  private readonly closedSince = new Map<string, number>();
  private readonly closedNotified = new Set<string>();

  constructor(private readonly d: ServerHealthDependency) {}

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  tick(): HealthResult {
    const { team } = this.d;
    const now = this.now;
    if (!team.bagli) {
      this.closedSince.clear();
      if (!this.downNotified && team.kopukMs(now) >= DOWN_ALERT_MS) {
        this.downNotified = true;
        this.d.log.error({ kopukMs: team.kopukMs(now) }, "terminal server is unreachable");
        this.d.notify(
          `Health warning · the terminal server has not been reachable for ${Math.round(team.kopukMs(now) / 60_000)} min; team terminals are closed. ` +
            `Restart attempts continue automatically${this.d.outputLog ? `; startup output: ${this.d.outputLog}` : ""}.`,
        );
      }
      return "kopuk";
    }
    this.downNotified = false;
    const members = team.snapshot();
    const stale = team.sunucuEskiMi();
    this.alerts(members, stale, now);
    if (!stale) {
      this.staleSince = 0;
      return "guncel";
    }
    if (!this.staleSince) {
      this.staleSince = now;
      this.d.log.info("terminal server runs old code: it will restart once the team is idle");
    }
    const reason = this.busy(members, now);
    if (reason || now - this.lastRestart < RESTART_INTERVAL_MS) return "ertelendi";
    if (!team.sunucuyuYenile()) return "ertelendi";
    this.lastRestart = now;
    this.d.log.info(
      { eskiMs: now - this.staleSince },
      "terminal server code is stale and the team is idle: restarting it (sessions resume)",
    );
    return "yenilendi";
  }

  /** Neden şimdi yenilenemez (boştaysa null). */
  busy(members: MemberStatus[], now: number): string | null {
    for (const u of members) {
      if (u.busy) return `${u.id} is working`;
      if (u.action) return `${u.id} is waiting (${u.action.kind})`;
      if (u.lastOutputAt && now - u.lastOutputAt < IDLE_MS) return `${u.id} was just active`;
    }
    return this.d.busy?.() ?? null;
  }

  private alerts(members: MemberStatus[], stale: boolean, now: number): void {
    const staleNote = stale
      ? " The terminal server is running old code; it restarts with the new code as soon as the team is idle."
      : "";
    for (const u of members) {
      const error = u.acilisHatasi;
      if (error && this.startErrors.get(u.id) !== error.zaman) {
        this.startErrors.set(u.id, error.zaman);
        this.closedNotified.add(u.id);
        this.d.log.error({ role: u.id, mesaj: error.mesaj }, "team terminal could not start");
        this.d.notify(
          `Health warning · the ${u.id} terminal could not start: ${error.mesaj}. ${error.durdu ? "Automatic retries stopped; it opens a new session on Enter." : "It retries every minute."}${staleNote}`,
        );
      }
      if (u.open) {
        this.closedSince.delete(u.id);
        this.closedNotified.delete(u.id);
        if (!error) this.startErrors.delete(u.id);
        continue;
      }
      const since = this.closedSince.get(u.id) ?? now;
      this.closedSince.set(u.id, since);
      if (now - since >= CLOSED_ALERT_MS && !this.closedNotified.has(u.id)) {
        this.closedNotified.add(u.id);
        this.d.log.warn({ role: u.id, kapaliMs: now - since }, "team terminal stays closed");
        this.d.notify(
          `Health warning · the ${u.id} terminal has been closed for ${Math.round((now - since) / 60_000)} min and did not reopen.${staleNote}`,
        );
      }
    }
  }
}
