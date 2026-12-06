// Telefon: mobil görünüm (components/mobile-view.tsx, mobile-strips.tsx) + sistem bildirimi.
import type React from "react";
import { Brain, Check, FolderOpen, MessageCircle, SquareKanban, UsersRound } from "lucide-react";
import { SANS } from "../fonts";
import { STATUS, useTheme } from "../theme";
import { LogoMark } from "../logo/Logo";
import { Face, type AgentState } from "./AgentCard";
import { ResultCard } from "./Home";

export const PHONE_W = 400;
export const PHONE_H = 860;

const TEAM: { n: string; s: AgentState }[] = [
  { n: "Pixel", s: "thinking" },
  { n: "Byte", s: "writing" },
  { n: "Nova", s: "review" },
  { n: "Luna", s: "command" },
  { n: "Bolt", s: "review" },
  { n: "Mochi", s: "idle" },
];

const ring = (s: AgentState) =>
  s === "thinking"
    ? STATUS.thinking
    : s === "review"
      ? STATUS.waiting
      : s === "idle"
        ? STATUS.idle
        : STATUS.running;

export type PhoneState = {
  /** Bildirim bandı (0–1 iner, sonra kalkar). */
  notif: number;
  /** Onay düğmesine basma (0–1). */
  press: number;
  /** Onaylandı durumu (0–1). */
  approved: number;
  /** Dokunma halkası (0–1, 0 = yok). */
  tap: number;
  /** İçerik kayması (px). */
  scroll: number;
};

export const Phone: React.FC<{ s: PhoneState; style?: React.CSSProperties }> = ({ s, style }) => {
  const th = useTheme();
  return (
    <div
      style={{
        width: PHONE_W,
        height: PHONE_H,
        borderRadius: 62,
        background: "#0b0b0b",
        padding: 11,
        boxShadow: "0 0 0 1.5px #3a3a3a, 0 0 0 4px #161616, 0 60px 120px -40px rgba(0,0,0,0.9)",
        fontFamily: SANS,
        ...style,
      }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          borderRadius: 52,
          overflow: "hidden",
          background: th.bg,
          color: th.fg,
        }}
      >
        {/* durum çubuğu */}
        <div
          style={{
            height: 50,
            display: "flex",
            alignItems: "center",
            padding: "6px 30px 0 34px",
            position: "relative",
            zIndex: 2,
            background: th.bg,
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          9:41
          <span style={{ marginLeft: "auto", display: "flex", gap: 5, alignItems: "flex-end" }}>
            {[5, 8, 11, 14].map((h) => (
              <span key={h} style={{ width: 3.5, height: h, borderRadius: 1, background: th.fg }} />
            ))}
            <span
              style={{
                width: 24,
                height: 12,
                borderRadius: 4,
                border: `1.5px solid ${th.fg}`,
                marginLeft: 6,
                padding: 1.5,
              }}
            >
              <span
                style={{
                  display: "block",
                  width: "78%",
                  height: "100%",
                  borderRadius: 2,
                  background: th.fg,
                }}
              />
            </span>
          </span>
        </div>
        <div
          style={{
            position: "absolute",
            top: 12,
            left: "50%",
            translate: "-50% 0",
            width: 110,
            height: 32,
            borderRadius: 20,
            background: "#000",
            zIndex: 3,
          }}
        />
        <div style={{ translate: `0 ${-s.scroll}px` }}>
          <div style={{ display: "flex", alignItems: "center", padding: "10px 20px 12px" }}>
            <span style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-0.02em" }}>Home</span>
            <span
              style={{
                marginLeft: "auto",
                width: 34,
                height: 34,
                borderRadius: 34,
                background: th.fgSoft,
                color: th.bg,
                display: "grid",
                placeItems: "center",
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              A
            </span>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "6px 14px 14px",
              borderBottom: `1px solid ${th.border}`,
            }}
          >
            {TEAM.map((t) => (
              <div
                key={t.n}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}
              >
                <span
                  style={{
                    width: 50,
                    height: 50,
                    borderRadius: 50,
                    border: `2px solid ${ring(t.s)}`,
                    overflow: "hidden",
                    display: "grid",
                    placeItems: "center",
                    background: th.term,
                  }}
                >
                  <Face state={t.s} size={58} />
                </span>
                <span style={{ fontSize: 11.5, color: th.fgSoft }}>{t.n}</span>
              </div>
            ))}
          </div>
          <div style={{ padding: "14px 14px 0" }}>
            <div style={{ fontSize: 13, color: th.mutedFg, fontWeight: 500, margin: "0 4px 10px" }}>
              Needs you · 1
            </div>
            <div style={{ position: "relative" }}>
              <ResultCard
                approve={s.press}
                wide
                style={{ boxShadow: `0 0 0 ${2 * (1 - s.approved)}px ${STATUS.waiting}55` }}
              />
              {/* onaylandı katmanı */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  borderRadius: 12,
                  background: th.card,
                  opacity: s.approved,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  border: `1px solid ${STATUS.done}66`,
                }}
              >
                <span
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 64,
                    background: STATUS.done,
                    display: "grid",
                    placeItems: "center",
                    scale: String(0.6 + 0.4 * s.approved),
                  }}
                >
                  <Check size={36} color="#10200a" strokeWidth={3} />
                </span>
                <span style={{ fontSize: 18, fontWeight: 600 }}>Approved</span>
                <span style={{ fontSize: 13, color: th.mutedFg }}>
                  Merged into main · Nova is on the next task
                </span>
              </div>
            </div>
            {["Pick a hero image for the landing page", "Spacing scale: 4 px or 8 px base?"].map(
              (t, i) => (
                <div
                  key={t}
                  style={{
                    marginTop: 10,
                    borderRadius: 12,
                    border: `1px solid ${th.border}`,
                    background: th.card,
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{t}</div>
                  <div style={{ fontSize: 12, color: th.mutedFg, marginTop: 3 }}>
                    {i ? "Design system" : "Website"} · decision needed
                  </div>
                </div>
              ),
            )}
            <div
              style={{ fontSize: 13, color: th.mutedFg, fontWeight: 500, margin: "18px 4px 8px" }}
            >
              Done today · 3
            </div>
            {[
              { t: "Sign-in API merged into main", w: "Byte · Mensyn", s: "writing" as AgentState },
              { t: "Push notification fix", w: "Luna · Mobile app", s: "command" as AgentState },
              { t: "Changelog for v0.9", w: "Luna · Docs", s: "command" as AgentState },
            ].map((r) => (
              <div
                key={r.t}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "10px 6px",
                  borderBottom: `1px solid ${th.border}`,
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 22,
                    background: STATUS.done,
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                  }}
                >
                  <Check size={13} color="#10200a" strokeWidth={3} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 500 }}>{r.t}</div>
                  <div style={{ fontSize: 11.5, color: th.mutedFg, marginTop: 2 }}>{r.w}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* alt sekme çubuğu */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: 84,
            borderTop: `1px solid ${th.border}`,
            background: th.bg,
            display: "flex",
            justifyContent: "space-around",
            paddingTop: 10,
          }}
        >
          {[
            { l: "Chat", I: MessageCircle },
            { l: "Home", I: UsersRound },
            { l: "To-dos", I: SquareKanban },
            { l: "Files", I: FolderOpen },
            { l: "Brain", I: Brain },
          ].map(({ l, I }) => (
            <div
              key={l}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                color: l === "Home" ? th.brand : th.mutedFg,
              }}
            >
              <I size={22} strokeWidth={1.7} />
              {l}
            </div>
          ))}
        </div>
        {/* bildirim */}
        <div
          style={{
            position: "absolute",
            left: 10,
            right: 10,
            // durum çubuğunun altına oturur ve onun üstünde çizilir (önceden çubuk üst yarısını örtüyordu)
            top: 54,
            zIndex: 4,
            borderRadius: 22,
            background: th.dark ? "#2b2b2b" : "#f2f2f2",
            boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
            padding: "12px 14px",
            display: "flex",
            gap: 12,
            alignItems: "center",
            translate: `0 ${(s.notif - 1) * 180}px`,
            opacity: s.notif > 0 ? 1 : 0,
          }}
        >
          <LogoMark size={38} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", fontSize: 13.5, fontWeight: 600 }}>
              Mensyn
              <span
                style={{ marginLeft: "auto", fontSize: 12, fontWeight: 400, color: th.mutedFg }}
              >
                now
              </span>
            </div>
            <div style={{ fontSize: 13.5, marginTop: 2 }}>
              Nova finished: Onboarding flow is ready.
            </div>
            <div style={{ fontSize: 13.5, color: th.mutedFg }}>Tap to review and approve.</div>
          </div>
        </div>
        {/* dokunma halkası */}
        {s.tap > 0 ? (
          <div
            style={{
              position: "absolute",
              left: 62,
              top: 470,
              width: 56,
              height: 56,
              borderRadius: 56,
              translate: "-50% -50%",
              background: "rgba(255,255,255,0.22)",
              boxShadow: `0 0 0 ${(1 - s.tap) * 20}px rgba(255,255,255,${0.12 * s.tap})`,
              scale: String(0.6 + 0.4 * s.tap),
              opacity: s.tap,
            }}
          />
        ) : null}
      </div>
    </div>
  );
};
