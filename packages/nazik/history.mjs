// Ağır iş süre geçmişi (2026-11-02, F2): biten her nazik işi `veri\nazik-gecmis.jsonl`'e süresiyle
// yazılır. Tahmin: aynı imzalı (tür · proje · okunur adın ilk 3 sözcüğü) son 10 başarılı koşunun
// medyanı. "Arkada ne var" paneli bunu "genelde ~3 dk sürer" diye gösterir; sahte yüzde yazılmaz.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { dataPath } from "./root.mjs";

export const HISTORY_PATH = () =>
  (process.env.THROTTLE_HISTORY ?? process.env.NAZIK_GECMIS) || dataPath("nazik-gecmis.jsonl");
/** Tahmin için bakılan son koşu sayısı. */
export const RECENT_RUNS = 10;
/** Dosya bu boyutu geçince eski yarısı atılır (sınırsız büyümesin). */
const MAX_BYTES = 512 * 1024;

/** İş imzası (saf): aynı tür işler aynı imzayı alır. */
export function signature({ tur: type, proje: project, etiket: label }) {
  const name = String(label ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .join(" ")
    .toLowerCase();
  return `${type || "is"}·${project || "-"}·${name}`;
}

/** Biten işi geçmişe ekler; hata işi bozmaz. */
export function writeToHistory(record, path = HISTORY_PATH()) {
  try {
    mkdirSync(dirname(path), { recursive: true });
    if (existsSync(path) && statSync(path).size > MAX_BYTES) {
      const lines = readFileSync(path, "utf8").trim().split("\n");
      writeFileSync(path, `${lines.slice(Math.floor(lines.length / 2)).join("\n")}\n`);
    }
    appendFileSync(path, `${JSON.stringify({ imza: signature(record), ...record })}\n`);
  } catch {
    // geçmiş yazılamazsa tahmin yok, iş etkilenmez
  }
}

/** Son okunan dosyanın kayıtları (boyut ve zaman değişmediyse yeniden ayrıştırılmaz). */
let cache = { key: "", records: [] };

/** Geçmiş kayıtları (bozuk satır atlanır). Pencere ve hap sık sorar: dosya değişmediyse önbellekten. */
export function readHistory(path = HISTORY_PATH()) {
  if (!existsSync(path)) return [];
  let key = "";
  try {
    const st = statSync(path);
    key = `${path}|${st.size}|${st.mtimeMs}`;
  } catch {
    return [];
  }
  if (key === cache.key) return cache.records;
  const out = [];
  for (const s of readFileSync(path, "utf8").split("\n")) {
    if (!s.trim()) continue;
    try {
      out.push(JSON.parse(s));
    } catch {
      // yarım satır
    }
  }
  cache = { key: key, records: out };
  return out;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * İmza → tahmini süre (ms; son SON_KOSU başarılı koşunun medyanı) ve koşu sayısı (saf).
 * Hiç başarılı koşusu olmayan imzada düşen koşular kullanılır (`dusen: true`): düşen tam test de
 * sonuna dek koşar, süresi gerçektir (2026-12-03: 19 dk süren günlük tam test düştüğü için sonraki
 * koşu "ilk kez çalışıyor, süresi bilinmiyor" görünüyordu).
 * @param {{ imza: string, sureMs: number, kod?: number }[]} records
 */
export function estimates(records) {
  const successful = new Map();
  const dropped = new Map();
  for (const k of records) {
    if (!(k.sureMs > 0)) continue;
    const by = k.kod === 0 ? successful : dropped;
    const l = by.get(k.imza) ?? [];
    l.push(k.sureMs);
    by.set(k.imza, l);
  }
  const out = new Map();
  for (const [i, l] of dropped) {
    const last = l.slice(-RECENT_RUNS);
    out.set(i, { tahminMs: Math.round(median(last)), kosu: last.length, dropped: true });
  }
  for (const [i, l] of successful) {
    const last = l.slice(-RECENT_RUNS);
    out.set(i, { tahminMs: Math.round(median(last)), kosu: last.length });
  }
  return out;
}

/**
 * Son biten işler, en yeni önce (saf): ad, sahip alanları, süre, sonuç kodu, bitiş anı, günlük adı.
 * @param {any[]} records
 * @param {number} [n]
 */
export function recentFinished(records, n = 6) {
  return records
    .filter((k) => typeof k.bitti === "string" && typeof k.sureMs === "number")
    .slice(-n)
    .reverse();
}
