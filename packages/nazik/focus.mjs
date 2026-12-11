// Odak modu ("Ben test ediyorum", 2026-11-02): kullanıcı kendi testini yaparken makine boş kalsın.
// Açıkken askıya alınabilen ağır işler (render) duraklar, yeni ağır iş başlamaz (kullanıcının işi
// hariç: `nazik calistir --kullanici`); askıya alınamayan iş (build, test) biter, ardından yenisi gelmez.
// Durum tek dosyada: { acildi, bitis, acan }. Süre dolunca kendiliğinden kapalı sayılır: ayrı bir
// zamanlayıcı yok, her okuyan `bitis`e bakar (duraklayan işler ~1 sn içinde kaldığı yerden sürer).
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { writeAtomic } from "./write-json.mjs";
import { dataPath } from "./root.mjs";

export const FOCUS_FILE = () =>
  (process.env.THROTTLE_FOCUS ?? process.env.NAZIK_ODAK) || dataPath("nazik-odak.json");
export const FOCUS_DEFAULT_MINUTES = 30;
/** Unutulan odak ekibi saatlerce bekletmesin. */
export const FOCUS_MAX_MINUTES = 240;

/**
 * Odak durumu. Süresi dolmuş kayıt kapalı sayılır (`doldu: true`).
 * @returns {{ acik: boolean, acildi?: string, bitis?: string, kalanMs?: number, acan?: string, doldu?: boolean }}
 */
export function readFocus(path = FOCUS_FILE(), now = Date.now()) {
  let o;
  try {
    o = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return { acik: false };
  }
  const end = Date.parse(o?.bitis);
  if (!Number.isFinite(end)) return { acik: false };
  const record = { acildi: o.acildi, bitis: o.bitis, ...(o.acan ? { acan: o.acan } : {}) };
  if (end <= now) return { acik: false, doldu: true, ...record };
  return { acik: true, kalanMs: end - now, ...record };
}

/** Odak açık mı (sıra kararları için kısa yol). */
export const isFocusOn = (path = FOCUS_FILE(), now = Date.now()) => readFocus(path, now).acik;

/** Dakika değeri: boş → varsayılan; 1..ODAK_EN_COK_DK dışı ya da sayı değilse hata. */
export function focusMinutes(v) {
  if (v === undefined || v === null || v === "") return FOCUS_DEFAULT_MINUTES;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1 || n > FOCUS_MAX_MINUTES)
    throw new Error(`odak süresi 1–${FOCUS_MAX_MINUTES} dk olmalı: ${v}`);
  return n;
}

/** Odağı açar (açıksa süresini yeniler). */
export function openFocus(minutes, { acan: opener, path = FOCUS_FILE(), now = Date.now() } = {}) {
  const duration = focusMinutes(minutes);
  mkdirSync(dirname(path), { recursive: true });
  const record = {
    acildi: new Date(now).toISOString(),
    bitis: new Date(now + duration * 60_000).toISOString(),
    ...(opener ? { acan: opener } : {}),
  };
  writeAtomic(path, record);
  return readFocus(path, now);
}

/** Odağı kapatır; açık mıydı döner. */
export function closeFocus({ path = FOCUS_FILE(), now = Date.now() } = {}) {
  const wasOpen = readFocus(path, now).acik;
  rmSync(path, { force: true });
  return wasOpen;
}

/** "22 dk" / "45 sn" (kalan süre metni). */
export function durationText(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} sn`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} dk` : `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`;
}

/** Tek satır durum ("açık · 22 dk kaldı · bitiş 14:52" / "kapalı"). */
export function focusText(o = readFocus()) {
  if (!o.acik) return "kapalı";
  const clockText = new Date(o.bitis).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `açık · ${durationText(o.kalanMs)} kaldı · bitiş ${clockText}${o.acan ? ` · açan: ${o.acan}` : ""}`;
}
