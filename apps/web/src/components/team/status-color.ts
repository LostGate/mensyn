// Ekip kartı durum renkleri (tek kaynak): başlıktaki nokta/etiket, üst kenardaki ışık ve yüz aynı
// aile rengini kullanır (components/face/face-state.ts AILE; renkler globals.css --terminal-*).
import type { BadgeType } from "@/lib/terminal-badge";
import { AILE, STATUS, CALM, type FaceStatus } from "@/components/face/face-state";

/** Durumun CSS rengi (`var(--terminal-…)`); kapalı terminal boşta rengini soluk kullanır. */
export function statusColor(type: BadgeType | FaceStatus): string {
  return AILE[STATUS[type === "kapali" ? "bosta" : type].aile].css;
}

/** Üst kenarda ışık gezen (iş süren) durum mu; onay sabit çizgi, boşta/hata/kapalı ışıksız. */
export function isLive(type: BadgeType | FaceStatus): boolean {
  return type !== "kapali" && !CALM.has(type);
}

/** Kullanıcıyı bekleyen durum: izin onayı ya da düz metinle sorulan soru (nabız + sabit üst çizgi). */
export function waitingForUser(type: BadgeType | FaceStatus): boolean {
  return type === "onay" || type === "cevap";
}
