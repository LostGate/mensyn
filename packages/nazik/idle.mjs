// Boştaki işin slotu bırakması (2026-11-02): slotu tutan iş ağacı `bosSn` boyunca CPU kullanmıyor ve
// hiçbir şey yazmıyorsa (dosya, boru, konsol: WriteTransferCount) slotu bırakır; iş öldürülmez.
// Kapanmayan komut (unutulmuş dev sunucusu, takılmış iş) arkasındaki render/testi sonsuza dek
// bekletmesin. Başlatan Claude Code oturumu ölmüşse eşik `sahipsizBosSn`. Duraklatılmış (askıda) iş
// boşta sayılmaz. Bırakan iş `geriAlSn` boyunca kesintisiz etkin olursa slotu geri alır.
// Saf durum makinesi; ölçüm throttle.ps1 `usage`, uygulama throttle.mjs calistir.

export const IDLE_DEFAULTS = {
  /** Bu kadar CPU'suz ve çıktısız kalan iş slotu bırakır (sn). */
  bosSn: 240,
  /** Başlatan oturumu kapanmış işte eşik (sn). */
  sahipsizBosSn: 60,
  /** Aralık başına CPU eşiği: tek çekirdeğin yüzdesi (altı boşta sayılır). */
  bosCpuYuzde: 2,
  /** Slotu bırakmış iş bu kadar kesintisiz etkin kalırsa slotu geri alır (sn). */
  geriAlSn: 30,
};

/** Ayardan eşikler (geçersiz değer varsayılana döner). */
export function idleSettings(cfg = {}) {
  const number = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return Object.fromEntries(Object.entries(IDLE_DEFAULTS).map(([k, d]) => [k, number(cfg[k], d)]));
}

/**
 * Tek iş ağacının boşta izleyicisi.
 * `olc` her ölçümde çağrılır: `ornek` PID → { cpuMs, yazma } (toplam sayaçlar). Döner:
 * { event: "birak" | "geriAl" | null, idleSince: ms | null, bostaMs }.
 * @param {Partial<typeof IDLE_DEFAULTS>} [setting]
 */
export function idleWatcher(setting) {
  const a = idleSettings(setting);
  /** @type {Map<string, { cpuMs: number, yazma: number }> | null} */
  let prev = null;
  let prevAt = 0;
  /** boşluğun başladığı an (ms) */
  let idleSince = null;
  /** slotu bıraktıktan sonra kesintisiz etkinliğin başladığı an */
  let activeSince = null;
  let released = false;
  return {
    get birakti() {
      return released;
    },
    /**
     * @param {Record<string, { cpuMs: number, yazma: number }>} example
     * @param {{ now?: number, duraklatildi?: boolean, ownerDead?: boolean }} [o]
     */
    measure(example, { now = Date.now(), duraklatildi: paused = false, ownerDead = false } = {}) {
      const current = new Map(Object.entries(example ?? {}));
      // Boş örnek (iş ağacı kapanırken ya da sorgu boş dönünce) ölçüm değildir: boşta sayılmaz, önceki
      // örnek taban kalır. Yavaş sorguda (yük altında ~2 sn) tek boş örnek bütün aralığı boşta sayıp
      // bitmek üzere olan çalışan işe "slotu bıraktı" yazdırıyordu (2026-12-02, teslimde düşen test).
      if (!current.size)
        return { event: null, idleSince, bostaMs: idleSince === null ? 0 : now - idleSince };
      const previous = prev;
      const dt = now - prevAt;
      prev = current;
      prevAt = now;
      const result = (event = null) => ({
        event,
        idleSince,
        bostaMs: idleSince === null ? 0 : now - idleSince,
      });
      // askıdaki iş (öne alma, odak, meşguliyet dondurması) bilerek durdu: boşta sayılmaz
      if (!previous || paused || dt <= 0) {
        idleSince = null;
        activeSince = null;
        return result();
      }
      let cpu = 0;
      let writing = 0;
      let fresh = false;
      for (const [pid, s] of current) {
        const e = previous.get(pid);
        if (!e) {
          fresh = true; // yeni doğan alt süreç: iş ilerliyor
          continue;
        }
        cpu += Math.max(0, s.cpuMs - e.cpuMs);
        writing += Math.max(0, s.yazma - e.yazma);
      }
      const active = fresh || writing > 0 || cpu > (dt * a.bosCpuYuzde) / 100;
      if (active) {
        idleSince = null;
        if (!released) return result();
        activeSince ??= now - dt;
        if (now - activeSince >= a.geriAlSn * 1000) {
          released = false;
          activeSince = null;
          return result("geriAl");
        }
        return result();
      }
      activeSince = null;
      idleSince ??= now - dt;
      const threshold = (ownerDead ? Math.min(a.sahipsizBosSn, a.bosSn) : a.bosSn) * 1000;
      if (!released && now - idleSince >= threshold) {
        released = true;
        return result("birak");
      }
      return result();
    },
  };
}
