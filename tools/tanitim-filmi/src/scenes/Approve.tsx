// Sahne 4 (vuruş 52–70): telefona bildirim gelir, bildirime ve onaya dokunulur, onaylanır.
import type React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Backdrop, Camera, Caption, pick, UiLayer, useLayout } from "../film/kit";
import { STATUS, DARK, ThemeCtx } from "../theme";
import { b, BEAT, EASE_IN_OUT, EASE_OUT, kf } from "../timing";
import { HomePage } from "../ui/Home";
import { Phone, PHONE_H, PHONE_W } from "../ui/Phone";
import { APP_H, APP_W, AppWindow } from "../ui/Shell";
import { homeAt } from "./Inbox";

const BASE = 48;

export const ApproveScene: React.FC = () => {
  const f = useCurrentFrame();
  const L = useLayout();
  const P = L.portrait;
  const lb = (k: number) => b(BASE + k) - b(BASE);
  const beat = f / BEAT;

  // masaüstü geride kalır
  const recede = kf(f, [0, lb(1.6)], [0, 1], EASE_OUT);
  const deskCam = P
    ? { fx: 560, fy: 300, s: 2.2 - recede * 0.5, tx: 540, ty: 1000 }
    : {
        fx: 560 + recede * 300,
        fy: 300 + recede * 120,
        s: 1.8 - recede * 0.62,
        tx: 1300 - recede * 60,
        ty: 450,
      };

  // telefon
  const rise = kf(f, [0, lb(1.8)], [0, 1], EASE_OUT);
  const notif =
    kf(beat, [2, 2.6], [0, 1], EASE_OUT) * (1 - kf(beat, [5.2, 5.8], [0, 1], EASE_IN_OUT));
  const tapN = kf(beat, [4.5, 4.9, 5.4], [0, 1, 0]);
  const tapA = kf(beat, [12.6, 13.1, 14.6, 15.2], [0, 1, 1, 0]);
  const press = kf(beat, [12.9, 13.4], [0, 1], EASE_OUT) * (1 - kf(beat, [15.8, 16.1], [0, 1]));
  const approved = kf(beat, [16, 16.5], [0, 1], EASE_OUT);
  const push = kf(beat, [5.6, 15.6], [0, 1], EASE_IN_OUT);
  const burst = kf(beat, [16, 17.4], [0, 1], EASE_OUT);
  // vuruş 17,4–18: telefon büyüyerek tema sahnesine geçer
  const through = kf(beat, [17.3, 18], [0, 1], EASE_IN_OUT);

  const phoneScale = (P ? 1.22 : 1.06) * (1 + push * (P ? 0.3 : 0.48)) * (1 + through * 0.5);
  const phoneX = P ? 540 : 1290 - push * 60;
  const phoneY = (P ? 1130 : 545) + (1 - rise) * 1100 + push * (P ? 80 : 150);
  const origin = { x: PHONE_W / 2, y: 470 };

  return (
    <ThemeCtx.Provider value={DARK}>
      <AbsoluteFill>
        <Backdrop />
        <UiLayer m={1 - through}>
        <Camera cam={deskCam} w={APP_W} h={APP_H}>
          <AppWindow active="home">
            <HomePage s={{ ...homeAt(BASE), select: 1 - recede }} />
          </AppWindow>
        </Camera>
        </UiLayer>
        <AbsoluteFill style={{ background: `rgba(10,10,10,${(P ? 0.4 : 0.3) * recede})` }} />
        {/* onay anında yeşil halka */}
        {burst > 0 && burst < 1 ? (
          <div
            style={{
              position: "absolute",
              left: phoneX,
              top: phoneY - (PHONE_H / 2 - origin.y) * phoneScale,
              width: 10,
              height: 10,
              borderRadius: 999,
              translate: "-50% -50%",
              boxShadow: `0 0 0 ${burst * (P ? 900 : 1100)}px ${STATUS.done}${Math.round(
                (1 - burst) * 40,
              )
                .toString(16)
                .padStart(2, "0")}`,
            }}
          />
        ) : null}
        <div
          style={{
            position: "absolute",
            left: phoneX - PHONE_W / 2,
            top: phoneY - PHONE_H / 2,
            width: PHONE_W,
            height: PHONE_H,
            transformOrigin: `${origin.x}px ${origin.y}px`,
            transform: `perspective(2000px) rotateY(${(1 - rise) * -24 + (P ? 0 : -7 + beat * 0.6)}deg) rotateZ(${(1 - rise) * 8}deg) scale(${phoneScale})`,
          }}
        >
          <Phone
            s={{
              notif,
              press,
              approved,
              tap: Math.max(tapA, 0),
              scroll: kf(beat, [6.2, 8.4, 10.2, 12.2], [0, 150, 150, 0], EASE_IN_OUT),
            }}
          />
          {/* bildirime dokunma */}
          {tapN > 0 ? (
            <div
              style={{
                position: "absolute",
                left: PHONE_W / 2,
                top: 104,
                width: 60,
                height: 60,
                borderRadius: 60,
                translate: "-50% -50%",
                background: "rgba(255,255,255,0.25)",
                scale: String(0.6 + 0.4 * tapN),
                opacity: tapN,
              }}
            />
          ) : null}
        </div>
        <Caption
          label="04 · Approve"
          lines={pick(P, ["Approve from", "your *phone.*"], ["Approve from", "your *phone.*"])}
          start={lb(2)}
          end={lb(9)}
          place="left"
        />
        <AbsoluteFill
          style={{ background: "#0c0c0c", opacity: kf(beat, [17.55, 17.98], [0, 1], EASE_IN_OUT) }}
        />
        <Caption
          lines={pick(P, ["One tap.", "No laptop needed."], ["One tap.", "No laptop needed."])}
          start={lb(9.8)}
          end={lb(15.4)}
          place="left"
        />
      </AbsoluteFill>
    </ThemeCtx.Provider>
  );
};
