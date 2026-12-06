// Canlı bağlam dökümü (2026-12-06): Claude Code'un /context'i yalnız komutla ölçülür; kart katmanı
// her model cevabından sonra canlı toplamla (statusline) güncellenir. Sabit kısım (sistem istemi,
// araçlar, MCP, bellek, skill …) son /context ölçümünden olduğu gibi alınır; mesajlar = canlı toplam
// − sabit kısım; boş alan = pencere − toplam − özetleme payı. Yüzdeler yeni pencereye göre.

/** Döküm kategorisi (context-view.tsx ContextCategoryFull ile aynı biçim). */
export interface EstimateCategory {
  ad: string;
  deger: string;
  oran: string;
  renk: string;
  g: "dolu" | "kismi" | "bos" | "pay";
  token: number;
  ertelenmis?: true;
}

export interface EstimateBase {
  toplam: number;
  pencere: number;
  yuzde: number;
  kategoriler: EstimateCategory[];
}

const MESSAGES = /^messages$/i;
const isDeferred = (k: EstimateCategory) => !!k.ertelenmis || /\(deferred\)/i.test(k.ad);
const isUsed = (k: EstimateCategory) => !isDeferred(k) && (k.g === "dolu" || k.g === "kismi");

/** "54.9k" biçimi (Claude Code'un kısa yazımı). */
const short = (n: number) =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n);

/** Yüzde metni Claude Code 2.1.334 gibi tek ondalık: "<0.1%", "0.7%", "16.0%". */
export function ratioText(token: number, window: number): string {
  if (!window) return "";
  const p = (token / window) * 100;
  if (p > 0 && p < 0.1) return "<0.1%";
  return `${p.toFixed(1)}%`;
}

/** Sabit kısım: kullanılan kategorilerin mesajlar dışındaki toplamı. */
export function fixedPart(cats: readonly EstimateCategory[]): number {
  return cats.filter((k) => isUsed(k) && !MESSAGES.test(k.ad)).reduce((n, k) => n + k.token, 0);
}

/**
 * Ölçümü canlı toplama taşır. Canlı toplam ölçümle aynıysa ölçüm olduğu gibi döner (estimated
 * false). Ölçümde "Messages" satırı yoksa eklenir.
 */
export function estimateLive<T extends EstimateBase>(
  base: T,
  live: { total: number; window: number },
): T & { estimated: boolean } {
  const window = live.window || base.pencere;
  // /context değerleri yuvarlı ("53.7k"): aynı yazımdaki fark ölçümün kendisidir.
  if (short(live.total) === short(base.toplam) && window === base.pencere)
    return { ...base, estimated: false };
  const messages = Math.max(0, live.total - fixedPart(base.kategoriler));
  const buffer = base.kategoriler.find((k) => !isDeferred(k) && k.g === "pay")?.token ?? 0;
  const free = Math.max(0, window - live.total - buffer);
  const set = (k: EstimateCategory, token: number): EstimateCategory => ({
    ...k,
    token,
    deger: short(token),
    oran: isDeferred(k) ? k.oran : ratioText(token, window),
  });
  const cats = base.kategoriler.map((k) =>
    isDeferred(k)
      ? k
      : MESSAGES.test(k.ad)
        ? set(k, messages)
        : set(k, k.g === "bos" ? free : k.token),
  );
  if (!cats.some((k) => MESSAGES.test(k.ad)))
    cats.push(
      set({ ad: "Messages", deger: "", oran: "", renk: "", g: "dolu", token: 0 }, messages),
    );
  return {
    ...base,
    toplam: live.total,
    pencere: window,
    yuzde: window ? Math.round((live.total / window) * 100) : 0,
    kategoriler: cats,
    estimated: true,
  };
}
