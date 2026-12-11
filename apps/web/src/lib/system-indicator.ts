// Başlık çubuğu sistem göstergesinin saf hesapları (components/system-indicator.tsx): renk tonu,
// dar pencerede kip seçimi, mini grafik yolu, nazik satırı. Okunamayan değer "—"; tahmin yazılmaz.
import type { NazikOzeti, SistemOrnegi } from "@workspace/nazik/meter.mjs";
import { texts } from "./strings";
import { lazy, percent as yuzdeMetni } from "./language";

export type { SistemOrnegi };

const t = lazy(() => texts.sistem);

export type Tone = "normal" | "uyari" | "tehlike";

/** Sıcaklık tonu: nazik eşikleri (sakin değer uyarı, duraklatma eşiği tehlike); okunamazsa normal. */
export function temperatureTone(
  c: number | null,
  threshold: SistemOrnegi["esik"] | undefined,
): Tone {
  if (c === null || !threshold) return "normal";
  if (threshold.tehlike !== null && c >= threshold.tehlike) return "tehlike";
  if (threshold.uyari !== null && c >= threshold.uyari) return "uyari";
  return "normal";
}

export const percent = (v: number | null | undefined) =>
  typeof v === "number" ? yuzdeMetni(v) : t.readFailed;
export const degree = (v: number | null | undefined) =>
  typeof v === "number" ? `${v}°` : t.readFailed;
export const degreeFull = (v: number | null | undefined) =>
  typeof v === "number" ? `${v} °C` : t.readFailed;

export type Mode = "tam" | "kisa" | "simge";
export type Layout = { kip: Mode | null; orta: number };

/** Ölçülmemiş kip için tahmini genişlik (px); ilk çizimden sonra gerçek ölçü kullanılır. */
export const ESTIMATED_WIDTH: Record<Mode, number> = { tam: 210, kisa: 150, simge: 30 };
const MODES: Mode[] = ["tam", "kisa", "simge"];

/**
 * Göstergenin yeri ve kipi: satırdaki öğelerin arasındaki boşluklardan, sığan en geniş kipte, merkezi
 * tercih edilen noktaya (satırın ortası) en yakın konum. Hiçbir boşluğa sığmazsa kip null (gizli).
 * `satir`: yerleşimin sınırları (iç boşluk düşülmüş; sağda pencere düğmeleri payı), `tercih`: ideal merkez.
 */
export function selectLayout(
  line: { sol: number; sag: number },
  preference: number,
  items: { sol: number; sag: number }[],
  width: Partial<Record<Mode, number>>,
  gap = 16,
): Layout {
  const ordered = items.filter((o) => o.sag - o.sol > 0).sort((a, b) => a.sol - b.sol);
  const intervals: [number, number][] = [];
  let cursor = line.sol;
  for (const o of ordered) {
    if (o.sol > cursor) intervals.push([cursor, o.sol]);
    cursor = Math.max(cursor, o.sag);
  }
  if (line.sag > cursor) intervals.push([cursor, line.sag]);
  for (const mode of MODES) {
    const w = width[mode] ?? ESTIMATED_WIDTH[mode];
    let en: number | null = null;
    for (const [sol, right] of intervals) {
      // kenardaki aralıkta satır sınırına boşluk gerekmez, öğeye komşu kenarda gerekir
      const a = sol + (sol === line.sol ? 0 : gap) + w / 2;
      const b = right - (right === line.sag ? 0 : gap) - w / 2;
      if (a > b) continue;
      // tam piksele, aralığın içinde kalarak yuvarla (yarım piksel de taşmasın)
      const x = Math.min(Math.floor(b), Math.max(Math.ceil(a), Math.round(preference)));
      if (x < a || x > b) continue;
      if (en === null || Math.abs(x - preference) < Math.abs(en - preference)) en = x;
    }
    if (en !== null) return { kip: mode, orta: en };
  }
  return { kip: null, orta: preference };
}

/**
 * Son 60 sn'lik mini grafik: çizgi ve alan yolu (0–100 ölçek, zamana göre; boşlukta çizgi kopar).
 * @param anahtar "cpu" | "gpu"
 */
export function chartPath(
  examples: SistemOrnegi[],
  key: "cpu" | "gpu",
  now: number,
  g = 120,
  y = 28,
  durationMs = 60_000,
  intervalMs = 2000,
) {
  let line = "";
  let field = "";
  let part: [number, number][] = [];
  let beforeT: number | null = null;
  const finish = () => {
    if (part.length) {
      const d = part
        .map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`)
        .join("");
      line += d;
      const first = part[0]!;
      const last = part[part.length - 1]!;
      field += `${d}L${last[0].toFixed(1)},${y}L${first[0].toFixed(1)},${y}Z`;
    }
    part = [];
  };
  for (const o of examples) {
    const v = o[key];
    const disconnected = beforeT !== null && o.t - beforeT > intervalMs * 2.5;
    if (v === null || disconnected) finish();
    beforeT = o.t;
    if (v === null) continue;
    const px = Math.max(0, Math.min(g, ((o.t - (now - durationMs)) / durationMs) * g));
    // çizgi kalınlığı kenarda kesilmesin: 1 px iç boşluk
    const py = 1 + (1 - Math.max(0, Math.min(100, v)) / 100) * (y - 2);
    part.push([px, py]);
  }
  finish();
  return { line, alan: field };
}

/** Ortalama ve en yüksek (son 60 sn); veri yoksa null. */
export function summary(examples: SistemOrnegi[], key: "cpu" | "gpu") {
  const v = examples.map((o) => o[key]).filter((x): x is number => typeof x === "number");
  if (!v.length) return { ort: null, most: null };
  return { ort: Math.round(v.reduce((a, b) => a + b, 0) / v.length), most: Math.max(...v) };
}

type Worker = NazikOzeti["calisan"][number] & { sahipAdi?: string };

/** nazik slotunun satırı: çalışan iş ve (varsa) duraklama nedeni. */
export function throttleStatus(
  n: (Omit<NazikOzeti, "calisan"> & { calisan: Worker[] }) | null | undefined,
  threshold: SistemOrnegi["esik"] | undefined,
  taskName: (g: { etiket: string; tur?: string }) => string,
): { is: string | null; neden: string | null; ton: Tone }[] {
  if (!n || !n.calisan.length) return [];
  return n.calisan.map((g) => {
    const is = t.calisiyor(g.sahipAdi ?? "", taskName(g)).replace(/^ · /, "");
    if (g.sicak)
      return {
        is,
        neden:
          g.tur === "test"
            ? t.hotThrottled(g.sicak)
            : t.hotStopped(g.sicak, threshold?.uyari ?? null),
        ton: "tehlike" as const,
      };
    if (g.durum === "duraklatildi")
      return { is, neden: t.duraklatildi(g.duraklatan), ton: "uyari" as const };
    return { is, neden: null, ton: "normal" as const };
  });
}
