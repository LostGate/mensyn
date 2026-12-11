"use client";
// Token geçmişi (2026-11-26): dönem seçici, dönem özeti, toplamın zaman grafiği (çalışana göre
// yığılmış sütunlar), kim ne kadar (küçük çoklu grafikler) ve model/token türü dağılımı.
// Taralı dilim: kayıt eksik (Claude Code 30 gün saklar; arşiv öncesi yalnız kalan oturumlar).
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId, useState, useTransition, type CSSProperties } from "react";
import { ChartCard } from "@/components/panel/chart-card";
import { InfoTip } from "@/components/panel/info-tip";
import { panelSurface } from "@/components/panel/tone";
import {
  axisTop,
  type HistoryView,
  type ChartSlice,
  type Series,
} from "@/lib/usage-stats/history-view";
import { PERIODS, type Period, type Grouping } from "@/lib/usage-stats/daily";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { shortNumber, lazy, local, percent as yuzdeMetni } from "@/lib/language";

const t = lazy(() => texts.kullanim.gecmis);

// ---- tarih biçimleri (arayüz dilinde, lib/dil.ts yerel) ----

const date = (day: string) => new Date(`${day}T12:00:00`);
const dayMonth = (day: string) =>
  date(day).toLocaleDateString(local(), { day: "numeric", month: "short" });
const dayMonthYear = (day: string) =>
  date(day).toLocaleDateString(local(), { day: "numeric", month: "long", year: "numeric" });
const monthName = (day: string) => date(day).toLocaleDateString(local(), { month: "short" });
const monthYear = (day: string) =>
  date(day).toLocaleDateString(local(), { month: "long", year: "numeric" });

function sliceName(d: { bas: string; bit: string }, g: Grouping): string {
  if (g === "gun")
    return date(d.bas).toLocaleDateString(local(), {
      day: "numeric",
      month: "long",
      weekday: "long",
    });
  if (g === "ay") return monthYear(d.bas);
  return d.bas === d.bit ? dayMonth(d.bas) : `${dayMonth(d.bas)} – ${dayMonth(d.bit)}`;
}

function axisLabel(d: ChartSlice, g: Grouping, i: number, n: number): string | null {
  if (g === "ay") return monthName(d.bas);
  const step = g === "gun" ? (n <= 7 ? 1 : 5) : n <= 13 ? 2 : 4;
  // Son dilimden geriye sayılır: en yeni dilim her zaman etiketli.
  if ((n - 1 - i) % step !== 0) return null;
  if (g === "gun" && n <= 7) return date(d.bas).toLocaleDateString(local(), { weekday: "short" });
  return dayMonth(d.bas);
}

const full = (n: number) => n.toLocaleString(local());

/** lib/usage shortTokens biçimi + milyar (o modül sunucuya bağlı, istemciye alınamaz). Milyar açık yazılır. */
const shortTokens = (n: number): string => shortNumber(n, true);

/** Kısaltılmış sayı; üzerine gelince tam token sayısı. */
function Short({ n }: { n: number }) {
  return <span title={`${full(n)} token`}>{shortTokens(n)}</span>;
}

/** Kayıt eksik dilimin taraması: 135°, ikincil yazı renginin %25'i (iki temada da seçilir). */
const SCAN_COLOR = "color-mix(in srgb, var(--muted-foreground) 25%, transparent)";
const SCAN: CSSProperties = {
  backgroundImage: `repeating-linear-gradient(135deg, ${SCAN_COLOR} 0 1.5px, transparent 1.5px 6px)`,
};

// ---- dönem seçici: sayfa yeniden çizilirken eski grafik soluk durur (iskelet yok) ----

function PeriodSelector({
  value,
  bekliyor: waiting,
  start,
}: {
  value: Period;
  bekliyor: boolean;
  start: (f: () => void) => void;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  // Tıklanan dönem hemen seçili görünür; sayfa gelene kadar eski grafik soluk kalır.
  const [selected, setSelected] = useState(value);
  if (!waiting && selected !== value) setSelected(value);
  const select = (d: Period) => {
    setSelected(d);
    const p = new URLSearchParams(params.toString());
    if (d === "30g") p.delete("donem");
    else p.set("donem", d);
    const q = p.toString();
    start(() => {
      router.replace(q ? `${path}?${q}` : path, { scroll: false });
    });
  };
  return (
    <div
      role="radiogroup"
      aria-label={t.donem}
      className="border-panel-line bg-panel-card inline-flex items-center gap-1 rounded-lg border p-1"
    >
      {PERIODS.map((d) => {
        const active = d === selected;
        return (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => select(d)}
            className={cn(
              "focus-visible:ring-ring rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 outline-none focus-visible:ring-2 active:scale-[0.97]",
              active
                ? "bg-panel-raised text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.periods[d]}
          </button>
        );
      })}
    </div>
  );
}

// ---- özet kutuları ----

function Summary({
  etiket: label,
  deger: value,
  alt: sub,
  buyuk: large = false,
}: {
  etiket: string;
  deger: React.ReactNode;
  alt?: React.ReactNode;
  buyuk?: boolean;
}) {
  return (
    <div className={cn(panelSurface, "flex min-w-0 flex-col gap-3 p-5")}>
      <span className="text-muted-foreground truncate text-[13px]">{label}</span>
      <span
        className={cn(
          "leading-none font-light tracking-[-0.03em]",
          large ? "text-[34px]" : "text-[22px]",
        )}
      >
        {value}
      </span>
      {sub && <span className="text-subtle-foreground truncate text-xs">{sub}</span>}
    </div>
  );
}

function Change({ yuzde: percent }: { yuzde: number }) {
  const r = Math.round(percent);
  const Icon = r > 0 ? ArrowUpRight : r < 0 ? ArrowDownRight : Minus;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className="text-muted-foreground size-5" strokeWidth={1.5} aria-hidden />
      {r > 0 ? "+" : r < 0 ? "−" : ""}
      {yuzdeMetni(Math.abs(r))}
    </span>
  );
}

// ---- ana grafik ----

function Indicator({ seriler: series, hasMissing }: { seriler: Series[]; hasMissing: boolean }) {
  return (
    <ul className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      {series.map((s) => (
        <li key={s.id} className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px]" style={{ background: s.renk }} aria-hidden />
          {s.ad}
        </li>
      ))}
      {hasMissing && (
        <li className="flex items-center gap-2">
          <span
            className="border-panel-line size-2.5 rounded-[3px] border"
            style={SCAN}
            aria-hidden
          />
          {t.recordMissing}
        </li>
      )}
    </ul>
  );
}

function Tooltip({
  d,
  seriler: series,
  gruplama: grouping,
  sag: right,
}: {
  d: ChartSlice;
  seriler: Series[];
  gruplama: Grouping;
  sag: boolean;
}) {
  const lines = series
    .map((s, i) => ({ s, v: d.degerler[i]! }))
    .filter((x) => x.v > 0)
    .reverse();
  return (
    <div
      role="tooltip"
      className={cn(
        "bg-popover text-popover-foreground border-panel-line pointer-events-none absolute top-2 z-20 w-max max-w-[260px] min-w-[200px] rounded-lg border px-3 py-3 shadow-(--shadow-pop)",
        right ? "right-full mr-2" : "left-full ml-2",
      )}
    >
      <div className="text-muted-foreground mb-2 text-xs">
        {sliceName(d, grouping)}
        {d.suruyor && ` · ${t.suruyor}`}
      </div>
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <span className="text-[14px] font-medium tabular-nums">
          {d.toplam > 0 ? <Short n={d.toplam} /> : "0"}
        </span>
        <span className="text-subtle-foreground text-xs">{t.toplam}</span>
      </div>
      {lines.length > 0 && (
        <ul className="border-panel-line flex flex-col gap-1 border-t pt-2">
          {lines.map(({ s, v }) => (
            <li key={s.id} className="flex items-center gap-2 text-xs">
              <span
                className="h-0.5 w-2.5 rounded-full"
                style={{ background: s.renk }}
                aria-hidden
              />
              <span className="font-medium tabular-nums">
                <Short n={v} />
              </span>
              <span className="text-muted-foreground truncate">{s.ad}</span>
            </li>
          ))}
        </ul>
      )}
      {d.kapsam !== "tam" && (
        <p className="text-subtle-foreground mt-2 text-[11px] leading-snug">
          {d.kapsam === "yok" ? t.noRecord : t.kismi}
        </p>
      )}
    </div>
  );
}

const HEIGHT = 220;

function Columns({ v }: { v: HistoryView }) {
  const [focus, setFocus] = useState<number | null>(null);
  const max = axisTop(Math.max(...v.dilimler.map((d) => d.toplam), 1));
  const n = v.dilimler.length;
  const ticks = [max, max / 2, 0];
  const scopeIndex =
    v.kapsamBaslangici && v.kapsamBaslangici > v.bas
      ? v.dilimler.findIndex((d) => d.bit >= v.kapsamBaslangici!)
      : -1;
  // Çizgi dilimin içinde gerçek güne düşer (ör. aylık görünümde 28 Ekim, Ekim sütununun sonlarına).
  let scopeLocation = 0;
  if (scopeIndex >= 0) {
    const d = v.dilimler[scopeIndex]!;
    const day = (a: string, b: string) => (date(b).getTime() - date(a).getTime()) / 86_400_000;
    const ratio = day(d.bas, v.kapsamBaslangici!) / (day(d.bas, d.bit) + 1);
    scopeLocation = ((scopeIndex + Math.min(Math.max(ratio, 0), 1)) / n) * 100;
  }
  const empty = v.toplam === 0;
  return (
    <div className="flex flex-col gap-2" onPointerLeave={() => setFocus(null)}>
      <div className="flex gap-3">
        <div
          className="text-subtle-foreground relative w-11 shrink-0 text-right text-[11px] tabular-nums"
          style={{ height: HEIGHT }}
          aria-hidden
        >
          {ticks.map((tk, i) => (
            <span
              key={i}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${(i / 2) * 100}%` }}
            >
              {tk === 0 ? "0" : shortTokens(tk)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: HEIGHT }}>
          {ticks.map((_, i) => (
            <div
              key={i}
              className={cn(
                "absolute inset-x-0 border-t",
                i === 2 ? "border-foreground/15" : "border-panel-line",
              )}
              style={{ top: `${(i / 2) * 100}%` }}
              aria-hidden
            />
          ))}
          <div className="absolute inset-0 flex items-stretch">
            {v.dilimler.map((d, i) => {
              const height = (d.toplam / max) * 100;
              const segments = v.seriler
                .map((s, j) => ({ s, deger: d.degerler[j]! }))
                .filter((x) => x.deger > 0);
              const active = focus === i;
              return (
                <div
                  key={d.bas}
                  tabIndex={0}
                  role="img"
                  aria-label={`${sliceName(d, v.gruplama)}: ${full(d.toplam)} token`}
                  onPointerEnter={() => setFocus(i)}
                  onFocus={() => setFocus(i)}
                  onBlur={() => setFocus(null)}
                  className="group relative flex h-full min-w-0 flex-1 justify-center outline-none"
                >
                  {/* Eksik kayıt: dilimin tamamı taralı (veri yoksa yalnız tarama). */}
                  {d.kapsam !== "tam" && (
                    <div className="absolute inset-x-[1px] inset-y-0 opacity-70" style={SCAN} />
                  )}
                  <div
                    className={cn(
                      "bg-foreground/[0.04] absolute inset-x-[1px] inset-y-0 rounded-[4px] opacity-0 transition-opacity duration-150",
                      active && "opacity-100",
                      "group-focus-visible:ring-ring group-focus-visible:opacity-100 group-focus-visible:ring-2",
                    )}
                  />
                  <div className="relative flex h-full w-[70%] max-w-6 items-end">
                    {/* Parçalar değerleriyle orantılı büyür; aralarında 2 px zemin boşluğu. */}
                    <div
                      className="flex w-full flex-col-reverse gap-[2px]"
                      style={{ height: `${height}%` }}
                    >
                      {segments.map(({ s, deger: value }, k) => (
                        <div
                          key={s.id}
                          className={cn(
                            "w-full transition-[filter] duration-150",
                            k === segments.length - 1 && "rounded-t-[4px]",
                            active && "brightness-110",
                          )}
                          style={{ background: s.renk, flex: `${value} 1 0`, minHeight: 1 }}
                        />
                      ))}
                    </div>
                  </div>
                  {active && (
                    <Tooltip d={d} seriler={v.seriler} gruplama={v.gruplama} sag={i > n / 2} />
                  )}
                </div>
              );
            })}
          </div>
          {scopeIndex >= 0 && (
            <div
              className="pointer-events-none absolute inset-y-0 border-l border-foreground/25"
              style={{ left: `${scopeLocation}%` }}
              aria-hidden
            >
              <span
                className={cn(
                  "text-subtle-foreground bg-panel-card absolute -top-1 rounded px-1 text-[11px] whitespace-nowrap",
                  // Çizgi sağ yarıdaysa etiket çizginin soluna geçer (kartın dışına taşmasın).
                  scopeLocation > 50 ? "right-2" : "left-2",
                )}
              >
                {t.kapsam(dayMonth(v.kapsamBaslangici!))}
              </span>
            </div>
          )}
          {empty && (
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="text-muted-foreground bg-panel-card max-w-sm rounded-lg px-4 py-3 text-center text-[13px]">
                {t.bos}
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-3" aria-hidden>
        <div className="w-11 shrink-0" />
        <div className="text-subtle-foreground flex min-w-0 flex-1 text-[11px] tabular-nums">
          {v.dilimler.map((d, i) => {
            const e = axisLabel(d, v.gruplama, i, n);
            return (
              <span
                key={d.bas}
                className="flex min-w-0 flex-1 justify-center overflow-visible whitespace-nowrap"
              >
                {e ?? ""}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---- kim ne kadar: küçük çoklu sütun grafikleri ----

function MiniColumns({
  degerler: values,
  dilimler: slices,
  renk: color,
  gruplama: grouping,
  max,
}: {
  degerler: number[];
  dilimler: ChartSlice[];
  renk: string;
  gruplama: Grouping;
  max: number;
}) {
  return (
    <div className="flex h-9 items-end gap-[2px]" aria-hidden>
      {values.map((x, i) => {
        const d = slices[i]!;
        return (
          <div
            key={d.bas}
            className="relative flex h-full min-w-0 flex-1 items-end"
            title={`${sliceName(d, grouping)} · ${full(x)} token`}
          >
            {d.kapsam !== "tam" && <div className="absolute inset-0 opacity-60" style={SCAN} />}
            {x > 0 && (
              <div
                className="relative w-full rounded-t-[2px]"
                style={{ background: color, height: `${Math.max((x / max) * 100, 4)}%` }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function WhoHowMuch({ v }: { v: HistoryView }) {
  // Ortak ölçek: kartlar birbiriyle karşılaştırılabilir.
  const max = Math.max(1, ...v.roller.flatMap((r) => r.dilimler));
  return (
    <ChartCard className="col-span-12 2xl:col-span-8" title={t.whoHowMuch} description={t.whoSub}>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-3 xl:grid-cols-4">
        {v.roller.map((r) => (
          <li key={r.id} className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: r.renk }}
                aria-hidden
              />
              <span
                className={cn("truncate text-[13px]", r.toplam === 0 && "text-muted-foreground")}
              >
                {r.ad}
              </span>
              <span className="text-subtle-foreground ml-auto shrink-0 text-xs tabular-nums">
                {r.toplam > 0 ? yuzdeMetni(r.pay < 1 ? "<1" : Math.round(r.pay)) : ""}
              </span>
            </div>
            <span
              className={cn(
                "text-[14px] leading-none font-medium tracking-tight tabular-nums",
                r.toplam === 0 && "text-subtle-foreground",
              )}
              title={`${full(r.toplam)} token`}
            >
              {r.toplam > 0 ? shortTokens(r.toplam) : "—"}
            </span>
            <MiniColumns
              degerler={r.dilimler}
              dilimler={v.dilimler}
              renk={r.renk}
              gruplama={v.gruplama}
              max={max}
            />
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

// ---- model ve token türü: ince parçalı çubuklar ----

/** Tek renk ailesi, koyudan açığa (model kimliği renk değil, sıra ve adla okunur). */
const MODEL_TONES = [
  "var(--foreground)",
  "color-mix(in srgb, var(--foreground) 55%, transparent)",
  "color-mix(in srgb, var(--foreground) 32%, transparent)",
  "color-mix(in srgb, var(--foreground) 16%, transparent)",
];

function SegmentedBar({
  pieces,
}: {
  pieces: { ad: string; toplam: number; pay: number; renk: string }[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex h-2 gap-[2px]"
        role="img"
        aria-label={pieces.map((p) => `${p.ad} %${Math.round(p.pay)}`).join(", ")}
      >
        {pieces
          .filter((p) => p.toplam > 0)
          .map((p) => (
            <div
              key={p.ad}
              className="h-full rounded-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${p.pay}%`, background: p.renk, minWidth: 3 }}
              title={`${p.ad} · ${full(p.toplam)} token`}
            />
          ))}
      </div>
      <ul className="flex flex-col gap-2">
        {pieces.map((p) => (
          <li key={p.ad} className="flex items-center gap-2 text-[13px]">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: p.renk }}
              aria-hidden
            />
            <span className="text-muted-foreground min-w-0 flex-1 truncate">{p.ad}</span>
            <span className="tabular-nums">{p.toplam > 0 ? <Short n={p.toplam} /> : "—"}</span>
            <span className="text-subtle-foreground w-10 text-right text-xs tabular-nums">
              {p.toplam > 0 ? yuzdeMetni(p.pay < 1 ? "<1" : Math.round(p.pay)) : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModelType({ v }: { v: HistoryView }) {
  const models = v.modeller.slice(0, 3);
  const remaining = v.modeller.slice(3).reduce((s, m) => s + m.toplam, 0);
  if (remaining > 0)
    models.push({ ad: t.diger, toplam: remaining, pay: (remaining / v.toplam) * 100 });
  // Giriş ve önbellek yazma "okunan", çıkış "üretilen": çıkış en koyu ton.
  const typeTone = [MODEL_TONES[2]!, MODEL_TONES[1]!, MODEL_TONES[0]!];
  return (
    <ChartCard className="col-span-12 2xl:col-span-4" title={t.modelType} description={t.modelSub}>
      <div className="flex flex-col gap-6">
        <SegmentedBar pieces={models.map((m, i) => ({ ...m, renk: MODEL_TONES[i]! }))} />
        <SegmentedBar
          pieces={v.turler.map((x, i) => ({
            ad: t.tur[x.id]!,
            toplam: x.toplam,
            pay: x.pay,
            renk: typeTone[i]!,
          }))}
        />
        <p className="text-subtle-foreground text-xs">
          {t.okuma}:{" "}
          <span className="tabular-nums">{v.okuma > 0 ? <Short n={v.okuma} /> : "—"}</span>
        </p>
      </div>
    </ChartCard>
  );
}

// ---- bölüm ----

export function TokenHistory({
  v,
  durum: status,
}: {
  /** null: kayıtlar ilk kez taranıyor. */
  v: HistoryView | null;
  durum: string;
}) {
  const [passing, start] = useTransition();
  const titleId = useId();
  const period = v?.donem ?? "30g";
  const hasMissing = !!v?.dilimler.some((d) => d.kapsam !== "tam");
  return (
    <section aria-labelledby={titleId} className="col-span-12 mt-4 grid grid-cols-12 gap-4">
      <div className="col-span-12 flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2
            id={titleId}
            className="flex items-center gap-2 text-[14px] font-medium tracking-tight"
          >
            {t.baslik}
            <InfoTip label={texts.kullanim.bilgi}>{t.not}</InfoTip>
          </h2>
          <p className="text-subtle-foreground text-xs">{t.subTitle}</p>
        </div>
        <PeriodSelector value={period} bekliyor={passing} start={start} />
      </div>

      {v === null ? (
        <div className={cn(panelSurface, "col-span-12 px-5 py-16 text-center")}>
          <p className="text-muted-foreground text-[13px]">{t.loading}</p>
        </div>
      ) : (
        <div
          className={cn(
            "col-span-12 grid grid-cols-12 gap-4 transition-opacity duration-200",
            passing && "opacity-55",
          )}
          aria-busy={passing}
        >
          <div className="col-span-12 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Summary
              buyuk
              etiket={t.toplam}
              deger={v.toplam > 0 ? <Short n={v.toplam} /> : "—"}
              alt={
                v.okuma > 0 ? (
                  <span title={`${full(v.okuma)} token`}>
                    {t.readingAlso(shortTokens(v.okuma))}
                  </span>
                ) : undefined
              }
            />
            <Summary
              etiket={t.average}
              deger={v.gunlukOrtalama !== null ? <Short n={Math.round(v.gunlukOrtalama)} /> : "—"}
              alt={v.gunlukOrtalama !== null ? t.averageSub(v.ortalamaGun) : t.noScope}
            />
            <Summary
              etiket={t.enYogun}
              deger={v.enYogun ? <Short n={v.enYogun.toplam} /> : "—"}
              alt={v.enYogun ? dayMonthYear(v.enYogun.gun) : undefined}
            />
            <Summary
              etiket={t.degisim}
              deger={v.degisim !== null ? <Change yuzde={v.degisim} /> : "—"}
              alt={v.degisim !== null ? t.previousName[v.donem] : t.noComparison}
            />
          </div>

          <ChartCard
            className="col-span-12"
            title={
              v.lider ? (
                <span title={`${full(v.toplam)} token`}>
                  {t.finding(
                    t.periodName[v.donem]!,
                    shortTokens(v.toplam),
                    v.lider.ad,
                    v.lider.pay,
                  )}
                </span>
              ) : (
                t.findingEmpty
              )
            }
            description={`${t.gruplama[v.gruplama]} · ${dayMonthYear(v.bas)} – ${dayMonthYear(v.bit)}`}
          >
            <div className="flex flex-col gap-4">
              <Indicator seriler={v.seriler} hasMissing={hasMissing} />
              <Columns v={v} />
              <p className="text-subtle-foreground text-xs">
                {t.kaynak} · {status}
              </p>
            </div>
          </ChartCard>

          <WhoHowMuch v={v} />
          <ModelType v={v} />
        </div>
      )}
    </section>
  );
}
