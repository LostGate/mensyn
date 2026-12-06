// `settings` tablosundaki anahtar adları (alan 12): yeni adlar İngilizce. Okurken yeni anahtar, yoksa eski
// anahtar okunur; yazarken yalnız yeni anahtar yazılır (eski satır silinir). Veri göçü yoktur.

export const UPDATE_RECORD_KEY = "update_record";
export const CHAT_NOTIFY_CURSOR_KEY = "chat_notify_cursor";
export const CHAT_SESSION_KEY = "chat_session";
export const BACKUP_STATE_KEY = "backup_state";
export const PUSH_CURSOR_KEY = "push_cursor";
export const MEETING_LAST_DAY_KEY = "meeting_last_day";
export const SESSION_REFRESH_LAST_DAY_KEY = "session_refresh_last_day";
export const FULL_TEST_LAST_DAY_KEY = "full_test_last_day";
export const VOICE_CREDIT_KEY = "voice.credit";
export const QUEUE_AUTO_RUN_KEY = "queue.auto_run";
export const TEAM_ACTIVITY_KEY = "team.activity";
export const PROJECT_ORDER_KEY = "sidebar.project_order";
export const CHAT_READ_KEY = "sidebar.chat_read";
export const COORDINATOR_TODOS_KEY_PREFIX = "coordinator_todos:";
export const COORDINATOR_SETTING_KEY_PREFIX = "coordinator_setting:";
export const COORDINATOR_OPTIONS_KEY = "coordinator_options";
export const COORDINATOR_PENDING_KEY_PREFIX = "coordinator_pending:";
export const UI_LANGUAGE_KEY = "ui_language";
export const SUBSCRIPTION_REMINDER_KEY_PREFIX = "subscription_reminder:";
export const CHAT_PERMISSION_KEY_PREFIX = "chat_permission:";
export const LIVE_UPDATE_REQUEST_KEY = "live_update_request";
export const VERSION_STATUS_KEY = "version_status";
/** Ayarlar > Sürüm "Önceki sürüme dön": web yazar, koordinatör alıp siler (yalnız sürüm klasörü düzeni). */
export const CORE_ROLLBACK_REQUEST_KEY = "core_rollback_request";
/** Ayarlar > Sürüm / kenar çubuğu "Temiz sürüme dön": değişmiş çekirdeği etikete geri getirir (kullanıcı kurulumu). */
export const CORE_RESTORE_REQUEST_KEY = "core_restore_request";
export const AGENDA_TOPIC_KEY = "agenda_topics";
export const AGENDA_FOCUS_SIGNAL_KEY = "agenda_focus_signal";
export const AGENDA_FOCUS_CORRECTION_KEY = "agenda_focus_correction";
export const AGENDA_SUMMARY_TRACE_KEY = "agenda_summary_trace";
export const LOG_SUMMARY_LAST_DAY_KEY = "daily_summary_last_day";
export const LOG_SUMMARY_BUDGET_KEY = "daily_summary_budget";
export const LOG_SUMMARY_RECORD_KEY = "daily_summary_cards";
export const PREFERENCES_KEY = "director_preferences";
export const USAGE_SNAPSHOT_KEY = "usage_snapshot";
export const USAGE_POLL_KEY = "usage_poll";
export const USAGE_WARN_KEY_PREFIX = "usage_warn_";

/** Eski (Türkçe) tam anahtar → yeni anahtar. */
export const LEGACY_SETTING_KEYS: Readonly<Record<string, string>> = {
  guncelleme: UPDATE_RECORD_KEY,
  sohbet_bildirim_imleci: CHAT_NOTIFY_CURSOR_KEY,
  sohbet_oturumu: CHAT_SESSION_KEY,
  yedek_durum: BACKUP_STATE_KEY,
  push_imleci: PUSH_CURSOR_KEY,
  toplanti_son_gun: MEETING_LAST_DAY_KEY,
  oturum_yenileme_son_gun: SESSION_REFRESH_LAST_DAY_KEY,
  tam_test_son_gun: FULL_TEST_LAST_DAY_KEY,
  "ses.kredi": VOICE_CREDIT_KEY,
  "kuyruk.otomatik": QUEUE_AUTO_RUN_KEY,
  "ekip.durum": TEAM_ACTIVITY_KEY,
  "kenar.projeSirasi": PROJECT_ORDER_KEY,
  "kenar.sohbetOkunan": CHAT_READ_KEY,
  koordinator_secenekler: COORDINATOR_OPTIONS_KEY,
  arayuz_dili: UI_LANGUAGE_KEY,
  canli_guncelle_istek: LIVE_UPDATE_REQUEST_KEY,
  surum_durumu: VERSION_STATUS_KEY,
  gundem_konular: AGENDA_TOPIC_KEY,
  gundem_odak_sinyal: AGENDA_FOCUS_SIGNAL_KEY,
  gundem_odak_duzeltme: AGENDA_FOCUS_CORRECTION_KEY,
  gundem_ozet_iz: AGENDA_SUMMARY_TRACE_KEY,
  gunluk_ozet_son_gun: LOG_SUMMARY_LAST_DAY_KEY,
  gunluk_ozet_butce: LOG_SUMMARY_BUDGET_KEY,
  gunluk_ozet_kartlar: LOG_SUMMARY_RECORD_KEY,
  direktor_tercihleri: PREFERENCES_KEY,
  kullanim_anlik: USAGE_SNAPSHOT_KEY,
  kullanim_yoklama: USAGE_POLL_KEY,
};

/** Eski önek → yeni önek (anahtarın geri kalanı aynı kalır). */
export const LEGACY_SETTING_PREFIXES: Readonly<Record<string, string>> = {
  "koordinator_yapilacaklar:": COORDINATOR_TODOS_KEY_PREFIX,
  "koordinator_ayar:": COORDINATOR_SETTING_KEY_PREFIX,
  "koordinator-bekleyen:": COORDINATOR_PENDING_KEY_PREFIX,
  "abonelik_hatirlatma:": SUBSCRIPTION_REMINDER_KEY_PREFIX,
  "sohbet_izin:": CHAT_PERMISSION_KEY_PREFIX,
  kullanim_uyari_: USAGE_WARN_KEY_PREFIX,
};

/** Yeni anahtarın eski karşılığı (yoksa undefined). */
export function legacySettingKey(key: string): string | undefined {
  for (const [old, current] of Object.entries(LEGACY_SETTING_KEYS)) if (current === key) return old;
  for (const [old, current] of Object.entries(LEGACY_SETTING_PREFIXES)) {
    if (key.startsWith(current)) return old + key.slice(current.length);
  }
  return undefined;
}
