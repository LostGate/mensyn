// Film parçaları: yön (yatay/dikey), kamera, arka plan, kinetik yazı.
import type React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { MONO, SANS } from "../fonts";
import { BRAND } from "../logo/Logo";
import { EASE_IN_OUT, EASE_OUT, kf } from "../timing";

export const useLayout = () => {
  const { width, height } = useVideoConfig();
  const portrait = height > width;
  return {
    portrait,
    W: width,
    H: height,
    /** Arayüzün yerleşeceği bölgenin merkezi (yazı alanı dışında). */
    uiCenter: portrait ? { x: width / 2, y: 1060 } : { x: width / 2 + 40, y: 430 },
  };
};

/** Seçenek: yatay ve dikey için ayrı değer. */
export const pick = <T,>(portrait: boolean, land: T, port: T) => (portrait ? port : land);

export type Cam = {
  fx: number;
  fy: number;
  s: number;
  rx?: number;
  ry?: number;
  tx?: number;
  ty?: number;
};

/**
 * Kamera: `children` (w×h sahne) içindeki (fx, fy) noktasını ekranda (tx, ty)'ye koyar ve s kadar
 * büyütür. rx/ry hafif perspektif eğimi (derece).
 */
export const Camera: React.FC<{ cam: Cam; w: number; h: number; children: React.ReactNode }> = ({
  cam,
  w,
  h,
  children,
}) => {
  const L = useLayout();
  const tx = cam.tx ?? L.uiCenter.x;
  const ty = cam.ty ?? L.uiCenter.y;
  return (
    <AbsoluteFill
      style={{ perspective: 2600, perspectiveOrigin: `${tx}px ${ty}px`, overflow: "hidden" }}
    >
      <div
        style={{
          position: "absolute",
          left: tx - cam.fx,
          top: ty - cam.fy,
          width: w,
          height: h,
          transformOrigin: `${cam.fx}px ${cam.fy}px`,
          transform: `rotateX(${cam.rx ?? 0}deg) rotateY(${cam.ry ?? 0}deg) scale(${cam.s})`,
        }}
      >
        {children}
      </div>
    </AbsoluteFill>
  );
};

/** Kamera anahtar kareleri arasında yumuşak geçiş. */
export const camAt = (frame: number, keys: { f: number; c: Cam }[], ease = EASE_IN_OUT): Cam => {
  const frames = keys.map((k) => k.f);
  const v = (sel: (c: Cam) => number) =>
    kf(
      frame,
      frames,
      keys.map((k) => sel(k.c)),
      ease,
    );
  return {
    fx: v((c) => c.fx),
    fy: v((c) => c.fy),
    s: v((c) => c.s),
    rx: v((c) => c.rx ?? 0),
    ry: v((c) => c.ry ?? 0),
    tx: keys[0].c.tx === undefined ? undefined : v((c) => c.tx ?? 0),
    ty: keys[0].c.ty === undefined ? undefined : v((c) => c.ty ?? 0),
  };
};

/** Koyu arka plan: ince nokta ızgarası ve sıcak bir ışık; her sahnenin altında. */
export const Backdrop: React.FC<{ glow?: number; drift?: number }> = ({ glow = 1, drift = 0 }) => {
  const frame = useCurrentFrame();
  const d = drift || frame * 0.15;
  return (
    <AbsoluteFill style={{ background: "#0c0c0c" }}>
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(255,255,255,0.07) 1.2px, transparent 1.2px)",
          backgroundSize: "34px 34px",
          backgroundPosition: `${d}px ${d * 0.4}px`,
          maskImage: "radial-gradient(ellipse 70% 70% at 50% 45%, #000 30%, transparent 85%)",
          WebkitMaskImage: "radial-gradient(ellipse 70% 70% at 50% 45%, #000 30%, transparent 85%)",
        }}
      />
      <AbsoluteFill
        style={{
          opacity: 0.55 * glow,
          background: `radial-gradient(60% 50% at 70% 30%, ${BRAND}22, transparent 70%), radial-gradient(50% 40% at 20% 90%, #6aabf114, transparent 70%)`,
        }}
      />
    </AbsoluteFill>
  );
};

/** Yazı bölgesi: yatayda sol şerit (x < CAP_W), dikeyde üst şerit (y < CAP_H). */
export const CAP_W = 700;
export const CAP_H = 640;

/**
 * Arayüz katmanı: yazı bölgesinin altında kalan kısmı karartmak yerine maskeyle siler
 * (m = 1 tam maske, 0 maske yok). Arayüzün kendisi hiç koyulaşmaz.
 */
export const UiLayer: React.FC<{ m: number; children: React.ReactNode; style?: React.CSSProperties }> = ({
  m,
  children,
  style,
}) => {
  const L = useLayout();
  const a = Math.max(0, Math.min(1, m));
  const lo = `rgba(0,0,0,${(1 - a).toFixed(3)})`;
  const mask = L.portrait
    ? `linear-gradient(180deg, ${lo} 0px, ${lo} ${CAP_H - 60}px, #000 ${CAP_H + 110}px)`
    : `linear-gradient(90deg, ${lo} 0px, ${lo} ${CAP_W - 60}px, #000 ${CAP_W + 150}px)`;
  return (
    <AbsoluteFill style={{ ...style, maskImage: mask, WebkitMaskImage: mask }}>{children}</AbsoluteFill>
  );
};

/**
 * Kinetik başlık: kelimeler alttan maskeyle açılır, çıkışta yukarı kayar.
 * `*kelime*` vurgu rengiyle yazılır. Satırlar dizi olarak verilir (dikeyde ayrı satır kırımı).
 */
export const Caption: React.FC<{
  lines: string[];
  label?: string;
  start: number;
  end: number;
  size?: number;
  /** Yatayda yer: alt-sol (varsayılan) ya da sol-orta. */
  place?: "bottom" | "left";
}> = ({ lines, label, start, end, size, place = "bottom" }) => {
  const frame = useCurrentFrame();
  const L = useLayout();
  const fs = size ?? (L.portrait ? 92 : 84);
  if (frame < start - 2 || frame > end + 16) return null;
  let wi = 0;
  const out = kf(frame, [end, end + 10], [0, 1], EASE_IN_OUT);
  const pos: React.CSSProperties = L.portrait
    ? { left: 90, right: 90, top: 250 }
    : place === "left"
      ? { left: 110, width: CAP_W - 150, top: "50%", translate: "0 -50%" }
      : { left: 110, width: CAP_W - 150, bottom: 120 };
  return (
    <div style={{ position: "absolute", ...pos, fontFamily: SANS, color: "#f4f3ef" }}>
      {label ? (
        <div
          style={{
            fontFamily: MONO,
            fontSize: L.portrait ? 26 : 22,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: BRAND,
            marginBottom: 22,
            opacity: kf(frame, [start, start + 10], [0, 1], EASE_OUT) * (1 - out),
            translate: `0 ${(1 - kf(frame, [start, start + 14], [0, 1], EASE_OUT)) * 12}px`,
          }}
        >
          {label}
        </div>
      ) : null}
      {lines.map((line, li) => (
        <div
          key={li}
          style={{
            display: "flex",
            flexWrap: "wrap",
            columnGap: fs * 0.24,
            overflow: "hidden",
            paddingBottom: fs * 0.14,
            marginBottom: -fs * 0.1,
          }}
        >
          {line.split(" ").map((word, i) => {
            const delay = wi++ * 2;
            const p = kf(frame, [start + delay, start + delay + 14], [0, 1], EASE_OUT);
            const accent = word.startsWith("*");
            const text = word.replace(/\*/g, "");
            return (
              <span
                key={i}
                style={{
                  display: "inline-block",
                  fontSize: fs,
                  fontWeight: 600,
                  letterSpacing: "-0.035em",
                  lineHeight: 1.04,
                  color: accent ? BRAND : undefined,
                  translate: `0 ${(1 - p) * 110 - out * 18}%`,
                  opacity: 1 - out,
                }}
              >
                {text}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};
