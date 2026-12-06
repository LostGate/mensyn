// Bekleyen özetinin temizliği (Toplantı listesi, masaüstü bildirimi, telefon bildirimi; 2026-12-03).
// Özet terminal ekranından ya da konuşma kaydından gelir; ham terminal metni (ANSI kodu, kutu/blok
// çizimi, Claude Code açılış afişi, alt bilgi satırı) özete girmez. Anlamlı metin kalmazsa null.

/** Özet çıkarılamadığında yazılan sabit metinler (bildirimde "özet yok" sayılır). */
export const PENDING_BACKUP = {
  cevap: "Cevabınızı bekliyor",
  izin: "İzin onayı bekliyor",
  gozden: "Cevapları gözden geçirip gönderin",
} as const;

const BACKUPS: ReadonlySet<string> = new Set(Object.values(PENDING_BACKUP));

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
// eslint-disable-next-line no-control-regex
const AUDIT = /[\x00-\x08\x0b-\x1f\x7f]/g;
/**
 * Terminal süsleri: kutu çizimi (─│╭), blok öğeleri (▐▛█▘), Braille, Claude Code'un imleç ve
 * gösterge işaretleri (❯ ⎿ ⏵ ⏸ ✻ ✶ ✳ ✢ ✽) ve seçim kutuları (☐ ☒).
 */
const DECORATION = /[─-▟⠀-⣿⎿⏴-⏺❯✢-✽☐-☒]/g;
/** Claude Code afişi ve alt bilgi satırları: tek başına özet olamaz. */
const CLAUDE_LINE = [
  /\bClaude Code v\d/i,
  /\bwith (?:low|medium|high|xhigh|max) effort\b/i,
  /·\s*Claude (?:Max|Pro|Team|Enterprise)\b/,
  /\?\s*for shortcuts\b/i,
  /\besc to interrupt\b/i,
  /\(shift\+tab to cycle\)/i,
  /\bctrl\+o to expand\b/i,
  /^\s*Tip:/i,
];

const lineClear = (l: string) => l.replace(ANSI, "").replace(AUDIT, " ").replace(DECORATION, " ");

/** Afiş ya da Claude Code alt bilgi metni mi (süslerden arındırıldıktan sonra). */
export function isClaudeLine(text: string): boolean {
  const t = lineClear(text);
  return CLAUDE_LINE.some((r) => r.test(t));
}

/**
 * Özeti tek satır, sade metne indirir: ANSI ve süs karakterleri silinir, afiş/alt bilgi satırları
 * atılır, boşluklar daraltılır, `max` karakterde kesilir. Anlamlı metin kalmazsa (yalnız süs, yalnız
 * afiş, harf/rakam yok) null.
 */
export function summaryClear(text: string | null | undefined, max = 160): string | null {
  if (!text) return null;
  const lines = text
    .split(/\r?\n/)
    .map(lineClear)
    .filter((l) => l.trim() && !CLAUDE_LINE.some((r) => r.test(l)));
  const t = lines.join(" ").replace(/\s+/g, " ").trim();
  // Süsler silinince ayıraç olarak kalan noktalama ("::", ": ·") ve baştaki/sondaki ayıraçlar.
  const plain = t
    .replace(/(?:\s*[:·]\s*){2,}/g, " · ")
    .replace(/^[\s:·]+|[\s:·]+$/g, "")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(plain)) return null;
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

/** Bildirimde kullanılacak özet: temiz ve sabit yedek metin değilse; yoksa null. */
export function meaningfulSummary(summary: string | null | undefined, max = 160): string | null {
  const t = summaryClear(summary, max);
  return t && !BACKUPS.has(t) ? t : null;
}
