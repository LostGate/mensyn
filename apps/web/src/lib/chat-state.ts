// Koordinatör sohbetinin istemci durumu: /sohbet ws çerçevelerini tek bir duruma katlar (saf).
import type {
  ChatSettings,
  ChatContext,
  ChatFile,
  ChatPermission,
  ChatItem,
  ChatPrevious,
  ChatServerMessage,
  ChatTodo,
} from "@workspace/shared";
import { CHAT_WS_PATH, withProjectPath } from "@workspace/shared";
import { texts } from "./strings";

export interface ChatState {
  ogeler: ChatItem[];
  izinler: ChatPermission[];
  /** Koordinatörün yapılacaklar listesi (TaskCreate/TodoWrite). */
  yapilacaklar: ChatTodo[];
  calisiyor: boolean;
  eylem?: string;
  /** Sunucunun bildirdiği oturum bağlamı (ilk "gecmis"); eski sunucu göndermezse yok. */
  baglam?: ChatContext;
  /** Oturumun bağlam büyüklüğü (token); 0/yok → gösterilmez. */
  baglamToken?: number;
  /** Pencerenin üstü: önceki konuşmanın özeti ve eski mesaj var mı (eski sunucu göndermez). */
  onceki?: ChatPrevious;
  /** Model, kip, komutlar ve güncel oturum (eski sunucu göndermez: seçiciler görünmez). */
  ayarlar?: ChatSettings;
  /** Son `dosya_ara` cevabı (`@` menüsü); kimlik isteğinkiyle eşleştirilir. */
  dosyaSonucu?: { kimlik: number; dosyalar: ChatFile[] };
  /** Sunucunun son uyarısı; `n` her uyarıda artar (aynı metin yeniden gösterilsin). */
  uyari?: { metin: string; n: number };
}

export const emptyState: ChatState = {
  ogeler: [],
  izinler: [],
  yapilacaklar: [],
  calisiyor: false,
};

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

export function chatReducer(state: ChatState, m: ChatServerMessage): ChatState {
  switch (m.t) {
    case "gecmis":
      return {
        ogeler: m.items,
        izinler: m.permissions ?? [],
        yapilacaklar: m.todos ?? [],
        calisiyor: m.running,
        ...(m.context ? { baglam: m.context } : {}),
        ...(m.contextTokens !== undefined ? { baglamToken: m.contextTokens } : {}),
        ...(m.previous ? { onceki: m.previous } : {}),
        ...((m.settings ?? state.ayarlar) ? { ayarlar: m.settings ?? state.ayarlar } : {}),
      };
    case "eski": {
      // Yalnız ekrandaki ilk öğeye göre istenen sayfa eklenir (geç gelen eski cevap yok sayılır).
      if (state.ogeler[0]?.id !== m.before) return state;
      const existing = new Set(state.ogeler.map((o) => o.id));
      const old = m.items.filter((o) => !existing.has(o.id));
      const previous = state.onceki ?? { summary: null, summaryAt: null, hasOlder: false };
      return {
        ...state,
        ogeler: [...old, ...state.ogeler],
        onceki: { ...previous, hasOlder: m.hasOlder },
      };
    }
    case "onceki":
      return {
        ...state,
        onceki: { hasOlder: false, ...state.onceki, summary: m.summary, summaryAt: m.summaryAt },
      };
    case "mesaj":
      return { ...state, ogeler: upsert(state.ogeler, m.item) };
    case "parca": {
      const i = state.ogeler.findIndex((o) => o.id === m.id);
      if (i < 0) {
        // Açılış mesajı gelmeden parça: akan yeni bir asistan öğesi aç.
        const item: ChatItem = {
          id: m.id,
          at: new Date().toISOString(),
          kind: "asistan",
          text: m.text,
          done: false,
        };
        return { ...state, ogeler: [...state.ogeler, item] };
      }
      const cur = state.ogeler[i]!;
      const items = state.ogeler.slice();
      items[i] = { ...cur, text: cur.text + m.text };
      return { ...state, ogeler: items };
    }
    case "durum":
      return {
        ...state,
        calisiyor: m.running,
        ...(m.action ? { eylem: m.action } : { eylem: undefined }),
        ...(m.contextTokens !== undefined ? { baglamToken: m.contextTokens } : {}),
      };
    case "izin":
      return { ...state, izinler: upsert(state.izinler, m.permission) };
    case "yapilacaklar":
      return { ...state, yapilacaklar: m.list };
    case "ayarlar":
      return { ...state, ayarlar: m.settings };
    case "dosyalar":
      return { ...state, dosyaSonucu: { kimlik: m.requestId, dosyalar: m.files } };
    case "uyari":
      return { ...state, uyari: { metin: m.text, n: (state.uyari?.n ?? 0) + 1 } };
    default:
      return state;
  }
}

/** Seçili projenin sohbet ws yolu: proje yoksa genel oturum (`/sohbet`). */
export const chatPath = (project: string | null | undefined) =>
  withProjectPath(CHAT_WS_PATH, project);

/**
 * Gösterilecek bağlam: sunucunun bildirdiği (o oturumun gerçeği) yoksa sayfadaki seçim. Genel için
 * ad arayüz dilinde "Genel"/"General", renk null (nötr).
 */
export function contextView(
  server: ChatContext | undefined,
  selection: { project: string | null; name?: string | null; color?: string | null },
): ChatContext {
  // Genel oturumun adı sunucudan Türkçe gelebilir; arayüz dilindeki adla gösterilir.
  if (server && server.project === selection.project)
    return server.project ? server : { ...server, name: texts.sohbet.genel };
  return selection.project
    ? {
        project: selection.project,
        name: selection.name ?? selection.project,
        color: selection.color ?? null,
      }
    : { project: null, name: texts.sohbet.genel, color: null };
}

export type Timeline =
  | { tur: "oge"; oge: ChatItem }
  | { tur: "araclar"; id: string; ogeler: Extract<ChatItem, { kind: "arac" }>[] };

/** Art arda araç çağrıları tek grupta toplanır ("3 araç kullanıldı" satırı). */
export function group(items: ChatItem[]): Timeline[] {
  const out: Timeline[] = [];
  for (const o of items) {
    const last = out.at(-1);
    if (o.kind === "arac") {
      if (last?.tur === "araclar") last.ogeler.push(o);
      else out.push({ tur: "araclar", id: o.id, ogeler: [o] });
    } else out.push({ tur: "oge", oge: o });
  }
  return out;
}
