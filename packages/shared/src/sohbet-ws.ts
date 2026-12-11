// Ana ekran koordinatör sohbeti: ws://<host>:<WEB_PORT+1>/sohbet üzerinden JSON çerçeveler (alan `t`).
// Koordinatörün Claude Code oturumu Claude Desktop görünümlü bir sohbet olarak gösterilir.
import type { KeyTable } from "./legacy-keys";

export interface ChatAttachment {
  name: string;
  /** veri/yuklemeler içinde göreli yol (/api/sohbet/yukle yanıtı); sunucu mutlak yola çevirir */
  path: string;
  size: number;
  mime: string;
}

interface ItemBase {
  id: string;
  /** ISO zaman */
  at: string;
  text: string;
}

export type ChatItem =
  /** sesli: konuşma modundan geldi (yazıya çevrilmiş söz). */
  /** oturum: mesajın gittiği Claude oturumu; düzenleme ve yeniden üretme yalnız güncel oturumda. */
  | (ItemBase & {
      kind: "kullanici";
      attachments?: ChatAttachment[];
      voice?: boolean;
      session?: string;
    })
  /** bitti false iken yanıt akıyor (parca çerçeveleri gelir) */
  | (ItemBase & { kind: "asistan"; done?: boolean })
  /**
   * Düşünme bloğu (thinking): metin modelin düşünme özeti, akışta `parca` ile büyür. saniye bloğun
   * süresi; bitti false iken düşünme sürüyor. Adımlar arayüzde `dusunmeAdimlari` ile çıkarılır.
   */
  | (ItemBase & { kind: "dusunme"; done?: boolean; seconds?: number })
  /** Araç çağrısı: tek satır özet, katlanınca ayrıntı. */
  | (ItemBase & { kind: "arac"; name: string; summary: string; detail?: string; error?: boolean })
  /** Ekipten gelen mesaj (SendMessage). kimden: oturum adı, ör. "arge". */
  | (ItemBase & { kind: "ekip"; from: string })
  /**
   * sessiz: oturum yaşam döngüsü satırı (oturum kapandı/yeniden başlatılıyor, bağlam yenilendi, terminal
   * yenilendi). Sohbette görünür ama okunmamış göstergesi ve sesli bildirim çıkarmaz.
   */
  | (ItemBase & { kind: "sistem"; silent?: boolean })
  /**
   * Koordinatörün sorusu (AskUserQuestion): kart olarak çıkar, Direktör seçince cevap oturuma döner.
   * metin: soruların tek satırlık özeti (döküm ve özet için).
   */
  | (ItemBase & {
      kind: "soru";
      questions: ChatQuestion[];
      status: ChatQuestionStatus;
      /** soru metni → cevap (çoklu seçimde virgülle ayrılmış etiketler, "Diğer"de yazılan metin) */
      answers?: Record<string, string>;
    })
  /**
   * İşin sonucu (koordinatörün sonuc_goster aracı): metin kısa açıklama; çıktılar kartta önizlenir
   * (görsel, video, PDF, belge, bağlantı, kod dalı). Kart oluşunca masaüstü bildirimi gider.
   */
  | (ItemBase & { kind: "sonuc"; title: string; items: ResultItem[] });

export type ResultFileType = "gorsel" | "video" | "pdf" | "belge" | "diger";

export type ResultItem =
  /** yol: izinli kökteki mutlak yol (packages/shared/src/sonuc-dosya.ts). */
  | { kind: "dosya"; path: string; name: string; size: number; fileType: ResultFileType }
  | { kind: "baglanti"; url: string; label: string }
  | { kind: "kod"; branch: string; repo?: string; files: string[] };

/** Dosya adından kartta nasıl gösterileceği. */
export function resultFileType(name: string): ResultFileType {
  const u = name.toLowerCase().split(".").pop() ?? "";
  if (["png", "jpg", "jpeg", "webp", "gif", "avif"].includes(u)) return "gorsel";
  if (["mp4", "webm", "mov", "m4v"].includes(u)) return "video";
  if (u === "pdf") return "pdf";
  if (["docx", "doc", "xlsx", "xls", "pptx", "ppt", "md", "txt", "csv", "odt"].includes(u))
    return "belge";
  return "diger";
}

export type ChatQuestionStatus = "bekliyor" | "cevaplandi" | "atlandi" | "iptal";

export interface ChatOption {
  /** Modelin verdiği etiket olduğu gibi (cevap bu etiketle döner). */
  label: string;
  description: string;
}

export interface ChatQuestion {
  question: string;
  /** Kısa etiket (ör. "Renk"). */
  title: string;
  options: ChatOption[];
  multi: boolean;
}

/** "Mavi (Önerilen)" / "Blue (Recommended)" → { ad: "Mavi", onerilen: true }. */
export function optionName(label: string): { name: string; recommended: boolean } {
  const m = /^(.*?)\s*[([]\s*(önerilen|recommended)\s*[)\]]\s*$/i.exec(label);
  return m
    ? { name: m[1]!.trim() || label, recommended: true }
    : { name: label, recommended: false };
}

/** AskUserQuestion girdisi → sohbet soruları (bozuk girdide boş liste). */
export function questionsExtract(input: unknown): ChatQuestion[] {
  const qs = (input as { questions?: unknown })?.questions;
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q: Record<string, unknown>) => {
    if (typeof q?.question !== "string" || !Array.isArray(q.options)) return [];
    const options = q.options.flatMap((o: Record<string, unknown>) =>
      typeof o?.label === "string"
        ? [{ label: o.label, description: typeof o.description === "string" ? o.description : "" }]
        : [],
    );
    return [
      {
        question: q.question,
        title: typeof q.header === "string" ? q.header : "",
        options: options,
        multi: q.multiSelect === true,
      },
    ];
  });
}

/** Koordinatörün yapılacaklar listesi (TaskCreate/TaskUpdate ya da TodoWrite). */
export interface ChatTodo {
  id: string;
  text: string;
  /** Sürerken gösterilen biçim ("Testleri çalıştırıyor"). */
  activeText?: string;
  status: "bekliyor" | "suruyor" | "bitti";
}

export type ChatItemType = ChatItem["kind"];

export interface ThinkingStep {
  /** Adımın tek satırlık özeti. */
  summary: string;
  /** Açılınca gösterilen ayrıntı satırları. */
  detail?: string[];
}

const STEP_SUMMARY_MAX = 120;

/**
 * Düşünme metni → adımlar: boş satırla ayrılan her paragraf bir adım. "**Başlık**" ile başlayan
 * paragrafta başlık özet, kalanı ayrıntı; değilse ilk satır özet (uzunsa kısaltılır, tamamı ayrıntı).
 */
export function thinkingSteps(text: string): ThinkingStep[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const lines = p
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const title = /^\*\*(.+?)\*\*\s*(.*)$/.exec(lines[0] ?? "");
      if (title) {
        const remaining = [title[2], ...lines.slice(1)].filter((s): s is string => !!s);
        return remaining.length
          ? { summary: title[1]!, detail: remaining }
          : { summary: title[1]! };
      }
      const first = lines[0] ?? "";
      if (lines.length === 1 && first.length <= STEP_SUMMARY_MAX) return { summary: first };
      const summary =
        first.length > STEP_SUMMARY_MAX ? `${first.slice(0, STEP_SUMMARY_MAX - 1)}…` : first;
      return { summary: summary, detail: lines };
    });
}

export interface ChatPermission {
  id: string;
  tool: string;
  summary: string;
  detail?: string;
  status: "bekliyor" | "izin" | "ret";
}

/**
 * Konuşmanın bağlamı (2026-10-09): her proje kendi koordinatör oturumunda konuşur; proje seçili
 * değilken genel oturum. `proje` slug'dır (null = genel); `renk` projects.accentColor.
 */
export interface ChatContext {
  project: string | null;
  name: string;
  color: string | null;
}

/**
 * Koordinatör oturumunun bağlam eşiği (token): oturum boştayken aşılınca sohbet özetlenip özetle yeni
 * oturum açılır (koordinator-yoneticisi.ts); arayüzde bu eşikte gösterge renklenir.
 */
export const COORDINATOR_CONTEXT_THRESHOLD = 300_000;

/**
 * Sohbet penceresi (2026-10-30): ekranda yalnız son mesajlar durur; öncesi "Eski mesajları göster" ile
 * sayfa sayfa gelir. Özetlenmiş eski kısım diskteki arşiv dosyasına taşınır (silinmez).
 * Mesaj = araç satırı dışındaki her öğe (araç satırları mesajlarıyla birlikte gelir).
 */
export const CHAT_WINDOW_MESSAGE = 30;
/** "Eski mesajları göster" her basışta bu kadar mesaj getirir. */
export const CHAT_PAGE_MESSAGE = 50;

/** Ekranın en üstü: önceki konuşmanın özeti ve daha eski mesaj olup olmadığı. */
export interface ChatPrevious {
  /** Son sohbet özeti (markdown); oturum yenilenince üretilir. Yoksa null. */
  summary: string | null;
  /** Özetin kapsadığı son öğenin zamanı (ISO). */
  summaryAt: string | null;
  /** Ekrandaki ilk öğeden önce mesaj var mı (veritabanında ya da arşivde). */
  hasOlder: boolean;
}

/**
 * Eskiden yeniye öğe listesinde son `mesaj` mesajlık pencerenin başladığı sıra: pencere bir mesajla
 * başlar, ondan önceki araç satırları önceki sayfaya kalır. Mesaj sayısı yetmezse 0.
 */
export function windowStart(items: readonly { kind: string }[], message: number): number {
  let n = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i]!.kind === "arac") continue;
    if (++n >= message) return i;
  }
  return 0;
}

/**
 * İzin kipi (Claude Code'daki adlarıyla): default her düzenleme ve komutta sorar, acceptEdits dosya
 * düzenlemelerini sormadan yapar, plan yalnız okuyup plan önerir, auto rutin işlerde sormaz.
 */
export type ChatMode = "default" | "acceptEdits" | "plan" | "auto";
export const CHAT_MODES: readonly ChatMode[] = ["default", "acceptEdits", "plan", "auto"];

export function isChatMode(v: unknown): v is ChatMode {
  return typeof v === "string" && (CHAT_MODES as readonly string[]).includes(v);
}

export interface ChatModel {
  /** Oturuma verilen değer (ör. "opus", "claude-fable-5-2"). */
  value: string;
  name: string;
  description: string;
  /** Takma adın (ör. "opus") açıldığı gerçek model kimliği; etiket eşleştirmesi için. */
  resolved?: string;
}

export interface ChatCommand {
  /** Baştaki "/" olmadan. */
  name: string;
  description: string;
  /** Argüman ipucu (ör. "<dosya>"); yoksa boş. */
  hint: string;
  /** Claude Code'un kendi komutu (kullanıcı/proje skill'i değil). */
  builtin?: boolean;
}

/** Yazı kutusundaki seçimlerin kaynağı: oturumun gerçek modeli, kipi ve sunduğu seçenekler. */
export interface ChatSettings {
  model: string;
  mode: ChatMode;
  models: ChatModel[];
  commands: ChatCommand[];
  /** Güncel Claude oturumu; kullanıcı öğesinin `oturum` alanıyla eşitse mesaj düzenlenebilir. */
  session: string | null;
  /** "Derin düşün" anahtarı: açıkken koordinatör turları high, kapalıyken medium effort ile. */
  deepThink: boolean;
}

/** `@` ile anılabilen dosya: çalışma klasörüne göre yol (eğik çizgi "/"). */
export interface ChatFile {
  path: string;
  folder: boolean;
}

/** Sunucu → istemci */
export type ChatServerMessage =
  | {
      t: "gecmis";
      items: ChatItem[];
      running: boolean;
      permissions: ChatPermission[];
      /** Bağlantının konuştuğu oturum (eski sunucu göndermeyebilir: genel say). */
      context?: ChatContext;
      /** Oturumun son asistan turundaki bağlam büyüklüğü (token; 0 = henüz ölçülmedi). */
      contextTokens?: number;
      /** Güncel yapılacaklar listesi (eski sunucu göndermeyebilir). */
      todos?: ChatTodo[];
      /** Pencerenin üstü: önceki konuşmanın özeti, eski mesaj var mı (eski sunucu göndermez). */
      previous?: ChatPrevious;
      /** Model, kip, komutlar (eski sunucu göndermez: seçiciler görünmez). */
      settings?: ChatSettings;
    }
  | { t: "ayarlar"; settings: ChatSettings }
  /** `dosya_ara` cevabı; `kimlik` isteğinkiyle aynı (geç gelen eski cevap atılır). */
  | { t: "dosyalar"; requestId: number; files: ChatFile[] }
  /** İstek yapılamadı (ör. eski oturumdaki mesaj düzenlenemez): kısa, kullanıcıya gösterilir. */
  | { t: "uyari"; text: string }
  /** "Eski mesajları göster" cevabı: `once` kimlikli öğeden önceki sayfa, eskiden yeniye. */
  | { t: "eski"; before: string; items: ChatItem[]; hasOlder: boolean }
  /** Özet değişti (oturum yenilendi): ekrandaki öğeler kalır, yalnız üst satır güncellenir. */
  | { t: "onceki"; summary: string | null; summaryAt: string | null }
  /** Yeni ya da aynı id ile güncellenmiş tam öğe (upsert). */
  | { t: "mesaj"; item: ChatItem }
  /** Akış: id'li asistan öğesinin metnine eklenir. */
  | { t: "parca"; id: string; text: string }
  | { t: "durum"; running: boolean; action?: string; contextTokens?: number }
  | { t: "izin"; permission: ChatPermission }
  | { t: "yapilacaklar"; list: ChatTodo[] };

/** İstemci → sunucu */
export type ChatClientMessage =
  | { t: "gonder"; text: string; attachments?: ChatAttachment[] }
  | { t: "izin_cevap"; id: string; permission: boolean }
  /** Soru kartının cevabı; cevaplar null → Direktör soruyu atladı. */
  | { t: "soru_cevap"; id: string; answers: Record<string, string> | null }
  | { t: "durdur" }
  /** Eski mesajlar: `once` kimlikli öğeden önceki sayfa istenir. */
  | { t: "eski"; before: string }
  /** Elle yeni oturum: sohbet özetlenir, özet + güncel profille temiz oturum açılır (boştayken). */
  | { t: "yeni_oturum" }
  /** "Derin düşün" anahtarı: süren oturuma uygulanır ve sonraki açılışlar için saklanır. */
  | { t: "ayar"; deepThink: boolean }
  /** `@` menüsü: sorguya uyan dosyalar istenir. */
  | { t: "dosya_ara"; requestId: number; query: string }
  /**
   * Mesajı düzenleyip yeniden gönder: konuşma `id` kimlikli kullanıcı mesajından öncesine sarılır,
   * sonrası silinir, `metin` yeni mesaj olarak gider. `metin` yoksa aynı mesaj yeniden gönderilir
   * (yeniden üret).
   */
  | { t: "duzenle"; id: string; text?: string };

export const CHAT_WS_PATH = "/sohbet";

const SLUG = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** Proje slug'ı geçerli mi (ws sorgusu ve oturum adı için). */
export function validProjectSlug(slug: unknown): slug is string {
  return typeof slug === "string" && SLUG.test(slug);
}

/** `taban?proje=<slug>`; proje yoksa (genel oturum) yalnız taban. */
export function withProjectPath(base: string, project?: string | null): string {
  return project && validProjectSlug(project)
    ? `${base}?proje=${encodeURIComponent(project)}`
    : base;
}

/** İstek yolundan taban ve proje: "/sohbet?proje=roblox" → { yol: "/sohbet", proje: "roblox" }. */
export function withProjectPathResolve(url: string | undefined): {
  path: string;
  project: string | null;
} {
  const u = new URL(url ?? "/", "http://x");
  const p = u.searchParams.get("proje");
  return { path: u.pathname, project: validProjectSlug(p) ? p : null };
}

// Kalıcı sohbet öğesindeki eski (Türkçe) alan adları (alan 12). Okurken withNewKeys ile çevrilir;
// yazarken yalnız yeni adlar yazılır. Durum/tür DEĞERLERİ ("bekliyor", "asistan"...) değişmedi.
const CHAT_ATTACHMENT_LEGACY_KEYS: KeyTable = { ad: "name", yol: "path", boyut: "size" };
const CHAT_OPTION_LEGACY_KEYS: KeyTable = { etiket: "label", aciklama: "description" };
const CHAT_QUESTION_LEGACY_KEYS: KeyTable = {
  soru: "question",
  baslik: "title",
  secenekler: { to: "options", keys: CHAT_OPTION_LEGACY_KEYS },
  coklu: "multi",
};
const RESULT_ITEM_LEGACY_KEYS: KeyTable = {
  tur: "kind",
  yol: "path",
  ad: "name",
  boyut: "size",
  dosyaTuru: "fileType",
  etiket: "label",
  dal: "branch",
  depo: "repo",
  dosyalar: "files",
};
export const CHAT_ITEM_LEGACY_KEYS: KeyTable = {
  tur: "kind",
  zaman: "at",
  metin: "text",
  ekler: { to: "attachments", keys: CHAT_ATTACHMENT_LEGACY_KEYS },
  sesli: "voice",
  oturum: "session",
  bitti: "done",
  saniye: "seconds",
  ad: "name",
  ozet: "summary",
  ayrinti: "detail",
  hata: "error",
  kimden: "from",
  sessiz: "silent",
  sorular: { to: "questions", keys: CHAT_QUESTION_LEGACY_KEYS },
  durum: "status",
  cevaplar: "answers",
  baslik: "title",
  ogeler: { to: "items", keys: RESULT_ITEM_LEGACY_KEYS },
};
/** Yapılacaklar listesi (settings tablosunda JSON olarak da durur). */
export const CHAT_TODO_LEGACY_KEYS: KeyTable = {
  metin: "text",
  aktifMetin: "activeText",
  durum: "status",
};
