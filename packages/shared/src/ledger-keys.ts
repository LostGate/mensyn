// İş defteri dosyasının (task-ledger.json) eski/yeni alan adları ve okuma-yazma dönüşümü (alan 12).
// Defteri koordinatör, web (okur), CLI ve terminal kancaları (eski kodla çalışabilir) paylaşır.
import { withBothKeys, withNewKeys, type KeyTable } from "./legacy-keys";

/** Eski (Türkçe) alan adları → yeni adlar. */
export const LEDGER_LEGACY_KEYS: KeyTable = {
  surum: "version",
  sonNo: "lastNo",
  isler: {
    to: "tasks",
    keys: {
      rol: "role",
      koordinator: "coordinator",
      proje: "project",
      konu: "topic",
      depo: "repo",
      durum: "status",
      verildi: "givenAt",
      guncellendi: "updatedAt",
      sonuc: "result",
      araDurum: "interimStatus",
      devirNotu: "handoverNote",
      teslimZamani: "deliveredAt",
      devamGeldi: "followUpAt",
      adimlar: { to: "steps", keys: { metin: "text", durum: "status" } },
      baslik: "title",
      soruCevaplandi: "questionAnsweredAt",
      bayatKapandi: "staleClosedAt",
    },
  },
};

export interface LedgerJson {
  lastNo?: number;
  tasks?: Array<Record<string, unknown> & { no: number; updatedAt: number }>;
  [k: string]: unknown;
}

/**
 * Defter JSON'unu yeni adlı biçime çevirir. Defter çift yazılır (`isler` + `tasks`); eski bir süreç yalnız
 * `isler`i (ve `sonNo`yu) değiştirmişse iki dizi ayrışır: kayıt başına `updatedAt` büyük olan kazanır,
 * eşitse yeni ad. Tek diziyse olduğu gibi okunur.
 */
export function ledgerFromJson(json: unknown): LedgerJson | null {
  const v = withNewKeys<LedgerJson | null>(json, LEDGER_LEGACY_KEYS);
  const j = json as Record<string, unknown> | null;
  if (v && j && typeof j === "object" && Array.isArray(j.isler) && Array.isArray(j.tasks)) {
    const old = withNewKeys<LedgerJson>({ isler: j.isler }, LEDGER_LEGACY_KEYS).tasks ?? [];
    const byNo = new Map((v.tasks ?? []).map((t) => [t.no, t] as const));
    for (const t of old) {
      const cur = byNo.get(t.no);
      if (!cur || t.updatedAt > cur.updatedAt) byNo.set(t.no, t);
    }
    v.tasks = [...byNo.values()].sort((x, y) => x.no - y.no);
    if (typeof j.sonNo === "number" && j.sonNo > (v.lastNo ?? 0)) v.lastNo = j.sonNo;
  }
  return v;
}

// alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
export const ledgerToStored = (d: unknown): unknown => withBothKeys(d, LEDGER_LEGACY_KEYS);
