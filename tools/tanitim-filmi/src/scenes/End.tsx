// Sahne 7 (vuruş 80–son): canlı logo, tek cümle, GitHub. Ekip yok (sahip notu, kart #192). Film son karelerde kararır.
import type React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { Backdrop, useLayout } from "../film/kit";
import { SANS } from "../fonts";
import { BRAND, LogoLockup } from "../logo/Logo";
import { b, BEAT, EASE_OUT, kf } from "../timing";

/** Logo oturduktan sonra noktalardan geçen dalganın başlangıcı ve bir turu (uygulamadaki gibi 2,4 sn). */
const WAVE_FROM = 84;
const WAVE_CYCLE = 144;

/** GitHub işareti (Octicons mark-github, MIT). */
const GitHubMark: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

export const EndScene: React.FC<{ githubUrl: string }> = ({ githubUrl }) => {
  const f = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const L = useLayout();
  const P = L.portrait;
  const beat = f / BEAT;
  const logo = kf(f, [0, 70], [0, 1], (x) => x);
  const tag = kf(beat, [1.6, 2.3], [0, 1], EASE_OUT);
  const gh = kf(beat, [3.2, 3.9], [0, 1], EASE_OUT);
  // ikinci parça (~40,7 sn): blok hafifçe yükselir, GitHub düğmesi büyür
  const phase = kf(beat, [6.2, 7.4], [0, 1], EASE_OUT);
  const fadeOut = kf(f, [durationInFrames - 26, durationInFrames - 2], [0, 1]);
  const push = 1 + kf(f, [0, durationInFrames], [0, 1], (x) => x * (2 - x)) * 0.1;
  return (
    <AbsoluteFill>
      <Backdrop glow={1.4} />
      <AbsoluteFill
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          scale: String(push),
          fontFamily: SANS,
          color: "#f4f3ef",
          paddingBottom: P ? 200 : 40,
          translate: `0 ${-phase * (P ? 70 : 40)}px`,
        }}
      >
        <LogoLockup height={P ? 560 : 420} reveal={logo} wave={(f - WAVE_FROM) / WAVE_CYCLE} />
        <div
          style={{
            fontSize: P ? 60 : 46,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            marginTop: P ? 26 : 16,
            opacity: tag,
            translate: `0 ${(1 - tag) * 20}px`,
            color: "#e8e6df",
            textAlign: "center",
          }}
        >
          {P ? (
            <>
              Your AI team,
              <br />
              on your desktop.
            </>
          ) : (
            "Your AI team, on your desktop."
          )}
        </div>
        <div
          style={{
            marginTop: (P ? 56 : 44) + phase * (P ? 40 : 30),
            scale: String(1 + phase * 0.4),
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: P ? "18px 30px" : "14px 26px",
            borderRadius: 999,
            border: `1.5px solid ${phase > 0 ? `rgba(217,119,87,${0.16 + phase * 0.6})` : "rgba(255,255,255,0.16)"}`,
            background: "rgba(255,255,255,0.04)",
            fontSize: P ? 36 : 28,
            fontWeight: 500,
            opacity: gh,
            translate: `0 ${(1 - gh) * 20}px`,
          }}
        >
          <GitHubMark size={P ? 34 : 30} />
          <span>{githubUrl ? githubUrl : "Open source on GitHub"}</span>
          <span
            style={{ width: 8, height: 8, borderRadius: 8, background: BRAND, marginLeft: 4 }}
          />
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "#000", opacity: fadeOut }} />
    </AbsoluteFill>
  );
};

export const END_FROM = b(80);
