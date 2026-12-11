"use client";

// Yol haritası ilerleme grafiği (Linear Initiatives çizgisinde): her projenin günlük ilerlemesi
// (kapanan madde / toplam). Seçili proje renkli eğri ve degrade alan, diğerleri ince gri katman; aşama
// geçişleri elmas işaret ve kesikli çizgi; bugün çizgisi; üzerine gelince tarih, aşama ve ilerleme kartı.
import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Chart, ChartSeries } from "@/lib/command-center-types";
import { local, percent } from "@/lib/language";
import { commandCenterTexts } from "@/lib/strings";
import { commandCenterExtraText } from "@/lib/strings-extra";
import { Letter, emphasis } from "./parts";

const t = commandCenterTexts;
const BOTTOM = 24;
const TOP = 8;
const RIGHT = 36;
const DAY_MS = 86_400_000;

const dateLabel = (d: Date) =>
  d.toLocaleDateString(local(), { day: "numeric", month: "short" }).replace(".", "");

/** Yatay teğetli kübik eğri: basamak değişimi iki gün arasında yumuşak geçer, değer korunur. */
function path(pts: [number, number][]): string {
  return pts.reduce((d, [x, y], i) => {
    if (!i) return `M${x.toFixed(1)},${y.toFixed(1)}`;
    const [x0, y0] = pts[i - 1]!;
    const c = (x - x0) / 2;
    return `${d} C${(x0 + c).toFixed(1)},${y0.toFixed(1)} ${(x - c).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
  }, "");
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Gün sırasındaki aşama: o güne dek başlayan son aşama; geçiş kaydı yoksa şu anki aşama. */
function stageName(s: ChartSeries, day: number, last: number): string | null {
  const started = s.gecisler.filter((g) => g.tur === "basladi" && g.gun <= day).at(-1);
  if (started) return started.asama;
  const later = s.gecisler.some((g) => g.tur === "basladi" && g.gun > day && g.gun <= last);
  return later ? null : (s.suAnki?.ad ?? null);
}

export function ProgressChart({
  grafik: chart,
  gun: day,
  selected,
}: {
  grafik: Chart;
  /** Gösterilen gün sayısı (28, 56, 84). */
  gun: number;
  selected: string | null;
}) {
  const [box, { w: KW, h: KH }] = useSize<HTMLDivElement>();
  const [top, setTop] = useState<number | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState({ w: 216, h: 96 });

  const W = Math.max(0, KW - 32);
  const H = Math.max(0, KH - 16);
  const highlighted = chart.seriler.find((s) => s.slug === selected) ?? chart.seriler[0] ?? null;
  const others = chart.seriler.filter((s) => s !== highlighted);

  const drawing = useMemo(() => {
    if (!W || !H || !highlighted) return null;
    const n = chart.seriler[0]!.degerler.length - 1;
    const start = Math.max(0, n - day);
    const cut = (s: ChartSeries) => s.degerler.slice(start);
    const largest = Math.max(...chart.seriler.flatMap(cut));
    const ymax = Math.min(1, Math.max(0.5, Math.ceil((largest + 0.05) * 4) / 4));
    const x = (d: number) => (d / day) * (W - RIGHT);
    const y = (v: number) => H - BOTTOM - (v / ymax) * (H - BOTTOM - TOP);
    const dot = (s: ChartSeries) => cut(s).map((v, d) => [x(d), y(v)] as [number, number]);
    const field = (pts: [number, number][]) =>
      `${path(pts)} L${x(day).toFixed(1)},${H - BOTTOM} L0,${H - BOTTOM} Z`;
    const grid: number[] = [];
    for (let v = 0.25; v <= ymax + 1e-9; v += 0.25) grid.push(v);
    const today = new Date(`${chart.bugun}T12:00:00`);
    const step = day / 4;
    const marks = [0, 1, 2, 3].map((j) => ({
      d: j * step,
      etiket: dateLabel(new Date(today.getTime() - (day - j * step) * DAY_MS)),
    }));
    const transitions = highlighted.gecisler
      .filter((g) => g.gun - start >= 0)
      .map((g) => ({ ...g, d: g.gun - start }));
    return {
      bas: start,
      n,
      x,
      y,
      dot,
      alan: field,
      izgara: grid,
      marks,
      gecisler: transitions,
      bugun: today,
    };
  }, [W, H, highlighted, chart, day]);

  useLayoutEffect(() => {
    if (card.current) setCardHeight({ w: card.current.offsetWidth, h: card.current.offsetHeight });
  }, [top]);

  if (!highlighted) {
    return (
      <div className="km-grafik" ref={box}>
        <div className="km-grafik-bos">{t.chartEmpty}</div>
      </div>
    );
  }

  const color = emphasis(highlighted.renk);
  const fg = "var(--foreground)";
  const tone = (op: number) => `color-mix(in srgb, ${fg} ${op}%, transparent)`;
  const narrow = W < 500;

  const withMouse = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!drawing) return;
    const r = e.currentTarget.getBoundingClientRect();
    const d = Math.round(((e.clientX - r.left) / (W - RIGHT)) * day);
    setTop(d < 0 || d > day ? null : d);
  };

  let hint: React.ReactNode = null;
  if (drawing && top !== null && !narrow) {
    const value = highlighted.degerler[drawing.bas + top] ?? 0;
    const hx = drawing.x(top);
    const hy = drawing.y(value);
    const date = new Date(drawing.bugun.getTime() - (day - top) * DAY_MS);
    const closing = Math.round(value * highlighted.toplam);
    const stage = stageName(highlighted, drawing.bas + top, drawing.n);
    const order = stage === highlighted.suAnki?.ad ? highlighted.suAnki.sira : null;
    const sol = 16 + hx + 12 + cardHeight.w > KW - 8 ? 16 + hx - 12 - cardHeight.w : 16 + hx + 12;
    hint = (
      <div
        ref={card}
        className="km-ipucu-kart"
        style={{ left: sol, top: Math.max(8, 16 + hy - cardHeight.h - 16) }}
        role="status"
      >
        <div className="km-b">
          <Letter ad={highlighted.ad} renk={highlighted.renk} />
          {highlighted.ad}
          <span className="sayi">{dateLabel(date)}</span>
        </div>
        {stage && (
          <div className="km-s">
            <span>{t.kart.asama}</span>
            <span>
              {stage}
              {order ? ` · ${order} / ${highlighted.asamaSayisi}` : ""}
            </span>
          </div>
        )}
        <div className="km-s">
          <span>{t.kart.ilerleme}</span>
          <span className="sayi">
            {percent(Math.round(value * 100))} · {closing} / {highlighted.toplam} {t.kart.madde}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="km-grafik" ref={box}>
      {drawing && (
        <svg
          role="img"
          aria-label={`${highlighted.ad}: %${Math.round((highlighted.degerler.at(-1) ?? 0) * 100)}`}
          onMouseMove={withMouse}
          onMouseLeave={() => setTop(null)}
          style={{ "--km-vurgu": color } as CSSProperties}
        >
          <defs>
            <linearGradient id="km-vurgu-alan" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity=".26" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
            <linearGradient id="km-gri-alan" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={fg} stopOpacity=".07" />
              <stop offset="1" stopColor={fg} stopOpacity="0" />
            </linearGradient>
          </defs>
          {drawing.izgara.map((v) => (
            <g key={v}>
              <line
                x1="0"
                x2={W - RIGHT}
                y1={drawing.y(v)}
                y2={drawing.y(v)}
                stroke={tone(6)}
                strokeDasharray="2 4"
              />
              <text className="ek" x={W} y={drawing.y(v) + 4} textAnchor="end">
                {percent(Math.round(v * 100))}
              </text>
            </g>
          ))}
          {others.map((s) => (
            <path key={`a-${s.slug}`} d={drawing.alan(drawing.dot(s))} fill="url(#km-gri-alan)" />
          ))}
          {others.map((s) => (
            <path
              key={`c-${s.slug}`}
              d={path(drawing.dot(s))}
              fill="none"
              stroke={tone(24)}
              strokeWidth="1.25"
            >
              <title>{s.ad}</title>
            </path>
          ))}
          <path d={drawing.alan(drawing.dot(highlighted))} fill="url(#km-vurgu-alan)" />
          <path d={path(drawing.dot(highlighted))} fill="none" stroke={color} strokeWidth="2" />
          {drawing.gecisler.map((g, j) => {
            const px = drawing.x(g.d);
            const py = drawing.y(highlighted.degerler[drawing.bas + g.d] ?? 0);
            const last = j === drawing.gecisler.length - 1;
            const ey =
              last && W < 700 && drawing.gecisler.length > 1 ? H - BOTTOM - 24 : H - BOTTOM - 8;
            return (
              <g key={`${g.gun}-${g.asama}-${g.tur}`}>
                <line
                  x1={px}
                  x2={px}
                  y1={py + 6}
                  y2={H - BOTTOM}
                  stroke={color}
                  strokeDasharray="2 3"
                  opacity=".5"
                />
                <rect
                  x={px - 4}
                  y={py - 4}
                  width="8"
                  height="8"
                  rx="1.5"
                  transform={`rotate(45 ${px} ${py})`}
                  fill="var(--card)"
                  stroke={color}
                  strokeWidth="1.75"
                />
                {!narrow && (
                  <text
                    className="ek"
                    x={last ? px - 8 : px + 8}
                    y={ey}
                    textAnchor={last ? "end" : "start"}
                    style={{ fill: "var(--muted-foreground)" }}
                  >
                    {g.asama}{" "}
                    {g.tur === "basladi"
                      ? commandCenterExtraText.basladi
                      : commandCenterExtraText.bitti}
                  </text>
                )}
              </g>
            );
          })}
          <line x1="0" x2={W - RIGHT} y1={H - BOTTOM} y2={H - BOTTOM} stroke={tone(12)} />
          {drawing.marks.map((m, j) => (
            <g key={m.d}>
              <line
                x1={drawing.x(m.d)}
                x2={drawing.x(m.d)}
                y1={H - BOTTOM}
                y2={H - BOTTOM + 4}
                stroke={tone(20)}
              />
              <text className="ek" x={drawing.x(m.d)} y={H - 4} textAnchor={j ? "middle" : "start"}>
                {m.etiket}
              </text>
            </g>
          ))}
          <line
            x1={drawing.x(day)}
            x2={drawing.x(day)}
            y1="0"
            y2={H - BOTTOM}
            stroke="var(--ring)"
          />
          <text
            className="ek"
            x={drawing.x(day)}
            y={H - 4}
            textAnchor="middle"
            style={{ fill: "var(--foreground)", fontWeight: 540 }}
          >
            {t.todayLabel}
          </text>
          {others.map((s) => (
            <circle
              key={`b-${s.slug}`}
              cx={drawing.x(day)}
              cy={drawing.y(s.degerler.at(-1) ?? 0)}
              r="2.5"
              fill={tone(45)}
            />
          ))}
          <circle
            cx={drawing.x(day)}
            cy={drawing.y(highlighted.degerler.at(-1) ?? 0)}
            r="4"
            fill={color}
            stroke="var(--card)"
            strokeWidth="2"
          />
          {top !== null && !narrow && (
            <g pointerEvents="none">
              <line
                x1={drawing.x(top)}
                x2={drawing.x(top)}
                y1="0"
                y2={H - BOTTOM}
                stroke={tone(30)}
              />
              <circle
                cx={drawing.x(top)}
                cy={drawing.y(highlighted.degerler[drawing.bas + top] ?? 0)}
                r="4"
                fill="var(--card)"
                stroke={color}
                strokeWidth="2"
              />
            </g>
          )}
          <rect x="0" y="0" width={W - RIGHT} height={H - BOTTOM} fill="transparent" />
        </svg>
      )}
      {hint}
    </div>
  );
}
