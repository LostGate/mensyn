// Bayat iş (saf, 2026-12-03): sahibi artık üzerinde çalışmayan açık iş. Çalışanın oturumu bağlam
// sınırında sıfırlanınca iş numarası kaybolabiliyor, teslim hiç yazılmıyor ve iş defterde sonsuza
// dek "çalışıyor" kalıyordu (#97: 69 saat). Kural: açık iş (verildi/calisiyor/bekliyor), sahibi
// boştayken (tur yok, izin/cevap beklemiyor, ağır işi yok) BAYAT_IS_MS boyunca ilerleme göstermezse
// (ara durum, adım, terminal etkinliği yok) yarıda kapanır. Cevaplanmamış soruda (bekliyor) süre
// işlemez. Kapatma ve yeniden açma iş defterindedir (apps/coordinator/src/team/task-ledger.ts).

/** Sahibi boştayken bu kadar ilerleme yoksa iş yarıda kapanır. */
export const STALE_TASK_MS = 3 * 60 * 60_000;
/**
 * Sahibi boştayken bu kadar ilerleme yoksa işi veren koordinatöre bir kez bildirilir (2026-12-11:
 * sıfırlanan Luna/Bolt 5+ saat bekledi, ilk haber yarıda kapanıştı). Bekçi 5 dk'da bir döner: haber
 * 15–20 dk içinde düşer. Kapatma eşiği ayrı ve uzun kalır: kapatma geri alınabilse de işi panelden
 * düşürür; ağır iş kuyruğunu bekleyen ya da koordinatörün cevabını uzun bekleyen işi kapatmamalı.
 */
export const IDLE_TASK_NOTICE_MS = 15 * 60_000;

export interface StaleTaskInput {
  no: number;
  role: string;
  status: string;
  /** ms */
  givenAt: number;
  /** Son değişiklik (ara durum, adım, soru, koordinatör mesajı), ms. */
  updatedAt: number;
  /** Soru (bekliyor) koordinatörce cevaplandıysa an (ms); cevapsız soruda yok/null. */
  questionAnsweredAt?: number | null;
}

export interface StaleMember {
  /** Tur sürüyor (çıktı akıyor ya da SDK oturumu meşgul). */
  calisiyor: boolean;
  /** İzin ya da Direktör'ün cevabını bekliyor (iş durmadı, kullanıcıyı bekliyor). */
  bekliyor: boolean;
  /** Terminalin son çıktısı (ms); bilinmiyorsa null. */
  sonEtkinlik: number | null;
  /** Yapılacaklar listesinin son değiştiği an (ms); yoksa null. */
  yapilacakZamani: number | null;
}

export interface StaleTask {
  no: number;
  role: string;
  /** Son ilerleme anı (ms): kapatırken kayıt bundan sonra değiştiyse kapatılmaz. */
  lastProgress: number;
  /** Kayıttaki son değişiklik (ms; yarış denetimi). */
  updatedAt: number;
  /** Boşta geçen süre (ms). */
  idleMs: number;
}

const OPEN = new Set(["verildi", "calisiyor", "bekliyor"]);

/**
 * Yarıda kapanacak işler. Üye durumu bilinmeyen (terminal sunucusuna bağlı değil, rol listede yok)
 * iş kapatılmaz: emin olmadan iş kapatmak, süren işi kaybetmekten kötüdür.
 */
export function staleTasks(
  tasks: readonly StaleTaskInput[],
  members: Readonly<Record<string, StaleMember | undefined>>,
  heavyRoles: ReadonlySet<string>,
  now: number,
  thresholdMs = STALE_TASK_MS,
): StaleTask[] {
  const result: StaleTask[] = [];
  for (const task of tasks) {
    if (!OPEN.has(task.status)) continue;
    if (task.status === "bekliyor" && !task.questionAnsweredAt) continue;
    const u = members[task.role];
    if (!u || u.calisiyor || u.bekliyor || heavyRoles.has(task.role)) continue;
    // Yapılacaklar listesi yalnız iş verildikten sonra değiştiyse bu işin ilerlemesidir.
    const list =
      u.yapilacakZamani != null && u.yapilacakZamani >= task.givenAt ? u.yapilacakZamani : 0;
    const lastProgress = Math.max(task.updatedAt, u.sonEtkinlik ?? 0, list);
    const idleMs = now - lastProgress;
    if (idleMs >= thresholdMs)
      result.push({
        no: task.no,
        role: task.role,
        lastProgress: lastProgress,
        updatedAt: task.updatedAt,
        idleMs: idleMs,
      });
  }
  return result;
}
