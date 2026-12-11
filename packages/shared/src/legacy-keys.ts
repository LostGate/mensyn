// Kalıcı JSON'daki eski (Türkçe) anahtarlar için çift okuma katmanı (alan 12).
// Kural: okurken eski anahtar da kabul edilir, yazarken yalnız yeni anahtar yazılır. Aynı kayıtta iki
// ad birden varsa yeni ad kazanır (eski kod eski adı, yeni kod yeni adı yazmış olabilir; yeni olan
// daha tazedir). Tablo `eski → yeni` biçimindedir ve iç içe nesneler için alt tablo alabilir.

/** `eski → yeni` anahtar tablosu. Değer bir dizeyse yalnız ad değişir; nesneyse alt alanlar da çevrilir. */
export type KeyTable = { readonly [oldKey: string]: string | KeyRule };

export interface KeyRule {
  /** Yeni ad (verilmezse ad aynı kalır, yalnız içerik çevrilir). */
  readonly to?: string;
  /** Değer (ya da dizinin her öğesi) için alt tablo. */
  readonly keys?: KeyTable;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function convertValue(value: unknown, keys: KeyTable | undefined): unknown {
  if (!keys) return value;
  if (Array.isArray(value)) return value.map((v) => convertValue(v, keys));
  if (isPlainObject(value)) return withNewKeys(value, keys);
  return value;
}

/** Yeni adı bilinen tüm alanların alt tablolarını yeni ada göre de bulabilmek için ters dizin. */
function rulesByNewName(table: KeyTable): Map<string, KeyRule> {
  const out = new Map<string, KeyRule>();
  for (const [oldKey, rule] of Object.entries(table)) {
    if (typeof rule === "string") continue;
    out.set(rule.to ?? oldKey, rule);
  }
  return out;
}

/**
 * Nesnenin eski anahtarlarını yeni adlarına çevirir (iç içe tablolarla birlikte). Bilinmeyen anahtarlar
 * olduğu gibi kalır; girdi değiştirilmez. Nesne olmayan girdi aynen döner.
 */
export function withNewKeys<T = Record<string, unknown>>(value: unknown, table: KeyTable): T {
  if (Array.isArray(value)) return value.map((v) => withNewKeys(v, table)) as T;
  if (!isPlainObject(value)) return value as T;
  const byNew = rulesByNewName(table);
  const out: Record<string, unknown> = {};
  // Önce yeni (ya da tabloda olmayan) anahtarlar: aynı kayıtta ikisi varsa yeni kazanır.
  for (const [k, v] of Object.entries(value)) {
    if (Object.hasOwn(table, k) && newName(table, k) !== k) continue;
    const rule = byNew.get(k) ?? (Object.hasOwn(table, k) ? asRule(table[k]!) : undefined);
    out[k] = convertValue(v, rule?.keys);
  }
  for (const [k, v] of Object.entries(value)) {
    if (!Object.hasOwn(table, k)) continue;
    const to = newName(table, k);
    if (to === k || Object.hasOwn(out, to)) continue;
    out[to] = convertValue(v, asRule(table[k]!).keys);
  }
  return out as T;
}

const asRule = (r: string | KeyRule): KeyRule => (typeof r === "string" ? { to: r } : r);
const newName = (table: KeyTable, oldKey: string): string => asRule(table[oldKey]!).to ?? oldKey;

/** Tek bir alanı yeni adıyla, yoksa eski adıyla okur. */
export function readKey<T = unknown>(
  obj: unknown,
  newKey: string,
  ...oldKeys: string[]
): T | undefined {
  if (!isPlainObject(obj)) return undefined;
  if (Object.hasOwn(obj, newKey)) return obj[newKey] as T;
  for (const k of oldKeys) if (Object.hasOwn(obj, k)) return obj[k] as T;
  return undefined;
}

/** `eski → yeni` tablosunu tersine çevirir (yalnız ad eşlemesi; geri alma ve testler için). */
export function invertKeys(table: KeyTable): Record<string, string> {
  const out: Record<string, string> = {};
  for (const oldKey of Object.keys(table)) out[newName(table, oldKey)] = oldKey;
  return out;
}

/** Nesnenin (iç içe tablolarla) tüm yeni adlarını eski adlarına çevirir; tablo dışı anahtarlar kalır. */
export function withOldKeys<T = Record<string, unknown>>(value: unknown, table: KeyTable): T {
  if (Array.isArray(value)) return value.map((v) => withOldKeys(v, table)) as T;
  if (!isPlainObject(value)) return value as T;
  const byNew = new Map<string, { old: string; rule: KeyRule }>();
  for (const [oldKey, rule] of Object.entries(table))
    byNew.set(newName(table, oldKey), { old: oldKey, rule: asRule(rule) });
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const hit = byNew.get(k);
    out[hit?.old ?? k] = hit?.rule.keys ? withOldKeys(v, hit.rule.keys) : v;
  }
  return out as T;
}

/**
 * Yazma tarafı (alan 12, çift yazım): her yeni adın yanına ESKİ adı da yazar. Eski süreçler ve geri alma
 * hâlâ eski adları okur. Ad değişen alanın değeri iki kopya olur: yeni ad altında yeni biçim, eski ad
 * altında tamamen eski biçim (eski yazıcı kaydı yerinde değiştirince yeni adlarla karışmaz). Ad aynı
 * kalıp içi değişen alanda iki ad aynı nesnede yan yana yazılır. Girdi değiştirilmez.
 */
export function withBothKeys<T = Record<string, unknown>>(value: unknown, table: KeyTable): T {
  if (Array.isArray(value)) return value.map((v) => withBothKeys(v, table)) as T;
  if (!isPlainObject(value)) return value as T;
  const byNew = new Map<string, { old: string; rule: KeyRule }>();
  for (const [oldKey, rule] of Object.entries(table))
    byNew.set(newName(table, oldKey), { old: oldKey, rule: asRule(rule) });
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const hit = byNew.get(k);
    if (!hit) {
      out[k] = v;
    } else if (hit.old === k) {
      out[k] = hit.rule.keys ? withBothKeys(v, hit.rule.keys) : v;
    } else {
      out[k] = v;
      if (!Object.hasOwn(value, hit.old))
        out[hit.old] = hit.rule.keys ? withOldKeys(v, hit.rule.keys) : v;
    }
  }
  return out as T;
}

/**
 * Dosya okuma (alan 12): dosya eski, yeni ya da çift adlı olabilir; kod içi adlar eski kalan dosyalar için
 * hepsini ESKİ (bellek içi) adlara çevirir. Yeni ad kazanır, sonra eskiye döner.
 */
export function storedRead<T = Record<string, unknown>>(raw: unknown, table: KeyTable): T {
  return withOldKeys<T>(withNewKeys(raw, table), table);
}

/**
 * Dosya yazma (alan 12, çift yazım): bellek içi (eski adlı) değeri yeni adlarıyla ve eski adlarıyla birlikte
 * yazılacak biçime çevirir. Yeni adlı süreçler yeni adları, eski süreçler ve geri alma eski adları okur.
 */
export function storedWrite<T = Record<string, unknown>>(value: unknown, table: KeyTable): T {
  return withBothKeys<T>(withNewKeys(value, table), table);
}
