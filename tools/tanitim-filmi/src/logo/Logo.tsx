// Mensyn logosu (M3 açık halka, kil turuncusu; deliverables/mensyn-logo-v2). Logo değişirse yalnız bu dosya ve
// paths.ts değişir: LogoMark (uygulama simgesi), LogoWord (kenar çubuğundaki ad), LogoLockup (kapanış).
import type React from "react";
import { SERIF } from "../fonts";
import { LOCKUP_BOX, LOGO_COLOR, LOGO_PAPER, MARK_DOTS, MARK_M, WORD } from "./paths";

/** Uygulamanın ve logonun vurgu rengi (kil turuncusu). */
export const BRAND = LOGO_COLOR;
export { LOGO_COLOR };

/** Kenar çubuğundaki ürün adı: uygulamadaki gibi serif. */
export const LogoWord: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <span style={{ fontFamily: SERIF, fontSize: size, fontWeight: 500, color, lineHeight: 1.4 }}>
    Mensyn
  </span>
);

// İşaretin kutusu (açılış kartı koordinatlarında): m ve yedi nokta.
const MARK_BOX = { x: 790, y: 275, w: 340, h: 280 };

/** Uygulama simgesi (bildirimde ve telefonda): turuncu karo, koyu işaret. */
export const LogoMark: React.FC<{ size: number }> = ({ size }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: size * 0.225,
      background: LOGO_COLOR,
      display: "grid",
      placeItems: "center",
    }}
  >
    <svg
      width={size * 0.66}
      height={size * 0.66 * (MARK_BOX.h / MARK_BOX.w)}
      viewBox={`${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.w} ${MARK_BOX.h}`}
    >
      <path d={MARK_M} fill="#141413" />
      {MARK_DOTS.map((d) => (
        <path key={d.d.slice(0, 24)} d={d.d} fill="#141413" />
      ))}
    </svg>
  </div>
);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
/** Hafif taşan giriş (noktalar yerine oturur). */
const easeBack = (x: number) => {
  const t = clamp01(x);
  const c = 1.7;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
// Noktaların geliş sırası (MARK_DOTS yukarıdan aşağı): önce m'yi çizen iki ajanın başı, sonra
// koordinatör, sonra dış ajanlar.
const DOT_ORDER = [1, 0, 0, 2, 2, 3, 3];
// Dalga sırası (uygulamadaki mensyn-dalga gibi): koordinatörden dışa doğru.
const WAVE_ORDER = [0, 1, 1, 2, 2, 3, 3];
/** Dalganın bir noktaya etkisi (0–1): `wave` döngü içindeki konum (0–1, sürekli artar). */
const waveBump = (wave: number, rank: number) => {
  const t = (((wave - rank * 0.11) % 1) + 1) % 1;
  return t < 0.36 ? Math.sin((t / 0.36) * Math.PI) : 0;
};

/**
 * Kapanış kilidi: işaret üstte, yazı altta (acilis-koyu oranları). `height` piksel yükseklik.
 * `reveal` 0→1: m aşağıdan yükselir, noktalar sırayla oturur, yazı alttan açılır.
 * `wave` (verilirse): döngü sayacı (1 = bir tur); noktalardan koordinatörden dışa sakin bir dalga geçer.
 */
export const LogoLockup: React.FC<{
  height: number;
  reveal: number;
  wordColor?: string;
  wave?: number;
}> = ({ height, reveal, wordColor = LOGO_PAPER, wave }) => {
  const B = LOCKUP_BOX;
  const width = height * (B.w / B.h);
  const mUp = easeOut(reveal / 0.45);
  const word = easeOut((reveal - 0.42) / 0.5);
  // m'nin tabanı (y≈550): m bu çizginin altından yükselir.
  const base = 552;
  return (
    <svg width={width} height={height} viewBox={`${B.x} ${B.y} ${B.w} ${B.h}`} overflow="visible">
      <defs>
        <clipPath id="mensyn-m-clip">
          <rect x={B.x} y={B.y - 40} width={B.w} height={base - B.y + 40} />
        </clipPath>
        <clipPath id="mensyn-word-clip">
          <rect x={B.x - 40} y={600} width={B.w + 80} height={B.y + B.h - 600 + 20} />
        </clipPath>
      </defs>
      <g clipPath="url(#mensyn-m-clip)">
        <path d={MARK_M} fill={LOGO_COLOR} transform={`translate(0 ${(1 - mUp) * 170})`} />
      </g>
      {MARK_DOTS.map((d, i) => {
        const g = wave === undefined || wave < 0 ? 0 : waveBump(wave, WAVE_ORDER[i]);
        const p = easeBack((reveal - 0.22 - DOT_ORDER[i] * 0.09) / 0.3) * (1 + g * 0.22);
        return (
          <path
            key={d.d.slice(0, 24)}
            d={d.d}
            fill={LOGO_COLOR}
            opacity={p > 0 ? 1 : 0}
            style={g > 0 ? { filter: `brightness(${1 + g * 0.25})` } : undefined}
            transform={`translate(${d.cx} ${d.cy}) scale(${Math.max(0, p)}) translate(${-d.cx} ${-d.cy})`}
          />
        );
      })}
      <g clipPath="url(#mensyn-word-clip)">
        <path d={WORD} fill={wordColor} transform={`translate(0 ${(1 - word) * 200})`} />
      </g>
    </svg>
  );
};
