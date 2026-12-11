// Dosya içeriği alan adları (alan 12): data\ altındaki durum dosyalarının eski (Türkçe) → yeni (İngilizce) alan
// tabloları. Dosyayı yazan ve okuyan süreçler aynı anda eski ve yeni sürümde çalışabildiğinden yazarken ikisi
// birden yazılır (storedWrite), okurken ikisi de kabul edilir (storedRead). Değer (enum) metinleri değişmez.
import type { KeyTable } from "./legacy-keys";

const EVENT_KEYS: KeyTable = { tur: "kind", metin: "text", zaman: "time" };
/** Canlı güncelleme kaydı (db ayarıyla aynı biçim): bellekte YENİ adlı; dosyada eski adlar da yazılır. */
export const UPDATE_RECORD_KEYS: KeyTable = { durum: "status", mesaj: "message", zaman: "time" };

/** awareness.json (farkındalık görünümü): CLI'lar ve kapanış komutu da okur. */
export const AWARENESS_FILE_KEYS: KeyTable = {
  guncellendi: "updated",
  bagli: "connected",
  uyeler: {
    to: "members",
    keys: {
      durum: "status",
      eylem: "action",
      sonEtkinlik: "lastActivity",
      isler: { to: "tasks", keys: { proje: "project", ozet: "summary", verildi: "givenAt" } },
    },
  },
  uyarilar: "warnings",
  // sonGuncelleme içi (UPDATE_RECORD_KEYS) awareness-run.ts'de ayrıca çevrilir: bellekte yeni adlıdır.
  sonGuncelleme: "lastUpdate",
  sonOlaylar: { to: "recentEvents", keys: EVENT_KEYS },
  kalici: {
    to: "persistent",
    keys: {
      isler: {
        to: "tasks",
        keys: {
          uye: "member",
          proje: "project",
          verildi: "givenAt",
          ozet: "summary",
          calisti: "worked",
          bildirildi: "notified",
        },
      },
      sonGuncelleme: "lastUpdate",
      uyarilar: "warnings",
      mainler: "mains",
      gorulen: "seen",
      sonOlaylar: { to: "recentEvents", keys: EVENT_KEYS },
    },
  },
};

/** kapanis-anlik.json */
export const SHUTDOWN_SNAPSHOT_KEYS: KeyTable = {
  surum: "version",
  zaman: "time",
  koordinatorPid: "coordinatorPid",
  sunucu: "server",
  uyeler: {
    to: "members",
    keys: {
      calisiyor: "running",
      eylem: "action",
      is: {
        to: "task",
        keys: { proje: "project", konu: "topic", koordinator: "coordinator", depo: "repo" },
      },
    },
  },
};

/** kapanis-isareti.json */
export const SHUTDOWN_MARKER_KEYS: KeyTable = {
  zaman: "time",
  sunucu: "server",
  uyeler: { to: "members", keys: { hazir: "ready", devirNotu: "handoverNote" } },
};

/** kapanis-hazirligi.json */
export const SHUTDOWN_PROGRESS_KEYS: KeyTable = {
  surum: "version",
  basladi: "startedAt",
  guncellendi: "updated",
  asama: "stage",
  hata: "error",
  bekleMs: "waitMs",
  uyeler: {
    to: "members",
    keys: {
      hazir: "ready",
      devirNotu: "handoverNote",
      neden: "reason",
      durum: "status",
      kirli: "dirty",
    },
  },
};

/** kapanis-devam.json ve guncelleme-devam.json */
export const CONTINUE_RECORD_KEYS: KeyTable = {
  zaman: "time",
  hedef: "target",
  uyeler: {
    to: "members",
    keys: {
      proje: "project",
      isli: "hasTask",
      mesaj: "message",
      koordinator: "coordinator",
      isNo: "taskNo",
    },
  },
  ayniSurec: "sameProcess",
};

/** guncelleme-kesildi (update-interrupted) kaydı */
export const INTERRUPTED_RECORD_KEYS: KeyTable = {
  zaman: "time",
  hedef: "target",
  oturumlar: "sessions",
};

/** limit-pending.json */
export const LIMIT_FILE_KEYS: KeyTable = {
  surum: "version",
  guncellendi: "updated",
  bekleyenler: {
    to: "pending",
    keys: {
      ad: "name",
      sifirlanma: "resetsAt",
      metin: "text",
      tur: "kind",
      algilandi: "detectedAt",
      gonderim: { to: "submission", keys: { zaman: "time" } },
      deneme: "attempt",
    },
  },
  sonDevam: { to: "lastContinue", keys: { zaman: "time", oturumlar: "sessions" } },
};

/** work-gate.json */
export const WORK_GATE_STATUS_KEYS: KeyTable = {
  acik: "open",
  acildi: "openedAt",
  zaman: "time",
  sunucu: "server",
  neden: "reason",
};

/** gate-request.json */
export const GATE_REQUEST_KEYS: KeyTable = { zaman: "time", kaynak: "source" };

/** terminal-server.json */
export const SERVER_INFO_KEYS: KeyTable = { anahtar: "key", baslangic: "startedAt" };

const VERSION_RECORD_KEYS: KeyTable = { yol: "path" };

/** claude-versions/status.json (eski ad durum.json): koordinatör yazar, ekip CLI'ı okur. */
export const VERSION_STATUS_KEYS: KeyTable = {
  aktif: { to: "active", keys: VERSION_RECORD_KEYS },
  yedek: { to: "backup", keys: VERSION_RECORD_KEYS },
  bekleyen: { to: "pending", keys: VERSION_RECORD_KEYS },
  paket: { to: "package", keys: VERSION_RECORD_KEYS },
  sonKontrol: "lastCheck",
  sonBasarili: "lastSuccess",
  sonSonuc: "lastResult",
  enYeni: "newest",
  kotu: "bad",
  silinecek: "toDelete",
  uyari: "warning",
  sonTetik: "lastTrigger",
  ortamHatasi: { to: "environmentError", keys: { sayi: "count", hata: "error" } },
};

/** claude-versions/trigger.json (eski tetik.json): terminal sunucusu yazar, koordinatör okur. */
export const VERSION_TRIGGER_KEYS: KeyTable = {
  zaman: "time",
  rol: "role",
  mevcut: "current",
  gereken: "required",
};

/** claude-versions/bad-<sdk>.json (eski kotu-<sdk>.json). */
export const BAD_VERSION_KEYS: KeyTable = {
  zaman: "time",
  neden: "reason",
  bitis: "endsAt",
  tur: "kind",
  kod: "code",
  sayi: "count",
  gecersiz: "invalidated",
};

/** claude-versions/terminals.json içindeki her rol kaydı. */
export const TERMINAL_VERSION_KEYS: KeyTable = { zaman: "time" };

/** anthropic-updates.json: koordinatör yazar, web okur. */
export const UPDATES_FILE_KEYS: KeyTable = {
  kayitlar: {
    to: "records",
    keys: {
      tarih: "date",
      kaynak: "source",
      baslik: "title",
      ozet: "summary",
      oneri: { to: "suggestion", keys: { ozellik: "feature", nerede: "where", kazanc: "benefit" } },
      baglanti: "link",
      ekKaynaklar: { to: "extraSources", keys: { kaynak: "source", baglanti: "link" } },
      konu: "topic",
      ogeler: "items",
      eklendi: "addedAt",
    },
  },
  durum: {
    to: "status",
    keys: {
      sonKontrol: "lastCheck",
      sonBasarili: "lastSuccess",
      gorulen: "seen",
      hatalar: "errors",
    },
  },
};

/** anthropic-updates-requests.json: web yazar. */
export const UPDATE_REQUESTS_KEYS: KeyTable = { istenen: "requested" };

/** deliverables-log.json içindeki her dosya kaydı (önbellek; web ve koordinatör yazar). */
export const DELIVERY_RECORD_KEYS: KeyTable = { boyut: "size", ozet: "hash", degisti: "changedAt" };
