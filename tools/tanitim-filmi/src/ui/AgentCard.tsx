// Ekip kartı: apps/web/src/components/team/team-view.tsx kartının filmdeki karşılığı.
// Ölçüler canlı uygulamadan (1600×900, koyu tema) alındı.
import type React from "react";
import { Img, staticFile } from "remotion";
import { SANS } from "../fonts";
import { STATUS, useTheme } from "../theme";

export type AgentState = "idle" | "thinking" | "writing" | "command" | "tests" | "review" | "done";

const STATE: Record<AgentState, { label: string; color: string; face: string }> = {
  idle: { label: "Idle", color: STATUS.idle, face: "waiting" },
  thinking: { label: "Thinking", color: STATUS.thinking, face: "thinking" },
  writing: { label: "Writing", color: STATUS.running, face: "running" },
  command: { label: "Running a command", color: STATUS.running, face: "running2" },
  tests: { label: "Running tests", color: STATUS.running, face: "running" },
  review: { label: "Awaiting review", color: STATUS.waiting, face: "waiting" },
  done: { label: "Done", color: STATUS.done, face: "waiting" },
};

export const Face: React.FC<{ state: AgentState; size: number; style?: React.CSSProperties }> = ({
  state,
  size,
  style,
}) => (
  <Img
    src={staticFile(`faces/${STATE[state].face}.png`)}
    style={{
      width: size,
      height: size * (176 / 211),
      objectFit: "cover",
      filter: state === "idle" ? "saturate(0.55) brightness(0.9)" : undefined,
      maskImage: "radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%)",
      WebkitMaskImage: "radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%)",
      ...style,
    }}
  />
);

/** Token halkası: kartın sol altındaki küçük ilerleme dairesi. */
const Ring: React.FC<{ p: number; color: string }> = ({ p, color }) => {
  const r = 5.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" style={{ rotate: "-90deg" }}>
      <circle cx={7} cy={7} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={1.6} />
      <circle
        cx={7}
        cy={7}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeDasharray={`${c * p} ${c}`}
        strokeLinecap="round"
      />
    </svg>
  );
};

export type AgentCardProps = {
  name: string;
  model?: string;
  state: AgentState;
  project?: string;
  title?: string;
  activity?: string;
  tokens?: string;
  elapsed?: string;
  ring?: number;
  /** Üst kenardaki gezen ışığın konumu (0–1); iş sürerken. */
  sweep?: number;
  /** Durum değişimi vurgusu (0–1): rozet ve kenar parlar. */
  pulse?: number;
  width?: number;
  height?: number;
  style?: React.CSSProperties;
};

export const AgentCard: React.FC<AgentCardProps> = ({
  name,
  model = "Opus 5.5",
  state,
  project,
  title,
  activity,
  tokens = "—",
  elapsed = "",
  ring = 0,
  sweep = 0,
  pulse = 0,
  width = 352,
  height = 272,
  style,
}) => {
  const th = useTheme();
  const s = STATE[state];
  const live =
    state === "thinking" || state === "writing" || state === "command" || state === "tests";
  return (
    <div
      style={{
        position: "relative",
        width,
        height,
        borderRadius: 12,
        background: th.term,
        boxShadow: `0 0 0 1px rgba(255,255,255,${0.06 + pulse * 0.1}), 0 1px 2px rgba(0,0,0,0.3), 0 10px 28px -14px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.07)`,
        fontFamily: SANS,
        color: th.termFg,
        overflow: "hidden",
        ...style,
      }}
    >
      {/* üst ışık: iş sürerken durum renginde ince iz ve gezen parlama */}
      <div
        style={{
          position: "absolute",
          inset: "0 0 auto 0",
          height: 1,
          opacity: live ? 1 : 0,
          background: `linear-gradient(90deg, transparent, ${s.color}55 30%, ${s.color}55 70%, transparent)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: `${-34 + sweep * 134}%`,
          width: "34%",
          height: 1,
          opacity: live ? 1 : 0,
          background: `linear-gradient(90deg, transparent, ${s.color}, transparent)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: live ? 0.9 : 0,
          background: `radial-gradient(120% 60% at 80% 0%, ${s.color}14, transparent 60%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: "14px 16px 14px 16px",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, height: 14 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>{name}</span>
          <span style={{ fontSize: 11, color: th.termMuted }}>{model}</span>
          <span
            style={{
              marginLeft: "auto",
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 11.5,
              fontWeight: 500,
              color: s.color,
              scale: String(1 + pulse * 0.08),
              transformOrigin: "right center",
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 6,
                background: state === "review" || state === "idle" ? "transparent" : s.color,
                boxShadow: state === "review" ? `inset 0 0 0 1.4px ${s.color}` : undefined,
                border: state === "idle" ? `1.4px solid ${s.color}` : undefined,
              }}
            />
            {s.label}
          </span>
        </div>
        {state === "idle" ? (
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              textAlign: "center",
              paddingBottom: 6,
            }}
          >
            <Face state="idle" size={104} style={{ marginBottom: 4 }} />
            <div style={{ fontSize: 12.5, color: th.termSoft, lineHeight: 1.45, maxWidth: 260 }}>
              {activity}
            </div>
            {title ? <div style={{ fontSize: 11.5, color: th.termMuted }}>{title}</div> : null}
          </div>
        ) : (
          <>
            <div style={{ display: "flex", marginTop: 14 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {project ? (
                  <div style={{ fontSize: 11.5, color: th.termMuted, marginBottom: 6 }}>
                    {project}
                  </div>
                ) : null}
                {title ? (
                  <div
                    style={{
                      fontSize: 15.5,
                      fontWeight: 600,
                      lineHeight: 1.3,
                      letterSpacing: "-0.005em",
                    }}
                  >
                    {title}
                  </div>
                ) : null}
              </div>
              <Face
                state={state}
                size={78}
                style={{ marginTop: -14, marginRight: -10, flexShrink: 0 }}
              />
            </div>
            <div style={{ flex: 1 }} />
            {activity ? (
              <div
                style={{
                  fontSize: 12.5,
                  lineHeight: 1.55,
                  color: th.termSoft,
                  marginBottom: 18,
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                }}
              >
                {activity}
              </div>
            ) : null}
          </>
        )}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 11.5,
            color: th.termSoft,
          }}
        >
          <Ring p={ring} color={live ? STATUS.done : th.termMuted} />
          <span style={{ fontVariantNumeric: "tabular-nums" }}>{tokens}</span>
          <span
            style={{ marginLeft: "auto", color: th.termMuted, fontVariantNumeric: "tabular-nums" }}
          >
            {elapsed}
          </span>
        </div>
      </div>
    </div>
  );
};
