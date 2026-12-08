// Kenar çubuğundaki "okunmamış" göstergesi: her proje sohbetinin en son okunan öğesi (seq) settings
// tablosunda tek JSON olarak durur (yeniden başlatmada korunur; Electron ve telefon aynı kaydı okur).
// Anahtar proje slug'ı, genel oturum için "" (GENEL_ANAHTAR).
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "./client";
import { chatItems } from "./schema";
import { CHAT_READ_KEY, legacySettingKey } from "@workspace/shared";
import { readSetting, writeSetting } from "./settings";

export const GENERAL_KEY = "";

/**
 * Göstergenin rengi (kullanıcı, 2026-10-29): soru = cevap bekleyen soru kartı (sarı), yeni = diğer her
 * yeni mesaj/bildirim (kırmızı), sonuc = iş bitti / sonuç kartı geldi (yeşil). Öncelik soru > yeni > sonuc.
 */
export type UnreadType = "soru" | "yeni" | "sonuc";
export type UnreadMap = Record<string, UnreadType>;

const PRIORITY: Record<UnreadType, number> = { soru: 3, yeni: 2, sonuc: 1 };

/** Göstergeyi etkileyen öğe özeti (tür + soru kartının durumu). */
export interface ReadingItem {
  tur: string;
  durum?: string | null;
  /** Sessiz sistem notu (oturum yaşam döngüsü; SohbetOge "sistem".sessiz). */
  sessiz?: boolean | null;
}

/**
 * Okunmamış öğelerden göstergenin türü; gösterge gerekmiyorsa null.
 * Öğeler turlara bölünür: kullanıcı mesajı, ekip cevabı ya da sistem bildirimi yeni tur başlatır
 * (koordinatör her birine ayrı cevap verir). Turda bekleyen soru varsa "soru", sonuç kartı varsa
 * "sonuc" (sonucun ardındaki kapanış cümlesi ve onu tetikleyen ekip cevabı aynı turdadır), yoksa "yeni".
 * Tur sonuçları önceliğe göre birleşir. "İş bitti" yalnız sonuç kartından (tur "sonuc") anlaşılır.
 * Sessiz tur: ekip cevabı ("Ekipten N güncelleme", kullanıcı 2026-12-07) ve sessiz sistem notu
 * (oturum kapandı, bağlam yenilendi…) sayılmaz; koordinatörün o turdaki düz cevabı da gösterge
 * çıkarmaz. O turdaki soru ve sonuç kartı yine sayılır.
 */
export function unreadType(items: ReadingItem[]): UnreadType | null {
  let result: UnreadType | null = null;
  let kind: { sayilan: boolean; soru: boolean; sonuc: boolean; sessiz?: boolean } | null = null;
  const close = () => {
    if (!kind?.sayilan) return;
    const t: UnreadType = kind.soru ? "soru" : kind.sonuc ? "sonuc" : "yeni";
    if (!result || PRIORITY[t] > PRIORITY[result]) result = t;
  };
  for (const o of items) {
    if (o.tur === "kullanici" || o.tur === "ekip" || o.tur === "sistem") {
      close();
      kind = {
        sayilan: false,
        soru: false,
        sonuc: false,
        sessiz: o.tur === "ekip" || (o.tur === "sistem" && !!o.sessiz),
      };
    }
    kind ??= { sayilan: false, soru: false, sonuc: false };
    switch (o.tur) {
      case "asistan":
      case "sistem":
        if (!kind.sessiz) kind.sayilan = true;
        break;
      case "sonuc":
        kind.sayilan = true;
        kind.sonuc = true;
        break;
      case "soru":
        // Cevaplanmış/atlanmış soru kartı tek başına yeni mesaj sayılır (yeni kart düştü).
        kind.sayilan = true;
        if (o.durum === "bekliyor") kind.soru = true;
        break;
      // kullanici (kullanıcının kendi sözü), ekip (sessiz tur) ve arac (araç satırı) gösterge çıkarmaz.
    }
  }
  close();
  return result;
}

export function chatReadRead(db: Db): Record<string, number> | null {
  const v = readSetting(db, CHAT_READ_KEY);
  if (!v) return null;
  try {
    const o: unknown = JSON.parse(v);
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    return Object.fromEntries(
      Object.entries(o).filter((e): e is [string, number] => Number.isInteger(e[1])),
    );
  } catch {
    return null;
  }
}

function chatReadWrite(db: Db, record: Record<string, number>): void {
  const value = JSON.stringify(record);
  writeSetting(db, CHAT_READ_KEY, value);
}

const key = (project: string | null) => project ?? GENERAL_KEY;
const projectCondition = (a: string) =>
  a === GENERAL_KEY ? isNull(chatItems.project) : eq(chatItems.project, a);

/** Her oturumun en büyük seq'i (anahtar: slug, genel ""). */
function lastSeqs(db: Db): Record<string, number> {
  const lines = db
    .select({ proje: chatItems.project, seq: sql<number>`max(${chatItems.seq})` })
    .from(chatItems)
    .groupBy(chatItems.project)
    .all();
  return Object.fromEntries(lines.map((r) => [key(r.proje), Number(r.seq)]));
}

/**
 * İlk kullanımda geçmiş okunmuş sayılır (her şey birden "yeni" görünmesin): kayıt yoksa tüm
 * oturumlar şu anki son öğelerinden başlatılır.
 */
function recordPrepare(db: Db): Record<string, number> {
  const existing = chatReadRead(db);
  if (existing) return existing;
  const first = lastSeqs(db);
  chatReadWrite(db, first);
  return first;
}

/**
 * Sohbet okundu: `ogeId` verilirse o öğeye kadar, yoksa oturumun son öğesine kadar. Geri gitmez
 * (eski sekmeden gelen geç istek yeni okumayı silmez). Yazılan seq döner.
 */
export function chatRead(db: Db, project: string | null, itemId?: string): number {
  const a = key(project);
  const record = recordPrepare(db);
  const condition = itemId
    ? and(projectCondition(a), eq(chatItems.itemId, itemId))
    : projectCondition(a);
  const seq = Number(
    db
      .select({ seq: sql<number>`max(${chatItems.seq})` })
      .from(chatItems)
      .where(condition)
      .get()?.seq ?? 0,
  );
  const newValue = Math.max(record[a] ?? 0, seq);
  if (newValue !== record[a]) chatReadWrite(db, { ...record, [a]: newValue });
  return newValue;
}

/** Ucuz değişiklik imzası: son öğeler, okuma kaydı ve bekleyen soru sayısı. */
export function unreadSignature(db: Db): string {
  const r = db.get<{ sig: string }>(sql`
    select
      (select coalesce(group_concat(coalesce(project, '') || ':' || s, ','), '')
         from (select project, max(seq) as s from chat_items group by project)) || '|' ||
      (select count(*) from chat_items
         where kind = 'soru' and coalesce(json_extract(data, '$.status'), json_extract(data, '$.durum')) = 'bekliyor') || '|' ||
      coalesce((select value from settings where key = ${CHAT_READ_KEY}), (select value from settings where key = ${legacySettingKey(CHAT_READ_KEY)}), '')
      as sig
  `);
  return r?.sig ?? "";
}

/** Okunmamışı olan oturumlar ve gösterge türü (anahtar: slug, genel ""); oturum başına en yeni `sinir` öğe. */
export function unreadMap(db: Db, limit = 500): UnreadMap {
  const record = recordPrepare(db);
  const end = lastSeqs(db);
  const map: UnreadMap = {};
  for (const [a, s] of Object.entries(end)) {
    const read = record[a] ?? 0;
    if (s <= read) continue;
    const items = db
      .select({
        tur: chatItems.kind,
        durum: sql<string | null>`case when ${chatItems.kind} = 'soru'
          then coalesce(json_extract(${chatItems.data}, '$.status'), json_extract(${chatItems.data}, '$.durum')) end`,
        sessiz: sql<number | null>`case when ${chatItems.kind} = 'sistem'
          then coalesce(json_extract(${chatItems.data}, '$.silent'), json_extract(${chatItems.data}, '$.sessiz')) end`,
      })
      .from(chatItems)
      .where(and(projectCondition(a), gt(chatItems.seq, read)))
      .orderBy(desc(chatItems.seq))
      .limit(limit)
      .all()
      .reverse();
    const t = unreadType(items.map((o) => ({ ...o, sessiz: !!o.sessiz })));
    if (t) map[a] = t;
  }
  return map;
}
