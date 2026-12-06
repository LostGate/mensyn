// Mensyn işareti (sohbet): m'yi çizen iki ajan omuz omuza, koordinatör tepede, öteki ajanlar çevresinde.
// `intro`: ilk görünüşte çizgi kendini çizer, ajanlar sırayla belirir (0,6 sn). `animate`: yanıt beklenirken
// koordinatörden dışa doğru sakin bir dalga geçer (2,4 sn döngü); boşta durağan. İkisi de globals.css'te
// (mensyn-ciz, mensyn-belir, mensyn-dalga) ve azaltılmış harekette durur. Geometri apps/desktop/ikon/mensyn-ikon-32.svg'deki
// kalın küçük boy çizimi (1000'lik ızgara): 28–36 px'te noktalar ve gövde net kalır. `px={16|24}`: o boylarda
// vektör yerine simgedeki piksel ızgarası (apps/desktop/ikon/ikon_uret.py PIXEL16/PIXEL24) çizilir; dalga yalnız
// saydamlıkla oynar, 2 px nokta ölçeklenip bulanmasın.
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

// [cx, cy, r, dalga sırası]: koordinatör 0, iki baş 1, üst yan ajanlar 2, alt yan ajanlar 3
const AGENTS = [
  [500, -130, 90, 0],
  [310, 103.5, 92, 1],
  [690, 103.5, 92, 1],
  [-88.9, 210, 74, 2],
  [1088.9, 210, 74, 2],
  [-165.1, 691.4, 74, 3],
  [1165.1, 691.4, 74, 3],
] as const;

// Piksel ızgaraları: [x, y, w, h] gövde, [x, y, w, h, dalga sırası] ajanlar (alt yan ajanlar bu boyda yok).
const GRID = {
  16: {
    body: [
      [4, 8, 3, 1],
      [9, 8, 3, 1],
      [3, 9, 10, 1],
      [3, 10, 2, 4],
      [7, 10, 2, 4],
      [11, 10, 2, 4],
    ],
    dots: [
      [7, 2, 2, 2, 0],
      [5, 5, 2, 2, 1],
      [9, 5, 2, 2, 1],
      [1, 6, 2, 2, 2],
      [13, 6, 2, 2, 2],
    ],
  },
  24: {
    body: [
      [7, 10, 4, 1],
      [13, 10, 4, 1],
      [6, 11, 12, 1],
      [5, 12, 2, 8],
      [11, 12, 2, 8],
      [17, 12, 2, 8],
    ],
    dots: [
      [11, 4, 2, 2, 0],
      [8, 7, 2, 2, 1],
      [14, 7, 2, 2, 1],
      [2, 9, 2, 2, 2],
      [20, 9, 2, 2, 2],
    ],
  },
} as const;

export function MensynMark({
  className,
  animate,
  intro,
  px,
}: {
  className?: string;
  animate?: boolean;
  intro?: boolean;
  px?: 16 | 24;
}) {
  if (px) {
    const g = GRID[px];
    return (
      <svg
        viewBox={`0 0 ${px} ${px}`}
        className={cn(
          "mensyn-mark shrink-0 text-[#D97757]",
          px === 16 ? "size-4" : "size-6",
          className,
        )}
        shapeRendering="crispEdges"
        data-px
        data-animate={animate || undefined}
        data-intro={intro || undefined}
        aria-hidden
      >
        <g fill="currentColor">
          {g.body.map(([x, y, w, h]) => (
            <rect key={`${x}-${y}`} className="mm-taban" x={x} y={y} width={w} height={h} />
          ))}
          {g.dots.map(([x, y, w, h, i]) => (
            <rect
              key={`${x}-${y}`}
              className="mm-dot"
              x={x}
              y={y}
              width={w}
              height={h}
              style={{ "--i": i } as CSSProperties}
            />
          ))}
        </g>
      </svg>
    );
  }
  return (
    <svg
      viewBox="-250 -380 1500 1500"
      className={cn("mensyn-mark size-6 shrink-0 text-[#D97757]", className)}
      data-animate={animate || undefined}
      data-intro={intro || undefined}
      aria-hidden
    >
      <g fill="none" stroke="currentColor" strokeWidth="125">
        <path
          className="mm-govde"
          pathLength={1}
          d="M120 900V520a190 190 0 0 1 380 0a190 190 0 0 1 380 0V900"
          strokeLinecap="round"
        />
        <path className="mm-orta" pathLength={1} d="M500 470V900" />
      </g>
      <circle className="mm-taban" cx="500" cy="900" r="62.5" fill="currentColor" />
      {AGENTS.map(([cx, cy, r, i]) => (
        <circle
          key={`${cx}-${cy}`}
          className="mm-dot"
          cx={cx}
          cy={cy}
          r={r}
          fill="currentColor"
          style={{ "--i": i } as CSSProperties}
        />
      ))}
    </svg>
  );
}
