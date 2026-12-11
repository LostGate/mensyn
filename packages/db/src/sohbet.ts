// Koordinatör sohbeti kaydı: öğeler (SohbetOge) JSON olarak saklanır; aynı kimlik güncellenir.
// Her proje kendi koordinatör oturumunda konuşur (2026-10-09): öğe oturumun projesiyle (slug) yazılır,
// proje null = genel oturum.
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { CHAT_ITEM_LEGACY_KEYS, withNewKeys, type ChatItem } from "@workspace/shared";
import type { Db } from "./client";
import { chatItems } from "./schema";

/** Kayıttaki JSON'u okur; eski (Türkçe) alan adları yeni adlara çevrilir. */
export function readChatItem(data: string): ChatItem {
  return withNewKeys<ChatItem>(JSON.parse(data), CHAT_ITEM_LEGACY_KEYS);
}

const projectCondition = (project: string | null) =>
  project === null ? isNull(chatItems.project) : eq(chatItems.project, project);

export function upsertChatItem(db: Db, item: ChatItem, project: string | null = null): void {
  const data = JSON.stringify(item);
  db.insert(chatItems)
    .values({ itemId: item.id, at: item.at, kind: item.kind, data: data, project: project })
    .onConflictDoUpdate({ target: chatItems.itemId, set: { data: data, kind: item.kind } })
    .run();
}

/** Son `limit` öğe, eskiden yeniye. proje: slug, null = genel oturum, verilmezse tüm oturumlar. */
export function listChatItems(db: Db, limit = 300, project?: string | null): ChatItem[] {
  return db
    .select({ veri: chatItems.data })
    .from(chatItems)
    .where(project === undefined ? undefined : projectCondition(project))
    .orderBy(desc(chatItems.seq))
    .limit(limit)
    .all()
    .reverse()
    .map((r) => readChatItem(r.veri));
}

/** Sıra numarasıyla öğe (arşiv ve sayfalama için). */
export interface ChatLine {
  seq: number;
  oge: ChatItem;
}

/** Sıra numarası `once`ten küçük son `limit` satır (once null: en sondan), eskiden yeniye. */
export function chatRowsBefore(
  db: Db,
  project: string | null,
  before: number | null,
  limit: number,
): ChatLine[] {
  return db
    .select({ seq: chatItems.seq, veri: chatItems.data })
    .from(chatItems)
    .where(
      before === null
        ? projectCondition(project)
        : and(projectCondition(project), lt(chatItems.seq, before)),
    )
    .orderBy(desc(chatItems.seq))
    .limit(limit)
    .all()
    .reverse()
    .map((r) => ({ seq: r.seq, oge: readChatItem(r.veri) }));
}

/** Oturumun en eski `limit` satırı (sıra `alti`ndan küçük), eskiden yeniye: arşive taşıma için. */
export function chatFirstLines(
  db: Db,
  project: string | null,
  under: number,
  limit: number,
): ChatLine[] {
  return db
    .select({ seq: chatItems.seq, veri: chatItems.data })
    .from(chatItems)
    .where(and(projectCondition(project), lt(chatItems.seq, under)))
    .orderBy(asc(chatItems.seq))
    .limit(limit)
    .all()
    .map((r) => ({ seq: r.seq, oge: readChatItem(r.veri) }));
}

/** Öğenin bu oturumdaki sıra numarası; yoksa (arşivde ya da başka oturumda) null. */
export function chatSeq(db: Db, project: string | null, itemId: string): number | null {
  const r = db
    .select({ seq: chatItems.seq })
    .from(chatItems)
    .where(and(projectCondition(project), eq(chatItems.itemId, itemId)))
    .get();
  return r?.seq ?? null;
}

/** Arşive yazılmış satırları kaldırır: oturumun sırası `enFazla` dahil öncesi. */
export function chatLinesRemove(db: Db, project: string | null, maxSeq: number): number {
  return db
    .delete(chatItems)
    .where(and(projectCondition(project), lte(chatItems.seq, maxSeq)))
    .run().changes;
}

/** Kimliğiyle tek öğe ve oturum içi sırası; yoksa null. */
export function chatItem(
  db: Db,
  project: string | null,
  itemId: string,
): { seq: number; oge: ChatItem } | null {
  const r = db
    .select({ seq: chatItems.seq, veri: chatItems.data })
    .from(chatItems)
    .where(and(projectCondition(project), eq(chatItems.itemId, itemId)))
    .get();
  return r ? { seq: r.seq, oge: readChatItem(r.veri) } : null;
}

/** Konuşmayı geri sarar: oturumun sırası `enAz` dahil sonrası silinir (mesaj düzenleme). */
export function chatLinesLaterRemove(db: Db, project: string | null, minSeq: number): number {
  return db
    .delete(chatItems)
    .where(and(projectCondition(project), gte(chatItems.seq, minSeq)))
    .run().changes;
}

/** Özetleme için: bir zamandan (ISO, hariç) sonraki öğeler, eskiden yeniye. */
export function chatItemsLater(
  db: Db,
  project: string | null,
  later: string | null,
  limit = 2000,
): ChatItem[] {
  return db
    .select({ veri: chatItems.data })
    .from(chatItems)
    .where(
      later ? and(projectCondition(project), gt(chatItems.at, later)) : projectCondition(project),
    )
    .orderBy(desc(chatItems.seq))
    .limit(limit)
    .all()
    .reverse()
    .map((r) => readChatItem(r.veri));
}

/**
 * Yarıda kalmış (akışı kesilmiş) asistan öğelerini ve cevap bekleyen soru kartlarını kapatır: servis
 * yeniden başlayınca (soruyu soran oturum artık cevap bekleyemez).
 */
export function closeOpenChatItems(db: Db, project?: string | null): number {
  const condition =
    project === undefined
      ? sql``
      : project === null
        ? sql`and project is null`
        : sql`and project = ${project}`;
  const r = db.run(sql`
    update ${chatItems}
    set data = json_set(data, '$.done', json('true'))
    where kind in ('asistan', 'dusunme') and coalesce(json_extract(data, '$.done'), json_extract(data, '$.bitti')) = 0
    ${condition}
  `);
  const s = db.run(sql`
    update ${chatItems}
    set data = json_set(data, '$.status', 'iptal')
    where kind = 'soru' and coalesce(json_extract(data, '$.status'), json_extract(data, '$.durum')) = 'bekliyor'
    ${condition}
  `);
  return r.changes + s.changes;
}

/** `sonra` (ISO) zamanından beri sohbeti olan proje oturumlarının slug'ları (genel hariç). */
export function activeChatProjects(db: Db, later: string): string[] {
  return db
    .selectDistinct({ proje: chatItems.project })
    .from(chatItems)
    .where(and(isNotNull(chatItems.project), gt(chatItems.at, later)))
    .all()
    .map((r) => r.proje as string);
}

/** En son sonuç kartı (masaüstü bildirimi için): kimlik, başlık ve oturumun projesi. */
export function lastResultItem(
  db: Db,
): { id: string; title: string; project: string | null } | null {
  const r = db
    .select({ veri: chatItems.data, proje: chatItems.project })
    .from(chatItems)
    .where(eq(chatItems.kind, "sonuc"))
    .orderBy(desc(chatItems.seq))
    .limit(1)
    .get();
  if (!r) return null;
  const item = readChatItem(r.veri) as Extract<ChatItem, { kind: "sonuc" }>;
  return { id: item.id, title: item.title, project: r.proje };
}
