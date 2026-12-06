// Sahne 5a (vuruş 66–72): her vuruşta bir tema; çapraz silme geçişi.
import type React from "react";
import { AbsoluteFill, Easing, useCurrentFrame } from "remotion";
import { Backdrop, Camera, Caption, pick, useLayout, UiLayer } from "../film/kit";
import { MONO } from "../fonts";
import { BRAND } from "../logo/Logo";
import { CONTRAST, DARK, LIGHT, NIGHT, OLED, PAPER, ThemeCtx, type Palette } from "../theme";
import { b, BEAT, EASE_OUT, kf } from "../timing";
import { ChatPage } from "../ui/Chat";
import { APP_H, APP_W, AppWindow } from "../ui/Shell";
import { AGENTS, cardAt, chatAt } from "./Team";

const BASE = 66;
// yumuşak eğri: koyu↔açık geçişte kare başına parlaklık değişimi düşük kalır
const WIPE_EASE = Easing.bezier(0.4, 0, 0.6, 1);
// açık temalar ortada toplanır: koyu↔açık sıçraması iki kez olur
const THEMES = [DARK, NIGHT, LIGHT, PAPER, OLED, CONTRAST];

const Window: React.FC<{ th: Palette; frame: number }> = ({ th, frame }) => {
  const beat = 31;
  const cards = AGENTS.map((a) => ({ ...cardAt(a, beat, frame), pulse: 0 }));
  return (
    <ThemeCtx.Provider value={th}>
      <AppWindow active="chat">
        <ChatPage s={chatAt(beat, frame)} cards={cards} frame={frame} pending="4 running" />
      </AppWindow>
    </ThemeCtx.Provider>
  );
};

export const ThemesScene: React.FC = () => {
  const f = useCurrentFrame();
  const L = useLayout();
  const P = L.portrait;
  const beat = f / BEAT;
  const i = Math.min(THEMES.length - 1, Math.floor(beat));
  const wipe = kf(beat - i, [0, 0.7], [0, 1], WIPE_EASE);
  const prev = THEMES[Math.max(0, i - 1)];
  const cur = THEMES[i];
  const enter = kf(f, [0, 14], [0, 1], EASE_OUT);
  const cam = P
    ? {
        fx: 800,
        fy: 450,
        s: 0.8 + beat * 0.012 + (1 - enter) * 0.5,
        rx: 3,
        ry: -3,
        tx: 540,
        ty: 1120,
      }
    : {
        fx: 800,
        fy: 450,
        s: 0.78 + beat * 0.01 + (1 - enter) * 0.5,
        rx: 3,
        ry: -6,
        tx: 1300,
        ty: 520,
      };
  // çapraz silme: yeni tema sol üstten sağ alta açılır
  const W = APP_W;
  const H = APP_H;
  const d = wipe * (W + H) * 1.05;
  const clip = `polygon(0 0, ${d}px 0, ${d - H}px ${H}px, 0 ${H}px)`;
  return (
    <AbsoluteFill>
      <Backdrop />
      <UiLayer m={1}>
      <Camera cam={cam} w={APP_W} h={APP_H}>
        <div style={{ position: "absolute", inset: 0 }}>
          <Window th={i === 0 ? cur : prev} frame={f + b(BASE)} />
        </div>
        {i > 0 ? (
          <div style={{ position: "absolute", inset: 0, clipPath: clip }}>
            <Window th={cur} frame={f + b(BASE)} />
          </div>
        ) : null}
      </Camera>
      </UiLayer>
      {/* tema adı */}
      <div
        style={{
          position: "absolute",
          ...(P ? { left: 90, top: 600 } : { left: 120, top: 720 }),
          display: "flex",
          gap: 10,
          alignItems: "center",
          fontFamily: MONO,
          fontSize: P ? 26 : 22,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "#f4f3ef",
          opacity: enter,
        }}
      >
        {THEMES.map((t, k) => (
          <span
            key={t.id}
            style={{
              width: k === i ? (P ? 22 : 18) : P ? 14 : 12,
              height: k === i ? (P ? 22 : 18) : P ? 14 : 12,
              borderRadius: 999,
              background: t.bg,
              boxShadow: `0 0 0 1.5px ${k === i ? BRAND : "rgba(255,255,255,0.3)"}`,
            }}
          />
        ))}
        <span style={{ marginLeft: 8, minWidth: P ? 300 : 260 }}>{cur.name}</span>
      </div>
      <Caption
        label="05 · Themes"
        lines={pick(P, ["Make it", "*yours.*"], ["Make it *yours.*"])}
        place="left"
        start={4}
        end={b(5.4)}
      />
    </AbsoluteFill>
  );
};
