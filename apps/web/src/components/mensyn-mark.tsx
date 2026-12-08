// Mensyn işareti (sohbet): m'yi çizen iki ajan omuz omuza, koordinatör tepede, öteki ajanlar çevresinde.
// m, SF Rounded tipi yuvarlak harf (v3, 2026-12-08): sol sap tam boy, kemerler saptan çapraz ayrılır.
// Ajanlar boşta da sakin süzülür: her nokta x/y'de ayrı süreyle gidip gelir ve hafif büyüyüp küçülür
// (ileri-geri hissi), fazlar farklı. `intro`: ilk görünüşte çizgiler kendini çizer, ajanlar sırayla belirir.
// `animate`: yanıt beklenirken koordinatörden dışa doğru sakin bir dalga geçer (2,4 sn döngü). Hepsi
// globals.css'te (mensyn-suz-*, mensyn-ciz, mensyn-belir, mensyn-dalga) ve azaltılmış harekette durur.
// Geometri apps/desktop/ikon/mensyn-ikon-32.svg'deki kalın küçük boy çizimi (1000'lik ızgara, çizgi 150).
// `px={16|24}`: o boylarda vektör yerine simgedeki piksel ızgarası (apps/desktop/ikon/ikon_uret.py
// PIXEL16/PIXEL24) çizilir; süzülme yok, dalga yalnız saydamlıkla oynar (2 px nokta ölçeklenip bulanmasın).
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

// m'nin merkez çizgileri: sol sap, sol kemer + orta sap, sağ kemer + sağ sap (çizim sırası).
const BODY = [
  "M140 880V358",
  "M140 550C152 430 214.88 350 327.2 350C434.34 350 500 415.66 500 522.8V880",
  "M500 550C512 430 574.88 350 687.2 350C794.34 350 860 415.66 860 522.8V880",
];

// [cx, cy, r, dalga sırası, süzülme: x genliği, y genliği (ızgara birimi), x/y/ölçek süresi (sn)]
// Koordinatör 0, iki baş 1, üst yan ajanlar 2, alt yan ajanlar 3. Başların y genliği gövdeye
// çarpmayacak kadar küçük (en kötü durumda ~45 birim boşluk kalır).
const AGENTS = [
  [500, -130, 90, 0, 44, 44, 5.2, 4.1, 6.0],
  [320, 123.5, 92, 1, 34, 18, 4.6, 3.7, 5.4],
  [680, 123.5, 92, 1, 30, 18, 5.0, 4.3, 5.8],
  [-88.9, 210, 74, 2, 56, 58, 5.8, 4.7, 6.6],
  [1088.9, 210, 74, 2, 52, 60, 6.2, 4.4, 6.2],
  [-165.1, 691.4, 74, 3, 58, 54, 6.6, 5.1, 7.0],
  [1165.1, 691.4, 74, 3, 54, 58, 6.0, 5.5, 6.8],
] as const;

// Piksel ızgaraları: [x, y, w, h] gövde, [x, y, w, h, dalga sırası] ajanlar (alt yan ajanlar bu boyda yok).
const GRID = {
  16: {
    body: [
      [3, 8, 2, 1],
      [6, 8, 2, 1],
      [10, 8, 2, 1],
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
      [5, 10, 2, 1],
      [8, 10, 3, 1],
      [14, 10, 3, 1],
      [5, 11, 13, 1],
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
          "mensyn-mark shrink-0 text-[#EF6535]",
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
      overflow="visible"
      className={cn("mensyn-mark size-6 shrink-0 text-[#EF6535]", className)}
      data-animate={animate || undefined}
      data-intro={intro || undefined}
      aria-hidden
    >
      <g fill="none" stroke="currentColor" strokeWidth="150" strokeLinecap="round">
        {BODY.map((d, j) => (
          <path
            key={d}
            className="mm-govde"
            pathLength={1}
            d={d}
            style={{ "--j": j } as CSSProperties}
          />
        ))}
      </g>
      {AGENTS.map(([cx, cy, r, i, ax, ay, tx, ty, ts], n) => (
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
              className="mm-dot"
              cx={cx}
              cy={cy}
              r={r}
              fill="currentColor"
              style={{ "--i": i } as CSSProperties}
            />
          </g>
        </g>
      ))}
    </svg>
  );
}
