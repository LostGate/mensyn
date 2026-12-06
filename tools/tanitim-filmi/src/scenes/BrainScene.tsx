// Sahne 5b (vuruş 72–80): Brain sayfası; arama yazılır, son değişen dosyalar gelir.
import type React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Backdrop, Camera, Caption, camAt, pick, UiLayer, useLayout, type Cam } from "../film/kit";
import { DARK, ThemeCtx } from "../theme";
import { b, BEAT, EASE_OUT, kf } from "../timing";
import { BrainPage } from "../ui/Brain";
import { APP_H, APP_W, AppWindow } from "../ui/Shell";

const BASE = 72;
const QUERY = "onboarding";

export const BrainScene: React.FC = () => {
  const f = useCurrentFrame();
  const L = useLayout();
  const P = L.portrait;
  const beat = f / BEAT;
  const lb = (k: number) => b(BASE + k) - b(BASE);
  const keys: { f: number; c: Cam }[] = P
    ? [
        { f: 0, c: { fx: 560, fy: 90, s: 2.2, tx: 540, ty: 980 } },
        { f: lb(2.6), c: { fx: 440, fy: 200, s: 2.1, tx: 540, ty: 1060 } },
        { f: lb(4.2), c: { fx: 1080, fy: 400, s: 1.55, tx: 540, ty: 1160 } },
        { f: lb(8), c: { fx: 1020, fy: 300, s: 1.95, ry: -3, tx: 540, ty: 1120 } },
      ]
    : [
        { f: 0, c: { fx: 640, fy: 110, s: 1.75, tx: 1300, ty: 380 } },
        { f: lb(2.6), c: { fx: 640, fy: 300, s: 1.5, tx: 1300, ty: 470 } },
        { f: lb(4.2), c: { fx: 1010, fy: 400, s: 1.32, tx: 1290, ty: 530 } },
        { f: lb(8), c: { fx: 1030, fy: 320, s: 1.55, tx: 1290, ty: 480 } },
      ];
  const cam = camAt(f, keys);
  const slide = kf(f, [0, 14], [1, 0], EASE_OUT);
  const typed = QUERY.slice(0, Math.round(kf(beat, [1.2, 3], [0, 1], (x) => x) * QUERY.length));
  return (
    <ThemeCtx.Provider value={DARK}>
      <AbsoluteFill>
        <Backdrop />
        <UiLayer m={1} style={{ translate: `0 ${slide * 260}px`, opacity: 1 - slide * 0.6 }}>
          <Camera cam={cam} w={APP_W} h={APP_H}>
            <AppWindow active="brain">
              <BrainPage
                s={{
                  query: typed,
                  caret: beat < 4.5 && Math.floor(f / 14) % 2 === 0,
                  rows: kf(beat, [0.2, 3.2], [0, 9.2]),
                  highlight: kf(beat, [3.4, 3.9], [0, 1], EASE_OUT),
                }}
              />
            </AppWindow>
          </Camera>
        </UiLayer>
        <Caption
          label="06 · Brain"
          lines={pick(
            P,
            ["A memory", "the whole team", "*shares.*"],
            ["A memory the", "whole team *shares.*"],
          )}
          start={lb(0.6)}
          end={lb(7.2)}
          place="left"
        />
      </AbsoluteFill>
    </ThemeCtx.Provider>
  );
};
