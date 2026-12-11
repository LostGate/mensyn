// Workspace'in kendi güncelleme kaydı (ayar "update_record") için saf kurallar: sunucu ve istemci aynı
// süre sınırlarını kullanır. Ana ekrandaki hap (update-pill.tsx) bunlarla kendini yeniler.

export interface UpdateStatus {
  status: "planlandi" | "suruyor" | "basarili" | "geri_alindi" | "basarisiz";
  commit: string | null;
  message: string;
  time: string;
}

const MINUTE = 60_000;

/**
 * Güncelleme uygulandı ama masaüstü uygulamasının kendi paketi (Electron) ertelendi: uygulama açıkken
 * dosyaları kilitli (scripts/deps-install.ps1 kayda bu işareti ekler). Kapatılıp açılınca tamamlanır.
 */
export function desktopDeferred(update: UpdateStatus | null): boolean {
  return update?.status === "basarili" && update.message.includes("(masaustu-ertelendi)");
}

/**
 * Kayıt ne kadar süre gösterilir: başarı 10 dk, hata 24 sa, süren güncelleme 30 dk (sonra bayat).
 * `healthy`: çalışan sürüm sağlıklı (koordinatör sürüm durumunu taze yayınlıyor). O zaman hata kartı
 * 10 dk sonra kendiliğinden kalkar: 2026-12-09'da servisler çoktan ayaktayken "güncelleme ve geri alma
 * başarısız" kartı saatlerce asılı kaldı. Yeniden deneme kenar çubuğundaki Güncelle düğmesinde durur.
 */
export function updateVisibleMs(status: UpdateStatus["status"], healthy = false): number {
  if (status === "basarili") return 10 * MINUTE;
  if (status === "geri_alindi" || status === "basarisiz")
    return healthy ? 10 * MINUTE : 24 * 60 * MINUTE;
  return 30 * MINUTE;
}

export function isUpdateError(update: UpdateStatus | null): boolean {
  return !!update && (update.status === "geri_alindi" || update.status === "basarisiz");
}

/** Süresi geçmemiş kayıt; geçmişse (ya da time okunamıyorsa) null. */
export function visibleUpdate(
  update: UpdateStatus | null,
  now: number,
  healthy = false,
): UpdateStatus | null {
  if (!update) return null;
  const age = now - new Date(update.time).getTime();
  return age < updateVisibleMs(update.status, healthy) ? update : null;
}

/** Üst çubuktaki hap: görünür ve hata olmayan kayıt (hata altta ayrıntılı uyarı olarak çıkar). */
export function updatePillStatus(update: UpdateStatus | null, now: number): UpdateStatus | null {
  const visible = visibleUpdate(update, now);
  return visible && !isUpdateError(visible) ? visible : null;
}

/** Hap bir sonraki kontrolü ne time yapar: güncelleme sürerken sık, değilse seyrek. */
export function updateCheckMs(update: UpdateStatus | null, now: number): number {
  const pill = updatePillStatus(update, now);
  return pill && pill.status !== "basarili" ? 5_000 : 30_000;
}

/** Kaydın kimliği: status ya da time değişince yeni bir olaydır (sayfanın geri kalanı tazelenir). */
export function updateKey(update: UpdateStatus | null): string {
  return update ? `${update.status}|${update.time}` : "";
}

/** Yoklama kimliği: hata kartı kalkınca da değişir (sayfa tazelenir, kart kendiliğinden gider). */
export function updatePollKey(update: UpdateStatus | null, now: number, healthy: boolean): string {
  const hidden = isUpdateError(update) && !visibleUpdate(update, now, healthy);
  return updateKey(update) + (hidden ? "|kalkti" : "");
}

export interface UpdatePollStep {
  /** Yoklamadan sonra eldeki kayıt. */
  record: UpdateStatus | null;
  /** Gösterilecek hap (yoksa null). */
  pill: UpdateStatus | null;
  /** Kayıt değişti: sayfanın sunucu parçaları (hata uyarısı) tazelenmeli. */
  refresh: boolean;
  key: string;
  nextMs: number;
}

/**
 * Hapın bir yoklama adımı. `fetched` undefined ise sunucuya ulaşılamadı (yeniden başlıyor): eldeki kayıt
 * korunur ama süre sınırı yine işler, "sürüyor" 30 dk sonra kendiliğinden düşer.
 */
export function updatePollStep(
  shownKey: string,
  current: UpdateStatus | null,
  fetched: UpdateStatus | null | undefined,
  now: number,
  /** Çalışan sürüm sağlıklı mı (sunucu taze sürüm durumu verdi); ulaşılamadıysa false. */
  healthy = false,
): UpdatePollStep {
  const record = fetched === undefined ? current : fetched;
  const key = updatePollKey(record, now, healthy);
  return {
    record,
    pill: updatePillStatus(record, now),
    refresh: key !== shownKey,
    key,
    nextMs: updateCheckMs(record, now),
  };
}
