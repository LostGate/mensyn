// Kullanım sayfasının üç penceresi ve tablo satırları (saf): son 5 saat, kota haftası (bilinmiyorsa
// son 7 gün), son 30 gün. Satırlar gruplanır: çalışanlar (6'sı her zaman), koordinatörler, diğer.
import { teamName, MODEL_LABELS } from "@workspace/shared";
import type { WindowSummary, RoleGroup, RoleUsage } from "./scan";
import { usageLibText } from "../strings-lib";

export type Window = "5s" | "hafta" | "30g";
export const WINDOWS: Window[] = ["5s", "hafta", "30g"];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function resolveWindow(v: string | undefined): Window {
  return WINDOWS.includes(v as Window) ? (v as Window) : "5s";
}

/**
 * Pencerenin başlangıcı. Hafta: kotanın sıfırlanma anı biliniyorsa o haftanın başı (sıfırlanma
 * geçmişte kaldıysa yeni hafta o anda başlamıştır); bilinmiyorsa son 7 gün.
 */
export function windowStart(
  p: Window,
  now: number,
  weekReset: string | null,
): { baslangic: number; kotaHaftasi: boolean } {
  if (p === "5s") return { baslangic: now - 5 * HOUR, kotaHaftasi: false };
  if (p === "30g") return { baslangic: now - 30 * DAY, kotaHaftasi: false };
  const s = weekReset ? Date.parse(weekReset) : NaN;
  if (Number.isFinite(s)) {
    const start = s > now ? s - 7 * DAY : s;
    if (start <= now && now - start <= 7 * DAY) return { baslangic: start, kotaHaftasi: true };
  }
  return { baslangic: now - 7 * DAY, kotaHaftasi: false };
}

export interface TableRow extends RoleUsage {
  ad: string;
  /** Ağırlıklı model ("Fable 5.2"); birden çok model varsa "+1" eki. */
  model: string | null;
  /** Önbellek hariç tokenin pencere toplamındaki payı (0–100). */
  pay: number;
}

export interface TableGroup {
  grup: RoleGroup;
  satirlar: TableRow[];
}

const EMPTY = { giris: 0, yazma: 0, okuma: 0, cikis: 0, toplam: 0, yardimci: 0, modeller: [] };

/** Çalışanın görünen adı (çalışan adları); koordinatörün adı proje adından. */
export function roleName(id: string, projectName: (slug: string) => string | undefined): string {
  const n = /^calisan(\d+)$/.exec(id);
  if (n) return teamName(`calisan${n[1]}`);
  if (id === "koordinator") return usageLibText.genel;
  const k = /^koordinator-(.+)$/.exec(id);
  if (k) return projectName(k[1]!) ?? readableSlug(k[1]!);
  if (id === "video-hatti") return usageLibText.videoLine;
  if (id === "sistem") return usageLibText.sistem;
  if (id === "deneme") return usageLibText.attempt;
  if (id === "elle") return usageLibText.elle;
  return id;
}

/** Kayıtlı olmayan (bırakılmış) projenin slug'ı: "stake-oyun" → "Stake oyun". */
function readableSlug(slug: string): string {
  const s = slug.replace(/-/g, " ");
  return s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
}

function modelDisplayName(models: RoleUsage["modeller"]): string | null {
  const first = models[0];
  if (!first || first.model === "?") return null;
  const name = MODEL_LABELS[first.model] ?? first.model;
  // %5'ten küçük model payı (ör. kısa bir yardımcı çağrısı) ek olarak sayılmaz.
  const total = models.reduce((s, m) => s + m.toplam, 0);
  const other = models.slice(1).filter((m) => m.toplam / total >= 0.05).length;
  return other > 0 ? `${name} +${other}` : name;
}

export function tableGroups(
  summary: WindowSummary,
  workerCount: number,
  projectName: (slug: string) => string | undefined,
): TableGroup[] {
  const line = (r: RoleUsage): TableRow => ({
    ...r,
    ad: roleName(r.id, projectName),
    model: modelDisplayName(r.modeller),
    pay: summary.toplam > 0 ? (r.toplam / summary.toplam) * 100 : 0,
  });
  const existing = new Map(summary.satirlar.map((r) => [r.id, r]));
  const workers = Array.from({ length: workerCount }, (_, i) => {
    const id = `calisan${i + 1}`;
    return line(existing.get(id) ?? { id, grup: "calisan", ...EMPTY });
  }).sort((a, b) => b.toplam - a.toplam || a.id.localeCompare(b.id));
  const group = (g: RoleGroup) =>
    summary.satirlar.filter((r) => r.grup === g && r.toplam > 0).map(line);
  const groups: TableGroup[] = [
    { grup: "calisan", satirlar: workers },
    { grup: "koordinator", satirlar: group("koordinator") },
    { grup: "arka-plan", satirlar: [...group("arka-plan"), ...group("elle")] },
  ];
  return groups.filter((g) => g.satirlar.length > 0);
}
