// Sahne 1–2 (vuruş 0–20): kanca (tek komut → altı ajan) → koordinatör işi böler → kartlar canlanır.
// Kart ve sohbet zaman çizelgeleri eski vuruşlarla yazıldı: yeni vuruş v ≥ HOOK için eski = v + SHIFT.
import type React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Backdrop, Camera, Caption, camAt, pick, UiLayer, useLayout, type Cam } from "../film/kit";
import { MONO, SANS } from "../fonts";
import { BRAND } from "../logo/Logo";
import { DARK, ThemeCtx } from "../theme";
import { b, BEAT, EASE_OUT, kf, prog } from "../timing";
import type { AgentCardProps, AgentState } from "../ui/AgentCard";
import { ChatPage, type ChatState, type CardSlot, type TaskRow } from "../ui/Chat";
import { APP_H, APP_W, SIDEBAR_W, Sidebar } from "../ui/Shell";

export const TASK = "Ship the new onboarding flow by Friday.";
const REPLY = "On it. I split this into four tasks and handed them to the team.";

type Step = { at: number; state: AgentState; activity: string; project?: string; title?: string };
type Agent = { name: string; model?: string; steps: Step[]; tok0: number; tok1: number };

/** Ajanların zaman çizelgesi (vuruş cinsinden). */
export const AGENTS: Agent[] = [
  {
    name: "Pixel",
    tok0: 8,
    tok1: 64,
    steps: [
      {
        at: -99,
        state: "idle",
        activity: "Last task: Dark mode screenshots",
        title: "docs · 2h idle",
      },
      {
        at: 20,
        state: "thinking",
        project: "mensyn",
        title: "Onboarding screens",
        activity: "Sketching a three-step layout…",
      },
      {
        at: 23,
        state: "writing",
        project: "mensyn",
        title: "Onboarding screens",
        activity: "Write · onboarding/steps.tsx",
      },
      {
        at: 26,
        state: "writing",
        project: "mensyn",
        title: "Onboarding screens",
        activity: "Edit · onboarding/welcome.tsx",
      },
    ],
  },
  {
    name: "Byte",
    tok0: 21,
    tok1: 88,
    steps: [
      {
        at: -99,
        state: "idle",
        activity: "Last task: Sign-in API, merged",
        title: "mensyn · 40m idle",
      },
      {
        at: 21,
        state: "writing",
        project: "mensyn",
        title: "Sign-in session",
        activity: "Edit · auth/session.ts",
      },
      {
        at: 24,
        state: "command",
        project: "mensyn",
        title: "Sign-in session",
        activity: "Bash · npm test -- auth",
      },
      {
        at: 27,
        state: "writing",
        project: "mensyn",
        title: "Sign-in session",
        activity: "Edit · auth/session.test.ts",
      },
    ],
  },
  {
    name: "Nova",
    tok0: 5,
    tok1: 71,
    steps: [
      {
        at: -99,
        state: "idle",
        activity: "Last task: Push notification fix",
        title: "mobile-app · 1h idle",
      },
      {
        at: 22,
        state: "thinking",
        project: "mensyn",
        title: "End-to-end tests",
        activity: "Planning test cases…",
      },
      { at: 24, state: "tests", project: "mensyn", title: "End-to-end tests", activity: "TESTS" },
    ],
  },
  {
    name: "Luna",
    tok0: 14,
    tok1: 52,
    steps: [
      {
        at: -99,
        state: "idle",
        activity: "Last task: Changelog for v0.9",
        title: "docs · 3h idle",
      },
      {
        at: 23,
        state: "command",
        project: "mensyn",
        title: "Docs and changelog",
        activity: "Bash · npm run docs",
      },
      {
        at: 26.5,
        state: "writing",
        project: "mensyn",
        title: "Docs and changelog",
        activity: "Write · docs/onboarding.md",
      },
    ],
  },
  {
    name: "Bolt",
    tok0: 106,
    tok1: 106,
    steps: [
      {
        at: -99,
        state: "review",
        project: "website",
        title: "Theme contrast fixes",
        activity: "Awaiting review",
      },
    ],
  },
  {
    name: "Mochi",
    model: "Fable 5.2",
    tok0: 104,
    tok1: 104,
    steps: [
      {
        at: -99,
        state: "idle",
        activity: "Last task: Vector database report",
        title: "research · 26m idle",
      },
    ],
  },
];

const fmtTime = (sec: number) =>
  `${Math.floor(sec / 60)}m ${String(Math.floor(sec % 60)).padStart(2, "0")}s`;

/** Vuruş anına göre kart içeriği. */
export const cardAt = (a: Agent, beat: number, frame: number): AgentCardProps => {
  const step = [...a.steps].reverse().find((s) => beat >= s.at) ?? a.steps[0];
  const startBeat = a.steps[1]?.at ?? 999;
  const live = beat >= startBeat;
  const t = live ? Math.min(1, (beat - startBeat) / 10) : 0;
  const tok = Math.round(a.tok0 + (a.tok1 - a.tok0) * t);
  const pulse = Math.max(0, ...a.steps.slice(1).map((s) => 1 - Math.abs(beat - s.at - 0.15) * 2.2));
  let activity = step.activity;
  if (activity === "TESTS") {
    const n = Math.min(48, Math.round(((beat - step.at) / 5) * 48));
    activity = `Running e2e · ${n} passed · 0 failed`;
  }
  return {
    name: a.name,
    model: a.model,
    state: step.state,
    project: step.project,
    title: step.title,
    activity,
    tokens: `${tok}K`,
    elapsed: live
      ? fmtTime((((beat - startBeat) * 60) / 127) * 9 + 4)
      : a.name === "Mochi"
        ? "26m idle"
        : "9h 24m",
    ring: live ? 0.15 + t * 0.5 : 0.62,
    sweep: ((frame / 70 + a.name.length * 0.13) % 1.4) / 1.4,
    pulse,
  };
};

export const chatAt = (beat: number, frame: number): ChatState => {
  const typeP = kf(beat, [10.5, 15], [0, 1], (x) => x);
  const sent = beat >= 16;
  const taskRows: TaskRow[] = [
    {
      title: "Onboarding screens",
      who: "Pixel",
      meta: "1/5 · 1m",
      sub: "Three steps: welcome, connect Claude, pick a project.",
      state: "run",
    },
    {
      title: "Sign-in session",
      who: "Byte",
      meta: "2/6 · 1m",
      sub: "Keep the session across restarts; add tests.",
      state: "run",
    },
    {
      title: "End-to-end tests",
      who: "Nova",
      meta: "1/4 · 1m",
      sub: "Cover the full first-run path on desktop and phone.",
      state: "run",
    },
    {
      title: "Docs and changelog",
      who: "Luna",
      meta: "0/3 · 1m",
      sub: "Update the getting-started guide.",
      state: "run",
    },
  ];
  return {
    typed: sent ? "" : TASK.slice(0, Math.round(typeP * TASK.length)),
    caret: !sent && beat >= 10 && (typeP < 1 ? true : Math.floor(frame / 16) % 2 === 0),
    press: kf(beat, [15.55, 15.9, 16.1], [0, 1, 0]),
    bubble: kf(beat, [16, 16.7], [0, 1], EASE_OUT),
    bubbleText: TASK,
    reply: REPLY.slice(0, Math.round(kf(beat, [16.8, 19.4], [0, 1], (x) => x) * REPLY.length)),
    teamRow: kf(beat, [19.5, 20], [0, 1], EASE_OUT),
    tasks: kf(beat, [19.9, 20.9], [0, 1], EASE_OUT),
    taskRows,
    scroll: 0,
  };
};

/** Kanca süresi (vuruş) ve eski zaman çizelgesine kayma. */
export const HOOK = 4;
const SHIFT = 12;
/** Gönder tuşuna basış ve patlama anı (vuruş). */
export const PRESS = 1.75;
export const BURST = 2;

const GRID = { fx: 1228, fy: 468 };
const NOVA = { fx: 1046, fy: 468 };
const cardCenter = (i: number) => ({ x: 1046 + (i % 2) * 364, y: 184 + Math.floor(i / 2) * 284 });

export const TeamScene: React.FC = () => {
  const frame = useCurrentFrame();
  const L = useLayout();
  const P = L.portrait;
  const beat = frame / BEAT;
  const ob = beat < HOOK ? 16 : beat + SHIFT;

  // patlama: kartlar komut çubuğunun olduğu merkezden ızgaradaki yerlerine fırlar
  const cards: CardSlot[] = AGENTS.map((a, i) => {
    const c = cardCenter(i);
    const st = b(BURST) + [0, 1, 2, 3, 4, 5][i] * 1.5;
    const p = kf(frame, [st, st + 22], [0, 1], EASE_OUT);
    const flash = kf(frame, [st + 6, st + 12, st + 46], [0, 1, 0]);
    const rot = (i % 2 === 0 ? -1 : 1) * (8 - i) * (1 - p);
    return {
      ...cardAt(a, ob, frame),
      slotStyle: {
        borderRadius: 14,
        boxShadow: `0 0 0 1.5px rgba(217,119,87,${0.9 * flash}), 0 0 60px -6px rgba(217,119,87,${0.55 * flash})`,
        opacity: Math.min(1, p * 2.5),
        translate: `${(GRID.fx - c.x) * (1 - p)}px ${(GRID.fy - c.y) * (1 - p)}px`,
        scale: String(0.2 + p * 0.8),
        rotate: `${rot}deg`,
      },
    };
  });

  // pencere (kenar çubuğu + sohbet) kancadan sonra açılır
  const chrome = kf(frame, [b(HOOK - 0.4), b(HOOK + 0.5)], [0, 1], EASE_OUT);
  const keys: { f: number; c: Cam }[] = P
    ? [
        { f: 0, c: { ...GRID, s: 1.22, tx: 540, ty: 960 } },
        { f: b(BURST + 0.2), c: { ...GRID, s: 1.22, tx: 540, ty: 960 } },
        { f: b(3.2), c: { ...GRID, s: 1.18, tx: 540, ty: 1190 } },
        { f: b(4.6), c: { fx: 585, fy: 430, s: 1.62, tx: 540, ty: 1160 } },
        { f: b(8.2), c: { fx: 585, fy: 560, s: 1.62, tx: 540, ty: 1160 } },
        { f: b(9.4), c: { ...GRID, s: 1.24, tx: 540, ty: 1200 } },
        { f: b(15.5), c: { ...GRID, s: 1.3, tx: 540, ty: 1200 } },
        { f: b(17.5), c: { ...NOVA, s: 2.3, tx: 540, ty: 1150 } },
        { f: b(20), c: { ...NOVA, s: 2.5, tx: 540, ty: 1150 } },
      ]
    : [
        { f: 0, c: { ...GRID, s: 1.22, tx: 960, ty: 560 } },
        { f: b(BURST + 0.2), c: { ...GRID, s: 1.22, tx: 960, ty: 560 } },
        { f: b(3.2), c: { ...GRID, s: 1.18, tx: 1320, ty: 545 } },
        { f: b(4.6), c: { fx: 600, fy: 450, s: 1.42, tx: 1260, ty: 520 } },
        { f: b(8.2), c: { fx: 620, fy: 520, s: 1.42, tx: 1260, ty: 500 } },
        { f: b(9.4), c: { ...GRID, s: 1.34, tx: 1320, ty: 535 } },
        { f: b(15.5), c: { ...GRID, s: 1.4, tx: 1320, ty: 535 } },
        { f: b(17.5), c: { ...NOVA, s: 2.15, tx: 1290, ty: 500 } },
        { f: b(20), c: { ...NOVA, s: 2.35, tx: 1290, ty: 500 } },
      ];
  const cam = camAt(frame, keys);
  const mask = kf(frame, [b(2.6), b(3.2), b(18.9), b(19.5)], [0, 1, 1, 0]);
  // çıkış: savurma (sonraki sahne aynı yönde girer)
  const whipOut = kf(frame, [b(20) - 10, b(20)], [0, 1], (x) => x * x);
  return (
    <ThemeCtx.Provider value={DARK}>
      <AbsoluteFill>
        <Backdrop />
        <UiLayer
          m={mask}
          style={{
            translate: `${-whipOut * 420}px 0`,
            filter: whipOut > 0.02 ? `blur(${whipOut * 14}px)` : undefined,
          }}
        >
          <Camera cam={cam} w={APP_W} h={APP_H}>
            <div
              style={{
                position: "absolute",
                inset: 0,
                borderRadius: 14,
                background: DARK.bg,
                opacity: chrome,
                boxShadow: "0 0 0 1px rgba(255,255,255,0.08), 0 40px 120px -30px rgba(0,0,0,0.8)",
              }}
            />
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                height: APP_H,
                opacity: chrome,
                translate: `${(1 - chrome) * -80}px 0`,
                borderRadius: "14px 0 0 14px",
                overflow: "hidden",
              }}
            >
              <Sidebar active="chat" />
            </div>
            <div style={{ position: "absolute", left: SIDEBAR_W, top: 0, right: 0, bottom: 0 }}>
              <ChatPage
                s={chatAt(ob, frame)}
                cards={cards}
                frame={frame}
                pending={ob > 20 ? "4 running" : "Nothing pending"}
                chrome={chrome}
              />
            </div>
          </Camera>
        </UiLayer>
        <PromptHook frame={frame} />
        <Caption
          label="Mensyn"
          lines={pick(P, ["One prompt.", "*Six agents.*"], ["One prompt.", "*Six agents.*"])}
          start={b(2.5)}
          end={b(4.2)}
          size={P ? 104 : 96}
          place="left"
        />
        <Caption
          label="01 · Hand off"
          lines={pick(P, ["Hand it off once."], ["Hand it", "off once."])}
          start={b(4.7)}
          end={b(10.6)}
          place="left"
        />
        <Caption
          label="02 · The team"
          lines={pick(P, ["The team works", "in *parallel.*"], ["The team", "works in", "*parallel.*"])}
          start={b(11.4)}
          end={b(18.8)}
          place="left"
        />
      </AbsoluteFill>
    </ThemeCtx.Provider>
  );
};

/**
 * Kanca: ekranın ortasında büyük bir komut çubuğu. Görev hızla yazılır, gönder tuşuna basılır ve
 * çubuk patlayıp altı ajan kartına dönüşür.
 */
const PromptHook: React.FC<{ frame: number }> = ({ frame }) => {
  const L = useLayout();
  const P = L.portrait;
  const typeP = kf(frame, [3, b(PRESS) - 6], [0, 1], (x) => x);
  const press = kf(frame, [b(PRESS) - 2, b(PRESS) + 3, b(PRESS) + 9], [0, 1, 0]);
  const go = kf(frame, [b(BURST) - 3, b(BURST) + 9], [0, 1], (x) => x * x);
  if (go >= 1) return null;
  const typed = TASK.slice(0, Math.round(typeP * TASK.length));
  const caret = typeP < 1 || Math.floor(frame / 14) % 2 === 0;
  const W = P ? 960 : 1360;
  const H = P ? 132 : 150;
  const fs = P ? 42 : 56;
  // yazarken hafif yaklaşma
  const push = 1 + kf(frame, [0, b(BURST)], [0, 0.07], (x) => x);
  const ring = kf(frame, [b(BURST) - 4, b(BURST) + 2, b(BURST) + 14], [0, 1, 0]);
  return (
    <AbsoluteFill style={{ pointerEvents: "none", scale: String(push) }}>
      <div
        style={{
          position: "absolute",
          left: (L.W - W) / 2,
          top: L.H / 2 - H / 2 - (P ? 0 : 10),
          width: W,
          height: H,
          borderRadius: 30,
          background: "#1b1b1a",
          boxShadow: `0 0 0 1.5px rgba(255,255,255,0.13), 0 30px 90px -20px rgba(0,0,0,0.9), 0 0 ${80 + ring * 120}px ${-10 + ring * 30}px rgba(217,119,87,${0.18 + ring * 0.5})`,
          display: "flex",
          alignItems: "center",
          gap: 22,
          padding: "0 22px 0 34px",
          fontFamily: SANS,
          color: "#f4f3ef",
          opacity: 1 - go,
          scale: `${1 + go * 0.18} ${1 - go * 0.85}`,
          filter: go > 0.02 ? `brightness(${1 + go * 1.5})` : undefined,
        }}
      >
        <span style={{ fontSize: fs * 0.95, color: "rgba(244,243,239,0.45)", fontWeight: 300 }}>+</span>
        <span
          style={{
            flex: 1,
            fontSize: fs,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            whiteSpace: "nowrap",
            overflow: "hidden",
            color: typed ? "#f4f3ef" : "rgba(244,243,239,0.4)",
          }}
        >
          {typed || "Message Coordinator…"}
          <span
            style={{
              display: "inline-block",
              width: 3,
              height: fs * 1.05,
              marginLeft: 3,
              verticalAlign: "-0.18em",
              background: BRAND,
              opacity: caret ? 1 : 0,
            }}
          />
        </span>
        <span
          style={{
            width: H - 40,
            height: H - 40,
            borderRadius: 999,
            background: BRAND,
            display: "grid",
            placeItems: "center",
            scale: String(1 - press * 0.12),
            boxShadow: `0 0 ${press * 40}px rgba(217,119,87,${press * 0.8})`,
          }}
        >
          <svg width={fs * 0.8} height={fs * 0.8} viewBox="0 0 24 24" fill="none" stroke="#1b1b1a" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </span>
      </div>
      <div
        style={{
          position: "absolute",
          left: (L.W - W) / 2 + 8,
          top: L.H / 2 - H / 2 - (P ? 0 : 10) - 62,
          fontFamily: MONO,
          fontSize: P ? 26 : 26,
          letterSpacing: "0.16em",
          textTransform: "uppercase",
          color: "rgba(244,243,239,0.55)",
          opacity: 1 - go,
        }}
      >
        Mensyn · Coordinator
      </div>
    </AbsoluteFill>
  );
};
