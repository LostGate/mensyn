// Sohbet sayfası: koordinatör sohbeti (components/coordinator) + ekip kartları ızgarası.
import type React from "react";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Mic,
  Plus,
  Power,
  RotateCw,
} from "lucide-react";
import { SANS } from "../fonts";
import { STATUS, useTheme } from "../theme";
import { AgentCard, type AgentCardProps } from "./AgentCard";
import { APP_H, APP_W, SIDEBAR_W } from "./Shell";

export type TaskRow = {
  title: string;
  who: string;
  meta: string;
  sub?: string;
  state: "run" | "done" | "wait";
};

export type ChatState = {
  typed: string;
  caret: boolean;
  /** Gönder düğmesine basma (0–1). */
  press: number;
  /** Kullanıcı balonu (0–1). */
  bubble: number;
  bubbleText: string;
  reply: string;
  teamRow: number;
  tasks: number;
  taskRows: TaskRow[];
  /** Sohbetin yukarı kayması (px). */
  scroll: number;
};

const HISTORY = [
  { q: "Should the website use the new screenshots?", a: "Yes, once the onboarding ships" },
  { q: "Which screens should the onboarding have?", a: "Welcome, connect Claude, pick a project" },
  { q: "Should new users see the team right away?", a: "Yes, with a short tour" },
  { q: "Phone approvals in the first release?", a: "Yes" },
];

export const CHAT_W = 590;
export const GRID_X = SIDEBAR_W + CHAT_W + 10;

const TaskIcon: React.FC<{ state: TaskRow["state"]; spin: number }> = ({ state, spin }) => {
  const th = useTheme();
  if (state === "done")
    return (
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: 16,
          background: th.mutedFg,
          display: "grid",
          placeItems: "center",
        }}
      >
        <Check size={11} color={th.card} strokeWidth={3} />
      </span>
    );
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" style={{ rotate: `${spin}deg` }}>
      <circle cx={8} cy={8} r={6.5} fill="none" stroke={th.border} strokeWidth={1.5} />
      {state === "run" ? (
        <circle
          cx={8}
          cy={8}
          r={6.5}
          fill="none"
          stroke={STATUS.running}
          strokeWidth={1.5}
          strokeDasharray="10 41"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
};

export const ChatColumn: React.FC<{ s: ChatState; frame: number }> = ({ s, frame }) => {
  const th = useTheme();
  const running = s.taskRows.filter((r) => r.state === "run").length;
  const done = s.taskRows.filter((r) => r.state === "done").length;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: CHAT_W,
        height: APP_H,
        fontFamily: SANS,
        color: th.fg,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 24,
          top: 0,
          height: 46,
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 14,
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: 6, background: th.subtleFg }} />
        <span style={{ fontWeight: 500 }}>General</span>
        <span style={{ fontSize: 11, color: th.subtleFg }}>Opus 5.5</span>
      </div>
      {/* mesajlar */}
      <div
        style={{
          position: "absolute",
          left: 24,
          right: 20,
          top: 54,
          bottom: 122 + (s.tasks > 0 ? 40 + s.tasks * (28 + s.taskRows.length * 50) : 0),
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          maskImage: "linear-gradient(180deg, transparent 0, #000 40px)",
          WebkitMaskImage: "linear-gradient(180deg, transparent 0, #000 40px)",
        }}
      >
        <div
          style={{
            translate: `0 ${-s.scroll}px`,
            display: "flex",
            flexDirection: "column",
            gap: 16,
            flexShrink: 0,
          }}
        >
          {HISTORY.map((h) => (
            <div key={h.q} style={{ fontSize: 14.5, lineHeight: 1.5 }}>
              <div style={{ color: th.mutedFg }}>{h.q}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
                <Check size={15} color={STATUS.done} strokeWidth={2.4} />
                {h.a}
              </div>
            </div>
          ))}
          <div style={{ fontSize: 14.5, lineHeight: 1.6, fontWeight: 500, color: th.fg }}>
            Got it. I&apos;ll keep the tour short and show the team on the first screen.
          </div>
          <div
            style={{
              alignSelf: "flex-end",
              maxWidth: 420,
              background: th.bubble,
              borderRadius: 18,
              padding: "10px 16px",
              fontSize: 15,
              lineHeight: 1.45,
              opacity: s.bubble,
              translate: `0 ${(1 - s.bubble) * 24}px`,
              scale: String(0.96 + s.bubble * 0.04),
              transformOrigin: "right bottom",
            }}
          >
            {s.bubbleText}
          </div>
          {s.reply ? (
            <div style={{ fontSize: 15, lineHeight: 1.6, fontWeight: 500, minHeight: 48 }}>
              {s.reply}
            </div>
          ) : null}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 14,
              color: th.mutedFg,
              opacity: s.teamRow,
              translate: `0 ${(1 - s.teamRow) * 10}px`,
            }}
          >
            Wrote to the team
            <ChevronRight size={15} />
          </div>
        </div>
      </div>
      {/* işler */}
      <div
        style={{
          position: "absolute",
          left: 12,
          right: 10,
          bottom: 110 + 0,
          borderRadius: 12,
          background: th.card,
          border: `1px solid ${th.border}`,
          boxShadow: "0 4px 20px rgba(0,0,0,0.075)",
          overflow: "hidden",
          opacity: s.tasks > 0 ? 1 : 0,
          translate: `0 ${(1 - s.tasks) * 30}px`,
          height: 40 + s.tasks * (28 + s.taskRows.length * 50),
        }}
      >
        <div
          style={{
            height: 38,
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "0 12px",
            fontSize: 13,
          }}
        >
          <span style={{ color: th.fgSoft, fontWeight: 500 }}>Tasks</span>
          <span style={{ color: th.mutedFg }}>
            {running} running · {done} done
          </span>
          <ChevronDown size={15} color={th.mutedFg} style={{ marginLeft: "auto" }} />
        </div>
        <div style={{ borderTop: `1px solid ${th.border}`, padding: "8px 12px 6px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              color: th.mutedFg,
              height: 20,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 6, background: th.accent.purple }} />
            Mensyn
            <span style={{ marginLeft: "auto" }}>{s.taskRows.length} tasks</span>
          </div>
          {s.taskRows.map((r, i) => (
            <div key={r.title} style={{ height: 50, display: "flex", gap: 10, paddingTop: 7 }}>
              <div style={{ paddingTop: 2 }}>
                <TaskIcon state={r.state} spin={frame * 7 + i * 60} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: "flex",
                    fontSize: 13.5,
                    fontWeight: 500,
                    color: r.state === "done" ? th.mutedFg : th.fg,
                  }}
                >
                  <span>{r.title}</span>
                  <span
                    style={{
                      marginLeft: "auto",
                      fontSize: 12,
                      fontWeight: 400,
                      color: th.mutedFg,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    {r.who} · {r.meta}
                    <ChevronRight size={13} />
                  </span>
                </div>
                {r.sub ? (
                  <div
                    style={{
                      fontSize: 12,
                      color: th.mutedFg,
                      marginTop: 3,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {r.sub}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
      {/* yazma kutusu */}
      <div
        style={{
          position: "absolute",
          left: 12,
          right: 10,
          bottom: 50,
          height: 44,
          borderRadius: 12,
          border: `1px solid ${th.borderInput}`,
          background: th.card,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "0 10px 0 14px",
          fontSize: 15,
          boxShadow: "0 4px 20px rgba(0,0,0,0.075)",
        }}
      >
        <Plus size={18} color={th.mutedFg} strokeWidth={1.6} />
        <span
          style={{
            flex: 1,
            color: s.typed ? th.fg : th.mutedFg,
            whiteSpace: "nowrap",
            overflow: "hidden",
          }}
        >
          {s.typed || "Message Coordinator…"}
          {s.caret ? (
            <span
              style={{
                display: "inline-block",
                width: 1.5,
                height: 18,
                background: th.fg,
                marginLeft: 1,
                translate: "0 3px",
              }}
            />
          ) : null}
        </span>
        {s.typed ? (
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: th.brandStrong,
              display: "grid",
              placeItems: "center",
              scale: String(1 - s.press * 0.12),
            }}
          >
            <ArrowUp size={17} color="#fff" strokeWidth={2.2} />
          </span>
        ) : (
          <Mic size={17} color={th.mutedFg} strokeWidth={1.6} />
        )}
      </div>
      <div
        style={{
          position: "absolute",
          left: 24,
          right: 20,
          bottom: 14,
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 13,
          color: th.mutedFg,
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: 6, background: th.subtleFg }} />
        General
        <span
          style={{
            marginLeft: "auto",
            color: th.fgSoft,
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          Opus 5.5 <ChevronDown size={13} />
        </span>
        <span
          style={{
            marginLeft: 22,
            color: th.fgSoft,
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          Auto <ChevronDown size={13} />
        </span>
      </div>
    </div>
  );
};

/** Üst çubuk: oturum kullanımı ve genel düğmeler (ekip ızgarasının üstü). */
export const TopBar: React.FC<{ pending: string }> = ({ pending }) => {
  const th = useTheme();
  const btn: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 13,
    color: th.fgSoft,
    fontWeight: 500,
  };
  return (
    <div
      style={{
        position: "absolute",
        left: CHAT_W,
        right: 0,
        top: 0,
        height: 46,
        display: "flex",
        alignItems: "center",
        gap: 22,
        padding: "0 20px",
        fontFamily: SANS,
      }}
    >
      <span style={{ fontSize: 12, color: th.subtleFg }}>CPU 20% · GPU 26%</span>
      <span style={{ marginLeft: "auto", fontSize: 12.5, color: th.mutedFg }}>
        Session 6% · Week 3%
      </span>
      <span
        style={{ ...btn, border: `1px solid ${th.border}`, borderRadius: 8, padding: "6px 12px" }}
      >
        {pending}
      </span>
      <span style={btn}>
        <RotateCw size={14} /> Refresh all
      </span>
      <span style={btn}>
        <Power size={14} /> Shut down
      </span>
    </div>
  );
};

export type CardSlot = AgentCardProps & { slotStyle?: React.CSSProperties };

/** Kart ızgarası konumları (2 sütun × 3 satır), uygulama koordinatında. */
export const cardPos = (i: number) => ({
  x: GRID_X + (i % 2) * 364,
  y: 48 + Math.floor(i / 2) * 284,
});

export const ChatPage: React.FC<{
  s: ChatState;
  cards: CardSlot[];
  frame: number;
  pending: string;
  chrome?: number;
}> = ({ s, cards, frame, pending, chrome = 1 }) => (
  <div style={{ position: "absolute", inset: 0, width: APP_W - SIDEBAR_W }}>
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: chrome,
        translate: `${(1 - chrome) * -60}px 0`,
      }}
    >
      <ChatColumn s={s} frame={frame} />
    </div>
    <div style={{ opacity: chrome }}>
      <TopBar pending={pending} />
    </div>
    {cards.map(({ slotStyle, ...c }, i) => {
      const p = cardPos(i);
      return (
        <div
          key={c.name}
          style={{ position: "absolute", left: p.x - SIDEBAR_W, top: p.y, ...slotStyle }}
        >
          <AgentCard {...c} />
        </div>
      );
    })}
  </div>
);
