// İş kuyruğu işlemleri: web (Kuyruk bölümü), koordinatör (dağıtıcı) ve `kuyruk` CLI ortak kullanır.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./client";
import {
  QUEUE_AUTO_RUN_KEY,
  TEAM_ACTIVITY_KEY,
  withNewKeys,
  type KeyTable,
} from "@workspace/shared";
import { queueItems, type QueueItem, type QueueStatus } from "./schema";
import { readSetting, writeSetting } from "./settings";

/** Kapanmış (bir daha dağıtılmayacak) durumlar. */
export const FINAL_STATUSES: readonly QueueStatus[] = ["bitti", "takildi", "iptal"];

export function listQueue(db: Db): QueueItem[] {
  return db.select().from(queueItems).orderBy(asc(queueItems.position), asc(queueItems.no)).all();
}

export function addQueueItem(
  db: Db,
  input: { text: string; projectId?: string | null },
): QueueItem {
  const text = input.text.trim();
  if (!text) throw new Error("Görev metni boş olamaz.");
  const max = db
    .select({
      no: sql<number>`coalesce(max(${queueItems.no}), 0)`,
      position: sql<number>`coalesce(max(${queueItems.position}), 0)`,
    })
    .from(queueItems)
    .get();
  return db
    .insert(queueItems)
    .values({
      no: (max?.no ?? 0) + 1,
      text,
      projectId: input.projectId?.trim() || null,
      position: (max?.position ?? 0) + 1,
    })
    .returning()
    .get();
}

/** Kimlik ya da sıra numarasıyla (CLI) bulur. */
export function findQueueItem(db: Db, ref: string | number): QueueItem | undefined {
  const asNo = typeof ref === "number" ? ref : /^\d+$/.test(ref) ? Number(ref) : null;
  return asNo !== null
    ? db.select().from(queueItems).where(eq(queueItems.no, asNo)).get()
    : db
        .select()
        .from(queueItems)
        .where(eq(queueItems.id, String(ref)))
        .get();
}

export function moveQueueItem(db: Db, id: string, position: number): void {
  db.update(queueItems).set({ position }).where(eq(queueItems.id, id)).run();
}

/** Yalnızca başlamamış (ya da onay bekleyen) görev iptal edilir. */
export function cancelQueueItem(db: Db, id: string): boolean {
  const r = db
    .update(queueItems)
    .set({ status: "iptal", finishedAt: new Date().toISOString() })
    .where(and(eq(queueItems.id, id), inArray(queueItems.status, ["bekliyor", "onay_bekliyor"])))
    .run();
  return r.changes > 0;
}

/** Varsayılan açık: Direktör kapatmadıkça kuyruk kendiliğinden yürür. */
export function getAutoRun(db: Db): boolean {
  const value = readSetting(db, QUEUE_AUTO_RUN_KEY);
  return value === undefined ? true : value === "1";
}

export function setAutoRun(db: Db, on: boolean): void {
  writeSetting(db, QUEUE_AUTO_RUN_KEY, on ? "1" : "0");
}

/** Terminal ekibinin anlık durumu: koordinatör servisi yazar (5 sn), web okur. */
/** Üyenin o anki işi (Ekip atölyesi animasyonu). Boştaysa eylem yok. */
export interface TeamAction {
  /** "bekliyor": yardımcı ajan sürüyor (ön planda ya da tur bittikten sonra arka planda). */
  /** "arkaplan": tur bitti, yardımcı yok, yalnız arka plan komutu sürüyor (ayrinti: komut adı). */
  /** "arastiriyor": internette (web araması, sayfa, tarayıcı, yt-dlp/curl indirmesi). */
  /** "test" / "belge" / "render" / "gorsel": komutun ya da çıktının türü (etkinlik.ts aracEylemi). */
  /** "yenileniyor": terminal yeni oturumla açılıyor (Yeni konuşma, sıfırlama, günlük yenileme). */
  /** "cevap": tur bitti, son metin kullanıcıya düz metinle soru/onay isteği (team/awaiting-answer.ts). */
  kind:
    | "dusunuyor"
    | "okuyor"
    | "yaziyor"
    | "komut"
    | "arama"
    | "arastiriyor"
    | "mesaj"
    | "onay"
    | "cevap"
    | "bekliyor"
    | "arkaplan"
    | "test"
    | "belge"
    | "render"
    | "gorsel"
    | "yenileniyor";
  /** Tek satır: dosya adı, komut, arama sorgusu. */
  detail?: string;
  /** tur "mesaj" ise alıcının oturum adı. */
  recipient?: string;
  /** Eylemin başladığı an (ISO). */
  time: string;
  /** "onay" / "cevap" eyleminde kullanıcıdan istenen şeyin ayrıntısı (Toplantı sayfası). */
  pending?: TeamPending;
  /**
   * "cevap": soru kullanıcıya değil bu koordinatör oturumuna gider ("koordinator",
   * "koordinator-<proje>"); işi koordinatör verdi (2026-12-07). Kullanıcıya kart/bildirim açılmaz.
   */
  routedTo?: string;
}

/** Terminal izin isteminin bir seçeneği: ekrandaki numara ve metin ("1. Yes"). */
export interface TeamPermissionOption {
  no: number;
  text: string;
}

/** AskUserQuestion sorusu (shared SohbetSoru ile aynı biçim; db shared'e bağımlı değil). */
export interface TeamSurveyQuestion {
  question: string;
  title: string;
  options: { label: string; description: string }[];
  multi: boolean;
}

/**
 * Kullanıcıyı bekleyen isteğin ayrıntısı:
 * - izin: terminalde takılı izin istemi (ekrandan okunur: başlık, komut/dosya, soru, seçenekler)
 * - anket: AskUserQuestion soru kartı (araç girdisinden)
 * - soru: düz metinle sorulup tur bitmiş soru (son asistan metni)
 */
export type TeamPending =
  | {
      kind: "izin";
      title: string;
      body: string[];
      question: string;
      options: TeamPermissionOption[];
      /**
       * Bekletilen oturumlar arası mesaj istemi (Claude Code ≥ 2.1.332, "Held message from another
       * session"): seçenekler numarasızdır, tuşlar ok/Enter ile gider (secenekler: 1 ilet, 2 reddet,
       * 3 her zaman ilet). Yoksa sıradan izin istemi (seçenek numarası tuş olarak gider).
       */
      variant?: "bekletilen-mesaj";
    }
  | { kind: "anket"; questions: TeamSurveyQuestion[] }
  | TeamScreenSurvey
  | { kind: "soru"; text: string };

/**
 * Terminalde açık soru kartı, ekrandan (Claude Code soru kartını cevaplanana dek konuşma kaydına
 * yazmaz). Ekranda yalnız o anki soru görünür: çok sorulu kartta sekmeler ve sıradaki soru cevap
 * verildikçe gelir; sonda "gözden geçir" ekranı.
 */
export interface TeamScreenSurvey {
  kind: "ekran-anket";
  /** Sekmeler (çok soru ya da çoklu seçimde): başlık, cevaplandı mı; tek soruda boş. */
  tabs: { title: string; answered: boolean }[];
  /** Gözden geçirme ekranında null; yoksa ekrandaki soru. */
  question: {
    text: string;
    title: string;
    multi: boolean;
    options: TeamScreenOption[];
    otherNo: number | null;
  } | null;
  /** Gözden geçirme ekranı: "Soru → cevap" satırları ve uyarı. */
  review?: { lines: string[]; warning?: string };
}

export interface TeamScreenOption {
  no: number;
  label: string;
  description: string;
  /** Çoklu seçimde işaretli mi. */
  marked?: boolean;
}

/** Koordinatör (SDK) oturumunun bekleyen izin kartı: proje başına oturum, sohbet ws'sinden cevaplanır. */
export interface CoordinatorPermission {
  id: string;
  /** Oturumun projesi (null = genel). */
  project: string | null;
  tool: string;
  summary: string;
  detail?: string;
  time: string;
}

/** Üyenin son adımlarından biri (ekip kartındaki canlı akış): kısa Türkçe metin, düzenlemede +/−. */
export interface TeamStep {
  /** Sabit kimlik (tool_use kimliği): arayüz her satırı bir kez canlandırır. */
  id: string;
  /** Satırın türü (kartta simge ve renk). */
  kind?:
    | "baslangic"
    | "okuma"
    | "arama"
    | "web"
    | "dosya"
    | "komut"
    | "mesaj"
    | "skill"
    | "ajan"
    | "arac";
  /** Sürerken görünen metin ("Test çalıştırıyor"); düzenlemede dosya adı. */
  text: string;
  /** Bitince görünen metin ("Test çalıştırdı"); yoksa metin. */
  doneText?: string;
  /** Kod görünümü: araç adı ve kısa argüman ("Bash", "npm test"); yoksa metin gösterilir. */
  tool?: string;
  argument?: string;
  /** Birleşen ardışık çağrı sayısı (2+): "Read(a.ts) ×3". */
  count?: number;
  added?: number;
  removed?: number;
  /** Araç sonucu geldiyse true (✓), sürüyorsa false (›). */
  done: boolean;
  time: string;
}

/** Üyenin şimdiki işi: son görev mesajından kısa başlık (ekip kartında yüzün üstünde). */
export interface TeamTask {
  title: string;
  /** Mesajın proje etiketi ("[workspace] …") ya da gönderen proje koordinatörü. */
  project?: string;
  /** Görev mesajının geldiği an (ISO); bundan sonraki teslim işi bitirir. */
  time: string;
}

export interface TeamMessage {
  /** Sabit kimlik (tool_use kimliği): arayüz her mesajı bir kez canlandırır. */
  id: string;
  sender: string;
  recipient: string;
  time: string;
  summary?: string;
}

/** Çalışanın kendi yapılacaklar listesinin özeti (iş gidişatı: adım x/y). */
/**
 * Çalışanın süren arka plan komutu (Claude Code run_in_background): "Arkada ne var" penceresi.
 * Kayıttan gelir; canlılığı ve süreç kimliği pencere açıkken ayrıca bakılır.
 */
export interface TeamBackgroundCommand {
  /** Claude Code'un iş kimliği (ör. "b2jw5bddb"). */
  id: string;
  /** Kısa ad (aracın açıklaması ya da komut özeti). */
  name?: string;
  /** Komutun kendisi (en çok 4000 karakter). */
  command: string;
  /** Claude Code'un çıktı dosyası. */
  output?: string;
  /** Komutun çıktısını yönlendirdiği dosyalar (`> log 2>&1`). */
  targets?: string[];
  /** Başlama anı (ISO). */
  time: string;
}

export interface TeamTodo {
  complete: number;
  total: number;
  /** Süren maddenin metni (aktif biçimi varsa o). */
  ongoing?: string;
  /** Listenin son değiştiği an (ISO): şimdiki işten eski liste sayılmaz. */
  time: string;
  /** Maddeler (en çok 20): koordinatör adım yazmadıysa iş kartı çalışanın kendi listesini çizer. */
  items?: { text: string; status: "bekliyor" | "suruyor" | "bitti" }[];
}

/**
 * Bağlamın kesin dökümü (ekip kartındaki halka paneli). Yalnız ölçülen değerler: son model isteğinin
 * kullanımı (konuşma kaydındaki usage) ve varsa Claude Code'un son /context dökümü (kendi hesabı,
 * ölçüm anına ait). Tahmin yok.
 */
export interface TeamContextDump {
  /** Son model isteği (token): önbellekten okunan, önbelleğe yazılan, önbelleksiz giriş, çıktı. */
  son?: { cacheRead: number; cacheWritten: number; input: number; output: number; time: string };
  /**
   * Kart halkasının istediği /context: "bekliyor" (çalışan meşgul, boşalınca gönderilecek) ya da
   * "olculuyor" (gönderildi, döküm bekleniyor). İstek yoksa yok.
   */
  measurement?: { status: "bekliyor" | "olculuyor"; time: string };
  /**
   * Canlı toplam ve pencere (statusline girdisi, yoksa konuşma kaydı): her model cevabından sonra
   * güncellenir. Kategori dökümü bundan tahmin edilir (mesajlar = canlı toplam − sabit kısım).
   */
  live?: { total: number; window: number; time: string };
  /**
   * Son /context dökümü. Bu oturumda ölçüm yoksa (yeni oturum, özetleme) rolün son kaydedilen
   * dökümü `carried` işaretiyle gelir: sabit kısım (sistem istemi, araçlar, bellek, skill) için.
   */
  context?: {
    carried?: true;
    time: string;
    total: number;
    window: number;
    /** Claude Code'un kategori listesi; metin çıktısından geldiyse değer ve yüzde yazıldığı gibi, renkle. */
    categories: {
      name: string;
      token: number;
      kind: string;
      value?: string;
      ratio?: string;
      color?: string;
    }[];
    memory: { name: string; token: number }[];
    /** Model görünen adı ve kimliği (metin çıktısından). */
    model?: string;
    modelId?: string;
  };
}

export interface TeamMemberActivity {
  running: boolean;
  lastOutput: string | null;
  open: boolean;
  /** Ekipten çıktı (Ayarlar'da sayı azaldı); elindeki işi bitirince terminali kapanır. */
  leaving?: boolean;
  action?: TeamAction;
  /** Üyenin koordinatöre son mesajı (iş bitti bildirimi). */
  lastDelivery?: string;
  /** Oturum bağlamı (token) ve eşiğe göre seviyesi; terminal kartında gösterilir. */
  context?: number | null;
  contextLevel?: "normal" | "esik" | "uyari";
  /** Bağlamın kesin dökümü (halka paneli). */
  contextDump?: TeamContextDump;
  /** Süren otomatik temizlik aşaması. */
  cleanup?: "not" | "dogrulama";
  /** Son adımlar (en eski önce, en fazla ADIM_LIMIT). */
  steps?: TeamStep[];
  /** Şimdiki iş başlığı. */
  task?: TeamTask;
  /** Süren turun başladığı an (ISO); kartın çalışma süresi sayacı. Boştayken yok. */
  turnStartedAt?: string;
  /** Çalışan yardımcı ajan sayısı (olay kancası + konuşma kaydı), Fable yardımcıları hariç; yoksa 0. */
  helpers?: number;
  /** Çalışan Fable modelli yardımcı sayısı (kartta ayrı nokta); yoksa 0. */
  fableHelpers?: number;
  /** Oturumun gerçek modeli (ör. "claude-fable-5-2"); kartın model etiketi. */
  model?: string;
  /** Çalışanın yapılacaklar listesi özeti; liste yoksa yok. */
  todo?: TeamTodo;
  /** Süren arka plan komutları ("Arkada ne var" penceresi); yoksa yok. */
  backgroundCommands?: TeamBackgroundCommand[];
  /** Tur bitti ama iş bitmedi: neyi bekliyor (coordinator team/member-waiting.ts); yoksa yok. */
  waiting?: TeamWaiting;
  /** Son işini teslim etti, koordinatörün incelemesinde (boşta sayılır; member-waiting.ts). */
  delivered?: TeamDelivered;
  /** Turu bitmiş, hiçbir şey çalışmıyor ama defterde açık görevi var (boşta sayılır; member-waiting.ts). */
  openTask?: TeamOpenTask;
}

/**
 * Boştaki üyenin teslim edilmemiş açık görevi (2026-12-11 Pixel: terminal boş istemde beklerken kart
 * "meşgul · açık iş" diyordu). Üye boşta sayılır; kart "Görev açık · başlamadı" ya da "durdu" der.
 */
export interface TeamOpenTask {
  no: number;
  /** Görev başlığı ya da konusu; yoksa boş. */
  title: string;
  /** Çalışan ilerleme yazdı mı (ara durum, biten adım); yazmadıysa "başlamadı". */
  started: boolean;
  /** Biten / toplam adım (adım listesi yoksa yok). */
  done?: number;
  total?: number;
  /** Defterdeki son değişiklik (ISO). */
  since: string;
}

/**
 * Teslim edilmiş, henüz onaylanmamış iş (2026-12-06). Üye boşta sayılır, yeni iş alabilir; kart
 * yalnız küçük bir "Teslim etti · incelemede" (onay kartı açıksa "Onayında") ibaresi gösterir.
 */
export interface TeamDelivered {
  /** İş defterindeki görev numarası. */
  no: number;
  /** Görev başlığı ya da konusu; yoksa boş. */
  title: string;
  /** Teslim anı (ISO). */
  since: string;
  /** Bu iş için onay kartı açık (Yöneticinin onayında). */
  card?: boolean;
}

/**
 * Çalışanın "bekliyor" hâli: turu bitti ama işi bitmedi.
 * - heavy: kendi ağır işi (throttle) çalışıyor ya da sırada
 * - background: tur bittikten sonra arka plan komutu ya da yardımcı ajan sürüyor
 * - task: koordinatöre sorulmuş, cevabı beklenen soru (teslim edilen iş TeamDelivered, turu bitmiş
 *   açık görev TeamOpenTask: ikisi de boşta sayılır)
 */
export interface TeamWaiting {
  kind: "heavy" | "background" | "task";
  /** Beklenen işin türü (kart metni: "Test bekleniyor"). */
  job: "test" | "render" | "build" | "helper" | "other";
  /** Kısa ad: komut ("vitest"), iş etiketi ya da görev başlığı. */
  detail: string;
  /** heavy: iş henüz sırada (başlamadı). */
  queued?: boolean;
  /** task: görevin hâli (açık, soru sordu). */
  task?: "open" | "question";
  /** Beklemenin başladığı an (ISO). */
  since: string;
}

export interface TeamActivity {
  updated: string;
  members: Record<string, TeamMemberActivity>;
  /** Son 2 dakikadaki ekip içi mesajlar (en fazla 20). */
  messages?: TeamMessage[];
  /** Koordinatör oturumlarının bekleyen izin kartları (Toplantı sayfası). */
  coordinatorPermissions?: CoordinatorPermission[];
  /** Koordinatör oturumlarının gerçek modeli: "genel" ya da proje slug'ı → model kimliği. */
  coordinatorModels?: Record<string, string>;
}

export function setTeamActivity(db: Db, activity: TeamActivity): void {
  writeSetting(db, TEAM_ACTIVITY_KEY, JSON.stringify(activity));
}

const OPTION_KEYS: KeyTable = {
  metin: "text",
  etiket: "label",
  aciklama: "description",
  isaretli: "marked",
};
const PENDING_KEYS: KeyTable = {
  tur: "kind",
  baslik: "title",
  govde: "body",
  metin: "text",
  cesit: "variant",
  soru: {
    to: "question",
    keys: {
      metin: "text",
      baslik: "title",
      coklu: "multi",
      secenekler: { to: "options", keys: OPTION_KEYS },
      digerNo: "otherNo",
    },
  },
  secenekler: { to: "options", keys: OPTION_KEYS },
  sorular: {
    to: "questions",
    keys: {
      soru: "question",
      baslik: "title",
      coklu: "multi",
      secenekler: { to: "options", keys: OPTION_KEYS },
    },
  },
  sekmeler: { to: "tabs", keys: { baslik: "title", cevapli: "answered" } },
  gozden: { to: "review", keys: { satirlar: "lines", uyari: "warning" } },
};
/** Üye kaydındaki eski alan adları (terminal sunucusu kablosu da kullanır). */
export const MEMBER_LEGACY_KEYS: KeyTable = {
  calisiyor: "running",
  sonCikti: "lastOutput",
  acik: "open",
  eylem: {
    to: "action",
    keys: {
      tur: "kind",
      ayrinti: "detail",
      kime: "recipient",
      zaman: "time",
      bekleyen: { to: "pending", keys: PENDING_KEYS },
    },
  },
  sonTeslim: "lastDelivery",
  baglam: "context",
  baglamSeviye: "contextLevel",
  baglamDokumu: {
    to: "contextDump",
    keys: {
      son: {
        keys: {
          okunan: "cacheRead",
          yazilan: "cacheWritten",
          giris: "input",
          cikti: "output",
          zaman: "time",
        },
      },
      context: {
        keys: {
          zaman: "time",
          pencere: "window",
          kategoriler: {
            to: "categories",
            keys: { ad: "name", tur: "kind", deger: "value", oran: "ratio", renk: "color" },
          },
          hafiza: { to: "memory", keys: { ad: "name" } },
        },
      },
    },
  },
  temizlik: "cleanup",
  adimlar: {
    to: "steps",
    keys: {
      tur: "kind",
      metin: "text",
      bittiMetin: "doneText",
      arac: "tool",
      arguman: "argument",
      sayi: "count",
      arti: "added",
      eksi: "removed",
      bitti: "done",
      zaman: "time",
    },
  },
  is: { to: "task", keys: { baslik: "title", proje: "project", zaman: "time" } },
  turBas: "turnStartedAt",
  yardimci: "helpers",
  fable: "fableHelpers",
  yapilacak: {
    to: "todo",
    keys: {
      suren: "ongoing",
      zaman: "time",
      tamam: "complete",
      toplam: "total",
      maddeler: { to: "items", keys: { metin: "text", durum: "status" } },
    },
  },
  arkaKomutlar: {
    to: "backgroundCommands",
    keys: { ad: "name", komut: "command", cikti: "output", hedefler: "targets", zaman: "time" },
  },
};
export const MESSAGE_LEGACY_KEYS: KeyTable = {
  kimden: "sender",
  kime: "recipient",
  zaman: "time",
  ozet: "summary",
};
/** Eski (Türkçe) alan adlı `team.activity` değeri (alan 12). `uyeler` kimlik → üye sözlüğüdür. */
export const TEAM_ACTIVITY_LEGACY_KEYS: KeyTable = {
  guncellendi: "updated",
  uyeler: "members",
  mesajlar: {
    to: "messages",
    keys: { kimden: "sender", kime: "recipient", zaman: "time", ozet: "summary" },
  },
  koordinatorIzinleri: {
    to: "coordinatorPermissions",
    keys: { proje: "project", arac: "tool", ozet: "summary", ayrinti: "detail", zaman: "time" },
  },
  koordinatorModelleri: "coordinatorModels",
};

/** Eski ya da yeni alan adlı kaydı yeni adlı `TeamActivity`ye çevirir (koordinatör ve web birlikte yenilenir: yalnız yeni yazılır). */
export function parseTeamActivity(v: unknown): TeamActivity {
  const top = withNewKeys<Record<string, unknown>>(v, TEAM_ACTIVITY_LEGACY_KEYS);
  const raw = (v as Record<string, unknown> | null) ?? {};
  const members = (raw.members ?? raw.uyeler ?? {}) as Record<string, unknown>;
  return {
    ...top,
    members: Object.fromEntries(
      Object.entries(members).map(([id, m]) => [
        id,
        withNewKeys<TeamMemberActivity>(m, MEMBER_LEGACY_KEYS),
      ]),
    ),
  } as unknown as TeamActivity;
}

export function getTeamActivity(db: Db): TeamActivity | null {
  const raw = readSetting(db, TEAM_ACTIVITY_KEY);
  if (raw === undefined) return null;
  try {
    return parseTeamActivity(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function runningQueueItem(db: Db): QueueItem | undefined {
  return db.select().from(queueItems).where(eq(queueItems.status, "suruyor")).get();
}

export function nextQueueItem(db: Db): QueueItem | undefined {
  return db
    .select()
    .from(queueItems)
    .where(eq(queueItems.status, "bekliyor"))
    .orderBy(asc(queueItems.position), asc(queueItems.no))
    .limit(1)
    .get();
}

export function startQueueItem(db: Db, id: string, at = new Date()): void {
  db.update(queueItems)
    .set({ status: "suruyor", startedAt: at.toISOString() })
    .where(and(eq(queueItems.id, id), eq(queueItems.status, "bekliyor")))
    .run();
}

/** Görevi kapatır (bitti / takıldı / onay bekliyor). Kapanmış görev değişmez. */
export function finishQueueItem(
  db: Db,
  ref: string | number,
  status: Exclude<QueueStatus, "bekliyor" | "suruyor" | "iptal">,
  summary: string,
  at = new Date(),
): QueueItem | undefined {
  const item = findQueueItem(db, ref);
  if (!item || FINAL_STATUSES.includes(item.status)) return undefined;
  return db
    .update(queueItems)
    .set({ status, summary: summary.trim() || null, finishedAt: at.toISOString() })
    .where(eq(queueItems.id, item.id))
    .returning()
    .get();
}
