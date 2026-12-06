// Durum ve Teslimler panellerinin verisi: kuyruk, ekip etkinliği ve teslim dosyalarından KPI'lar,
// günlük seriler ve dağılımlar. Saf: girdiler dışarıdan verilir (test edilebilir).
import type { QueueItem } from "@workspace/db";
import type { Delivery } from "./deliveries";
import {
  dailyBreakdown,
  dailySeries,
  trend,
  byType,
  type FileType,
  type DailyBreakdown,
  type Trend,
} from "./panel-data";

export const SERIES_DAY = 14;

export interface Kpi {
  deger: number;
  seri: number[];
  trend: Trend;
}

const kpi = (times: (string | null | undefined)[], now: number, value?: number): Kpi => {
  const series = dailySeries(times, SERIES_DAY, now);
  const t = trend(series);
  return { deger: value ?? t.simdi, seri: series, trend: t };
};

export interface StatusData {
  suren: Kpi;
  biten: Kpi;
  onay: Kpi;
  teslim: Kpi;
  /** Günlük kapanan işler: biten ve takılan. */
  akis: DailyBreakdown[];
}

export function statusData(items: QueueItem[], deliveries: Delivery[], now: number): StatusData {
  const of = (s: QueueItem["status"]) => items.filter((i) => i.status === s);
  const closing = items.filter((i) => i.status === "bitti" || i.status === "takildi");
  return {
    suren: kpi(
      items.map((i) => i.startedAt),
      now,
      of("suruyor").length,
    ),
    biten: kpi(
      of("bitti").map((i) => i.finishedAt),
      now,
    ),
    onay: kpi(
      of("onay_bekliyor").map((i) => i.finishedAt),
      now,
      of("onay_bekliyor").length,
    ),
    teslim: kpi(
      deliveries.map((d) => d.modifiedAt),
      now,
    ),
    akis: dailyBreakdown(
      closing,
      (i) => i.finishedAt,
      (i) => i.status,
      SERIES_DAY,
      now,
    ),
  };
}

export interface DeliveryData {
  toplam: number;
  hafta: Kpi;
  proje: number;
  boyut: number;
  /** Günlük teslim, projeye göre. */
  gunluk: DailyBreakdown[];
  projeler: { anahtar: string; etiket: string; renk: string | null }[];
  turler: { tur: FileType; n: number }[];
}

export function deliveryData(files: Delivery[], now: number): DeliveryData {
  const projects = new Map<string, { anahtar: string; etiket: string; renk: string | null }>();
  for (const f of files)
    if (!projects.has(f.project))
      projects.set(f.project, { anahtar: f.project, etiket: f.projectName, renk: f.accentColor });
  return {
    toplam: files.length,
    hafta: kpi(
      files.map((f) => f.modifiedAt),
      now,
    ),
    proje: projects.size,
    boyut: files.reduce((t, f) => t + f.size, 0),
    gunluk: dailyBreakdown(
      files,
      (f) => f.modifiedAt,
      (f) => f.project,
      SERIES_DAY,
      now,
    ),
    projeler: [...projects.values()],
    turler: byType(files.map((f) => f.name)),
  };
}
