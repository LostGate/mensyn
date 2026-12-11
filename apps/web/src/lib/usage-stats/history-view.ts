// Token geçmişi ekranının verisi (saf): dönem görünümünden grafik serileri, rol kartları, model ve
// token türü dağılımı. Seriler: 6 çalışan (sabit renk sırası), koordinatörler, diğer.
import { MODEL_LABELS } from "@workspace/shared";
import type { PeriodView, Grouping, ScopeStatus } from "./daily";
import { local } from "../language";
import { usageLibText } from "../strings-lib";
import { roleName } from "./windows";

/**
 * Çalışan renkleri: uygulamanın 6 vurgu rengi, dataviz doğrulayıcısında iki temada da komşu
 * çiftlerin renk körlüğü ayrımı en yüksek çıkan sırayla (ΔE ≥ 10): mavi, teal, yeşil, mor, amber, pembe.
 */
export const WORKER_COLORS = [
  "var(--accent-blue)",
  "var(--accent-teal)",
  "var(--accent-green)",
  "var(--accent-purple)",
  "var(--accent-amber)",
  "var(--accent-pink)",
] as const;
export const COORDINATOR_COLOR = "var(--muted-foreground)";
export const OTHER_COLOR = "color-mix(in srgb, var(--muted-foreground) 45%, transparent)";

export interface Series {
  id: string;
  ad: string;
  renk: string;
}

export interface ChartSlice {
  bas: string;
  bit: string;
  /** Seri kimliği → token (seri sırasıyla). */
  degerler: number[];
  toplam: number;
  kapsam: ScopeStatus;
  suruyor: boolean;
}

export interface RoleCard {
  id: string;
  ad: string;
  renk: string;
  toplam: number;
  pay: number;
  /** Dilim başına token (grafikle aynı dilimler). */
  dilimler: number[];
}

export interface HistoryView {
  donem: PeriodView["donem"];
  gruplama: Grouping;
  bas: string;
  bit: string;
  seriler: Series[];
  dilimler: ChartSlice[];
  roller: RoleCard[];
  modeller: { ad: string; toplam: number; pay: number }[];
  turler: { id: "giris" | "yazma" | "cikis"; toplam: number; pay: number }[];
  toplam: number;
  okuma: number;
  gunlukOrtalama: number | null;
  ortalamaGun: number;
  enYogun: PeriodView["enYogun"];
  degisim: number | null;
  /** En çok harcayan (bulgu cümlesi için). */
  lider: { ad: string; pay: number } | null;
  /** Dönemle kesişen ilk eksiksiz kayıt aralığının başı (dönemden önce olabilir); yoksa null. */
  kapsamBaslangici: string | null;
}

function seriesIdentity(role: string): string {
  if (/^calisan\d+$/.test(role)) return role;
  if (/^koordinator(-.+)?$/.test(role)) return "koordinatorler";
  return "diger";
}

/** Etiket listesinde olmayan model kimliği: "claude-opus-5" → "Opus 5", tarih eki atılır. */
export function modelLabel(id: string): string {
  const p = id
    .replace(/^claude-/, "")
    .replace(/-\d{8}$/, "")
    .split("-");
  const name = p.filter((x) => !/^\d+$/.test(x));
  const version = p.filter((x) => /^\d+$/.test(x)).join(".");
  if (name.length === 0) return id;
  const displayName = name
    .map((x) => x.charAt(0).toLocaleUpperCase(local()) + x.slice(1))
    .join(" ");
  return version ? `${displayName} ${version}` : displayName;
}

/** Gösterilecek çalışan sayısı: ekip büyüklüğü ya da verisi olan en yüksek numaralı çalışan (büyüğü). */
export function shownWorkerCount(teamSize: number, ids: readonly string[]): number {
  let n = teamSize;
  for (const id of ids) {
    const m = /^calisan(\d+)$/.exec(id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return n;
}

const share = (x: number, t: number) => (t > 0 ? (x / t) * 100 : 0);

export function historyView(
  g: PeriodView,
  scope: readonly [string, string][],
  projectName: (slug: string) => string | undefined,
  labels: { koordinatorler: string; diger: string },
  /** Ekipteki çalışan sayısı; dönemde verisi olan daha yüksek numaralı (ekipten çıkmış) çalışan da gösterilir. */
  teamSize = 0,
): HistoryView {
  const count = shownWorkerCount(
    teamSize,
    g.roller.map((r) => r.id),
  );
  const series: Series[] = [
    ...Array.from({ length: count }, (_, i) => ({
      id: `calisan${i + 1}`,
      ad: roleName(`calisan${i + 1}`, projectName),
      renk: WORKER_COLORS[i % WORKER_COLORS.length]!,
    })),
    { id: "koordinatorler", ad: labels.koordinatorler, renk: COORDINATOR_COLOR },
    { id: "diger", ad: labels.diger, renk: OTHER_COLOR },
  ];
  const order = new Map(series.map((s, i) => [s.id, i]));

  const slices: ChartSlice[] = g.dilimler.map((d) => {
    const values = series.map(() => 0);
    for (const [role, t] of Object.entries(d.roller))
      values[order.get(seriesIdentity(role))!]! += t;
    return {
      bas: d.bas,
      bit: d.bit,
      degerler: values,
      toplam: d.toplam,
      kapsam: d.kapsam,
      suruyor: d.suruyor,
    };
  });

  // Rol kartları: 6 çalışan her zaman; koordinatörler proje başına; geri kalanı tek "Diğer".
  const card = (id: string, name: string, color: string, roles: string[]): RoleCard => {
    const set = new Set(roles);
    const total = g.roller.filter((r) => set.has(r.id)).reduce((s, r) => s + r.toplam, 0);
    return {
      id,
      ad: name,
      renk: color,
      toplam: total,
      pay: share(total, g.toplam),
      dilimler: g.dilimler.map((d) => roles.reduce((s, r) => s + (d.roller[r] ?? 0), 0)),
    };
  };
  const workers = series.slice(0, count).map((s) => card(s.id, s.ad, s.renk, [s.id]));
  const coordinators = g.roller
    .filter((r) => r.grup === "koordinator" && r.toplam > 0)
    .map((r) => card(r.id, roleName(r.id, projectName), COORDINATOR_COLOR, [r.id]));
  const otherRoles = g.roller
    .filter((r) => r.grup !== "calisan" && r.grup !== "koordinator")
    .map((r) => r.id);
  const other = card("diger", labels.diger, OTHER_COLOR, otherRoles);
  const roles = [
    ...workers.sort((a, b) => b.toplam - a.toplam),
    ...coordinators.sort((a, b) => b.toplam - a.toplam),
    ...(other.toplam > 0 ? [other] : []),
  ];

  // Model adları: bilinmeyen model "Diğer modeller"de birleşir.
  const modelMap = new Map<string, number>();
  for (const m of g.modeller) {
    const name =
      MODEL_LABELS[m.model] ?? (m.model === "?" ? usageLibText.unknownModel : modelLabel(m.model));
    modelMap.set(name, (modelMap.get(name) ?? 0) + m.toplam);
  }

  // Bulgu cümlesi kişiyi söyler: toplu "Diğer" lider sayılmaz.
  const most = [...workers, ...coordinators].sort((a, b) => b.toplam - a.toplam)[0];
  const firstScope = scope.find(([, b]) => b >= g.bas)?.[0] ?? null;

  return {
    donem: g.donem,
    gruplama: g.gruplama,
    bas: g.bas,
    bit: g.bit,
    seriler: series,
    dilimler: slices,
    roller: roles,
    modeller: [...modelMap]
      .map(([name, t]) => ({ ad: name, toplam: t, pay: share(t, g.toplam) }))
      .sort((a, b) => b.toplam - a.toplam),
    turler: (["giris", "yazma", "cikis"] as const).map((id) => ({
      id,
      toplam: g[id],
      pay: share(g[id], g.toplam),
    })),
    toplam: g.toplam,
    okuma: g.okuma,
    gunlukOrtalama: g.gunlukOrtalama,
    ortalamaGun: g.kapsananGun - (scope.some(([a, b]) => g.bit >= a && g.bit <= b) ? 1 : 0),
    enYogun: g.enYogun,
    degisim: g.degisim,
    lider: most && most.toplam > 0 ? { ad: most.ad, pay: Math.round(most.pay) } : null,
    kapsamBaslangici: firstScope,
  };
}

/** Grafik eksen tepesi: en yüksek değerin hemen üstündeki sık adım (1–1,2–1,5–2–2,5–3–4–5–6–8 × 10^n).
 *  1-2-5 yuvarlaması sütunları boşlukta bırakıyordu (ör. 105 M → 200 M); yarısı da okunur kalır. */
export function axisTop(v: number): number {
  if (!(v > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((a) => f <= a + 1e-9) ?? 10;
  return step * exp;
}
