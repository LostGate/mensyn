// Mensyn işareti (sohbet, karşılama): koordinatörün çevresinde altı çalışan. Ortada kil turuncusu daire,
// çevresinde sivri tepeli altıgen düzende altı nokta (eski Workspace işareti, 2026-12-10'da geri döndü).
// Geometri ve renkler apps/desktop/ikon/ikon_uret.py ile aynı (1024'lük ızgara: merkez r=108, nokta r=66,
// halka R=284). Renk temaya göre: koyu zeminde krem nokta + #da7250, açık zeminde mürekkep + #c35834.
// Çalışan noktaları boşta da sakin süzülür (x/y ayrı sürelerle, hafif büyüyüp küçülerek; altıgen okunur kalır).
// `intro`: ilk görünüşte önce koordinatör, sonra çalışanlar belirir. `animate`: yanıt beklenirken koordinatörden
// dışa doğru sakin bir dalga (2,4 sn döngü). Hepsi globals.css'te (mensyn-*), azaltılmış harekette durur.
// `px={16|24}`: o boylarda piksel ızgarası çizilir (16: ikon_uret.py PIXEL16); süzülme yok, dalga yalnız saydamlıkla.
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const CENTER = { cx: 512, cy: 512, r: 108 };

// [cx, cy, süzülme: x genliği, y genliği (ızgara birimi), x/y/ölçek süresi (sn)]; tepeden saat yönünde.
const WORKERS = [
  [512, 228, 18, 14, 4.6, 3.7, 5.4],
  [757.95, 370, 16, 18, 5.0, 4.3, 5.8],
  [757.95, 654, 18, 16, 5.8, 4.7, 6.6],
  [512, 796, 16, 14, 6.2, 4.4, 6.2],
  [266.05, 654, 18, 16, 6.6, 5.1, 7.0],
  [266.05, 370, 16, 18, 6.0, 5.5, 6.8],
] as const;

// Piksel ızgaraları: merkez [x, y, çap], noktalar [x, y] (sol üst piksel), nokta kenarı ve köşe yuvarlaklığı.
const GRID = {
  16: {
    center: [6, 6, 4],
    dot: 2,
    rx: 0.6,
    dots: [
      [7, 2],
      [11, 5],
      [11, 9],
      [7, 12],
      [3, 9],
      [3, 5],
    ],
  },
  24: {
    center: [9, 9, 6],
    dot: 4,
    rx: 1.6,
    dots: [
      [10, 2],
      [17, 6],
      [17, 14],
      [10, 18],
      [3, 14],
      [3, 6],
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
    const [x, y, d] = g.center;
    return (
      <svg
        viewBox={`0 0 ${px} ${px}`}
        className={cn("mensyn-mark shrink-0", px === 16 ? "size-4" : "size-6", className)}
        data-px
        data-animate={animate || undefined}
        data-intro={intro || undefined}
        aria-hidden
      >
        <circle
          className="mm-dot mm-merkez"
          cx={x + d / 2}
          cy={y + d / 2}
          r={d / 2}
          style={{ "--i": 0 } as CSSProperties}
        />
        {g.dots.map(([dx, dy]) => (
          <rect
            key={`${dx}-${dy}`}
            className="mm-dot mm-nokta"
            x={dx}
            y={dy}
            width={g.dot}
            height={g.dot}
            rx={g.rx}
            style={{ "--i": 1 } as CSSProperties}
          />
        ))}
      </svg>
    );
  }
  return (
    <svg
      viewBox="96 96 832 832"
      overflow="visible"
      className={cn("mensyn-mark size-6 shrink-0", className)}
      data-animate={animate || undefined}
      data-intro={intro || undefined}
      aria-hidden
    >
      <circle className="mm-dot mm-merkez" {...CENTER} style={{ "--i": 0 } as CSSProperties} />
      {WORKERS.map(([cx, cy, ax, ay, tx, ty, ts], n) => (
        <g
          key={`${cx}-${cy}`}
          className="mm-suz-x"
          style={{ "--ax": ax, "--tx": `${tx}s`, "--dx": `${-n * 1.3}s` } as CSSProperties}
        >
          <g
            className="mm-suz-y"
            style={
              {
                "--ay": ay,
                "--ty": `${ty}s`,
                "--dy": `${-(n * 0.9 + 0.5)}s`,
                "--ts": `${ts}s`,
                "--ds": `${-n * 1.7}s`,
              } as CSSProperties
            }
          >
            <circle
              className="mm-dot mm-nokta"
              cx={cx}
              cy={cy}
              r={66}
              style={{ "--i": 1 } as CSSProperties}
            />
          </g>
        </g>
      ))}
    </svg>
  );
}
