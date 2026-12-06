// Sahne 3 (vuruş 32–48): sonuç kartı Home'daki gelen kutusuna düşer, proje çizgisi yükselir.
import type React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Backdrop, Camera, Caption, camAt, pick, UiLayer, useLayout, type Cam } from "../film/kit";
import { DARK, ThemeCtx } from "../theme";
import { b, BEAT, EASE_OUT, kf } from "../timing";
import { HomePage, type HomeState } from "../ui/Home";
import { APP_H, APP_W, AppWindow } from "../ui/Shell";

const BASE = 32;

export const homeAt = (beat: number): HomeState => ({
  drop: kf(beat, [BASE + 2, BASE + 2.7], [0, 1], EASE_OUT),
  select: kf(beat, [BASE + 10.9, BASE + 11.5], [0, 1], EASE_OUT),
  rise: kf(beat, [BASE + 7.8, BASE + 9.8], [0, 1]),
  approve: 0,
});

export const InboxScene: React.FC = () => {
  const f = useCurrentFrame();
  const L = useLayout();
  const P = L.portrait;
  const lb = (k: number) => b(BASE + k) - b(BASE);
  const beat = BASE + f / BEAT;
  const card = { fx: 560, fy: 262 };
  const keys: { f: number; c: Cam }[] = P
    ? [
        { f: 0, c: { fx: 522, fy: 430, s: 1.9, ry: 3, tx: 540, ty: 1110 } },
        { f: lb(2), c: { fx: 522, fy: 330, s: 2.15, tx: 540, ty: 1060 } },
        { f: lb(3.6), c: { ...card, s: 2.4, tx: 540, ty: 1010 } },
        { f: lb(7), c: { ...card, s: 2.45, tx: 540, ty: 1010 } },
        { f: lb(8.2), c: { fx: 1150, fy: 270, s: 1.3, tx: 540, ty: 1040 } },
        { f: lb(9.6), c: { fx: 1150, fy: 450, s: 1.32, tx: 540, ty: 1090 } },
        { f: lb(10.8), c: { ...card, s: 2.35, tx: 540, ty: 1010 } },
        { f: lb(12), c: { ...card, s: 2.2, tx: 540, ty: 1030 } },
      ]
    : [
        { f: 0, c: { fx: 760, fy: 400, s: 1.3, tx: 1300, ty: 520 } },
        { f: lb(2), c: { fx: 700, fy: 330, s: 1.36, tx: 1300, ty: 500 } },
        { f: lb(3.6), c: { ...card, s: 1.72, tx: 1300, ty: 470 } },
        { f: lb(7), c: { ...card, s: 1.78, tx: 1300, ty: 470 } },
        { f: lb(8.2), c: { fx: 1160, fy: 280, s: 1.5, tx: 1290, ty: 470 } },
        { f: lb(9.6), c: { fx: 1160, fy: 430, s: 1.48, tx: 1290, ty: 480 } },
        { f: lb(10.8), c: { ...card, s: 1.75, tx: 1300, ty: 470 } },
        { f: lb(12), c: { ...card, s: 1.65, tx: 1300, ty: 480 } },
      ];
  const cam = camAt(f, keys);
  // giriş: savurma (yatay kayma + hareket bulanıklığı)
  const whip = kf(f, [0, 12], [1, 0], EASE_OUT);
  return (
    <ThemeCtx.Provider value={DARK}>
      <AbsoluteFill>
        <Backdrop />
        <UiLayer
          m={1}
          style={{
            translate: `${whip * 420}px 0`,
            filter: whip > 0.02 ? `blur(${whip * 14}px)` : undefined,
          }}
        >
          <Camera cam={cam} w={APP_W} h={APP_H}>
            <AppWindow active="home">
              <HomePage s={homeAt(beat)} />
            </AppWindow>
          </Camera>
        </UiLayer>
        <Caption
          label="03 · Results"
          lines={pick(
            P,
            ["Results land in", "your *inbox.*"],
            ["Results land", "in your *inbox.*"],
          )}
          start={lb(3)}
          end={lb(7.2)}
          place="left"
        />
        <Caption
          lines={pick(P, ["Tested. Reviewed.", "Ready."], ["Tested.", "Reviewed.", "*Ready.*"])}
          start={lb(7.8)}
          end={lb(11.6)}
          place="left"
        />
      </AbsoluteFill>
    </ThemeCtx.Provider>
  );
};
