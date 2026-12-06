// Home (Gündem) sayfası: components/command-center (gelen kutusu, projeler grafiği, proje tablosu).
import type React from "react";
import { AlertCircle, Check, ChevronDown, CircleDashed, Diamond, FileText } from "lucide-react";
import { SANS } from "../fonts";
import { STATUS, useTheme } from "../theme";
import { Face } from "./AgentCard";
import { PageTitle, SIDEBAR_W, APP_W } from "./Shell";

type Inbox = {
  title: string;
  meta: string;
  age: string;
  letter: string;
  key: "purple" | "blue" | "teal" | "green" | "pink" | "amber";
  kind: "decision" | "info" | "blocked";
};

const INBOX: Inbox[] = [
  {
    title: "Sign-in API is merged into main",
    meta: "Mensyn · Byte · task #208",
    age: "2h",
    letter: "M",
    key: "purple",
    kind: "info",
  },
  {
    title: "Pick a hero image for the landing page",
    meta: "Website · decision needed · 3 options",
    age: "5h",
    letter: "W",
    key: "blue",
    kind: "decision",
  },
  {
    title: "Push notifications: Android icon is blurry",
    meta: "Mobile app · Bolt · blocked",
    age: "1d",
    letter: "M",
    key: "teal",
    kind: "blocked",
  },
  {
    title: "Changelog for v0.9 is ready",
    meta: "Docs · Luna · task #201",
    age: "1d",
    letter: "D",
    key: "green",
    kind: "info",
  },
  {
    title: "Spacing scale: 4 px or 8 px base?",
    meta: "Design system · decision needed",
    age: "2d",
    letter: "D",
    key: "pink",
    kind: "decision",
  },
  {
    title: "Compare three local vector databases",
    meta: "Research · Mochi · report ready",
    age: "3d",
    letter: "R",
    key: "amber",
    kind: "info",
  },
  {
    title: "Dark mode screenshots for the docs",
    meta: "Docs · Pixel · task #196",
    age: "3d",
    letter: "D",
    key: "green",
    kind: "info",
  },
  {
    title: "Rename the settings sections",
    meta: "Mensyn · decision needed",
    age: "4d",
    letter: "M",
    key: "purple",
    kind: "decision",
  },
];

const PROJECT_ROWS = [
  {
    name: "Mensyn",
    phase: "Onboarding and first run",
    step: "4 / 6",
    key: "purple" as const,
    status: "On track",
    pct: 59,
  },
  {
    name: "Website",
    phase: "Landing page",
    step: "2 / 4",
    key: "blue" as const,
    status: "Needs decision",
    pct: 41,
  },
  {
    name: "Mobile app",
    phase: "Push notifications",
    step: "3 / 5",
    key: "teal" as const,
    status: "Blocked",
    pct: 52,
  },
  {
    name: "Docs",
    phase: "v0.9 release notes",
    step: "3 / 3",
    key: "green" as const,
    status: "On track",
    pct: 88,
  },
  {
    name: "Design system",
    phase: "Tokens and spacing",
    step: "1 / 4",
    key: "pink" as const,
    status: "Needs decision",
    pct: 18,
  },
  {
    name: "Research",
    phase: "Vector databases",
    step: "2 / 2",
    key: "amber" as const,
    status: "On track",
    pct: 95,
  },
];

export type HomeState = {
  /** Yeni sonuç kartının düşüşü (0–1). */
  drop: number;
  /** Seçili satırın vurgusu (0–1). */
  select: number;
  /** Grafikteki Mensyn çizgisinin yükselişi (0–1). */
  rise: number;
  /** Onay düğmesine basış (0–1). */
  approve: number;
};

const KindIcon: React.FC<{ kind: Inbox["kind"] }> = ({ kind }) => {
  const th = useTheme();
  const st = {
    position: "absolute" as const,
    right: -4,
    bottom: -4,
    background: th.card,
    borderRadius: 10,
    padding: 1,
  };
  if (kind === "decision") return <Diamond size={12} color={th.mutedFg} style={st} />;
  if (kind === "blocked") return <AlertCircle size={12} color={STATUS.error} style={st} />;
  return <FileText size={12} color={STATUS.done} style={st} />;
};

const InboxRow: React.FC<{ r: Inbox; style?: React.CSSProperties; selected?: number }> = ({
  r,
  style,
  selected = 0,
}) => {
  const th = useTheme();
  return (
    <div
      style={{
        height: 56,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "0 14px",
        borderRadius: 10,
        background: selected
          ? `rgba(${th.dark ? "255,255,255" : "0,0,0"},${0.05 * selected})`
          : "transparent",
        ...style,
      }}
    >
      <span
        style={{
          position: "relative",
          width: 32,
          height: 32,
          borderRadius: 9,
          background: th.accent[r.key],
          color: th.dark ? "#111" : "#fff",
          display: "grid",
          placeItems: "center",
          fontSize: 14,
          fontWeight: 600,
          flexShrink: 0,
        }}
      >
        {r.letter}
        <KindIcon kind={r.kind} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600 }}
        >
          <span
            style={{
              width: 5,
              height: 5,
              borderRadius: 5,
              background: th.accent.blue,
              flexShrink: 0,
            }}
          />
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {r.title}
          </span>
        </div>
        <div style={{ fontSize: 12, color: th.mutedFg, marginTop: 3 }}>{r.meta}</div>
      </div>
      <span style={{ fontSize: 12, color: th.subtleFg }}>{r.age}</span>
    </div>
  );
};

/** Gelen kutusuna düşen sonuç kartı. */
export const ResultCard: React.FC<{
  approve: number;
  style?: React.CSSProperties;
  wide?: boolean;
}> = ({ approve, style, wide }) => {
  const th = useTheme();
  return (
    <div
      style={{
        borderRadius: 12,
        background: th.card,
        border: `1px solid ${th.border}`,
        boxShadow: th.dark
          ? "0 18px 40px -18px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.03)"
          : "0 18px 40px -18px rgba(0,0,0,0.25)",
        padding: 14,
        fontFamily: SANS,
        color: th.fg,
        ...style,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Face state="review" size={44} style={{ margin: "-6px -4px -6px -6px" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 600 }}>Onboarding flow is ready</div>
          <div style={{ fontSize: 12, color: th.mutedFg, marginTop: 3 }}>
            Mensyn · Nova · task #212 · just now
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        {["Welcome", "Connect Claude", "Pick a project"].map((s, i) => (
          <div
            key={s}
            style={{
              flex: 1,
              height: wide ? 84 : 70,
              borderRadius: 8,
              background: th.muted,
              border: `1px solid ${th.borderSoft}`,
              padding: 8,
              display: "flex",
              flexDirection: "column",
              gap: 5,
            }}
          >
            <div style={{ fontSize: 9.5, color: th.mutedFg }}>{`${i + 1} · ${s}`}</div>
            <div style={{ height: 6, width: "70%", borderRadius: 3, background: th.border }} />
            <div style={{ height: 6, width: "50%", borderRadius: 3, background: th.border }} />
            <div
              style={{
                marginTop: "auto",
                height: 12,
                width: 38,
                borderRadius: 4,
                background: i === 1 ? th.brand : th.borderInput,
              }}
            />
          </div>
        ))}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          marginTop: 12,
          fontSize: 12,
          color: th.mutedFg,
        }}
      >
        <Check size={14} color={STATUS.done} strokeWidth={2.4} />
        48 tests passed · 3 screens · reviewed by Byte
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <div
          style={{
            height: 32,
            padding: "0 14px",
            borderRadius: 8,
            background: th.fg,
            color: th.bg,
            fontSize: 13,
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: 6,
            scale: String(1 - approve * 0.06),
            boxShadow: approve > 0 ? `0 0 0 ${approve * 4}px ${th.fg}22` : undefined,
          }}
        >
          Approve
        </div>
        <div
          style={{
            height: 32,
            padding: "0 14px",
            borderRadius: 8,
            border: `1px solid ${th.border}`,
            fontSize: 13,
            fontWeight: 500,
            display: "flex",
            alignItems: "center",
            color: th.fgSoft,
          }}
        >
          Request changes
        </div>
        <span
          style={{ marginLeft: "auto", fontSize: 11.5, color: th.subtleFg, alignSelf: "center" }}
        >
          A approve · E snooze
        </span>
      </div>
    </div>
  );
};

const Chart: React.FC<{ rise: number }> = ({ rise }) => {
  const th = useTheme();
  const W = 760;
  const H = 170;
  // basamaklı yol haritası çizgileri (8 hafta)
  const lines: { key: keyof typeof th.accent; pts: number[] }[] = [
    { key: "green", pts: [0.2, 0.2, 0.35, 0.35, 0.6, 0.72, 0.88, 0.88] },
    { key: "amber", pts: [0.1, 0.3, 0.45, 0.6, 0.6, 0.8, 0.95, 0.95] },
    { key: "teal", pts: [0.05, 0.1, 0.1, 0.3, 0.42, 0.42, 0.52, 0.52] },
    { key: "blue", pts: [0, 0.05, 0.12, 0.2, 0.2, 0.33, 0.41, 0.41] },
    { key: "purple", pts: [0.08, 0.08, 0.2, 0.3, 0.42, 0.5, 0.59, 0.59 + rise * 0.12] },
  ];
  const x = (i: number) => (i / 7) * W;
  const y = (v: number) => H - v * H;
  const path = (pts: number[]) =>
    pts
      .map((v, i) =>
        i === 0 ? `M ${x(i)} ${y(v)}` : `L ${x(i) - 26} ${y(pts[i - 1])} L ${x(i)} ${y(v)}`,
      )
      .join(" ");
  return (
    <svg width={W + 50} height={H + 30} style={{ overflow: "visible" }}>
      {[0.25, 0.5, 0.75].map((g) => (
        <g key={g}>
          <line x1={0} x2={W} y1={y(g)} y2={y(g)} stroke={th.border} strokeDasharray="2 5" />
          <text x={W + 12} y={y(g) + 4} fontSize={11} fill={th.subtleFg} fontFamily={SANS}>
            {g * 100}%
          </text>
        </g>
      ))}
      <defs>
        <linearGradient id="mz" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={th.accent.purple} stopOpacity={0.28} />
          <stop offset="1" stopColor={th.accent.purple} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${path(lines[4].pts)} L ${W} ${H} L 0 ${H} Z`} fill="url(#mz)" />
      {lines.map((l) => (
        <path
          key={l.key}
          d={path(l.pts)}
          fill="none"
          stroke={th.accent[l.key]}
          strokeWidth={l.key === "purple" ? 2.2 : 1.3}
          opacity={l.key === "purple" ? 1 : 0.55}
        />
      ))}
      <circle
        cx={W}
        cy={y(lines[4].pts[7])}
        r={4.5}
        fill={th.accent.purple}
        stroke={th.card}
        strokeWidth={2}
      />
      <line x1={W} x2={W} y1={0} y2={H} stroke={th.accent.blue} strokeOpacity={0.5} />
      {["Oct 11", "Oct 25", "Nov 8", "Nov 22", "Today"].map((d, i) => (
        <text
          key={d}
          x={(i / 4) * W}
          y={H + 22}
          fontSize={11.5}
          fill={i === 4 ? th.fg : th.subtleFg}
          fontWeight={i === 4 ? 600 : 400}
          textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
          fontFamily={SANS}
        >
          {d}
        </text>
      ))}
    </svg>
  );
};

export const HomePage: React.FC<{ s: HomeState }> = ({ s }) => {
  const th = useTheme();
  const shift = s.drop * 236;
  const statusIcon = (st: string) =>
    st === "Blocked" ? (
      <AlertCircle size={14} color={STATUS.error} />
    ) : st === "Needs decision" ? (
      <Diamond size={13} color={th.mutedFg} />
    ) : (
      <CircleDashed size={14} color={STATUS.done} />
    );
  const pct = (r: (typeof PROJECT_ROWS)[number]) =>
    r.name === "Mensyn" ? Math.round(59 + s.rise * 12) : r.pct;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        width: APP_W - SIDEBAR_W,
        fontFamily: SANS,
        color: th.fg,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 32,
          top: 24,
          display: "flex",
          alignItems: "baseline",
          gap: 16,
        }}
      >
        <PageTitle>Home</PageTitle>
        <span style={{ fontSize: 13, color: th.mutedFg }}>History</span>
      </div>
      <div
        style={{
          position: "absolute",
          right: 32,
          top: 30,
          display: "flex",
          alignItems: "center",
          gap: 14,
          fontSize: 12.5,
          color: th.mutedFg,
        }}
      >
        <div style={{ display: "flex" }}>
          {(["thinking", "running", "review", "running", "review", "idle"] as const).map(
            (st, i) => (
              <span
                key={i}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 8,
                  background: th.muted,
                  border: `1px solid ${th.border}`,
                  marginLeft: i ? -6 : 0,
                  display: "grid",
                  placeItems: "center",
                  overflow: "hidden",
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 6,
                    background: STATUS[st === "review" ? "waiting" : st],
                  }}
                />
              </span>
            ),
          )}
        </div>
        <span>
          <b style={{ color: th.fg, fontWeight: 600 }}>4</b> running ·{" "}
          <b style={{ color: th.fg, fontWeight: 600 }}>1</b> waiting
        </span>
        <span style={{ width: 1, height: 16, background: th.border }} />
        <span>5-hour</span>
        <span
          style={{
            width: 70,
            height: 3,
            borderRadius: 3,
            background: th.border,
            position: "relative",
          }}
        >
          <span
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: "9%",
              background: th.fg,
              borderRadius: 3,
            }}
          />
        </span>
        <span style={{ color: th.fg }}>9%</span>
      </div>
      {/* gelen kutusu */}
      <div
        style={{
          position: "absolute",
          left: 32,
          top: 84,
          width: 440,
          bottom: 24,
          borderRadius: 12,
          background: th.card,
          border: `1px solid ${th.border}`,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: 50,
            display: "flex",
            alignItems: "center",
            padding: "0 16px",
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          Inbox
          <span
            style={{
              marginLeft: "auto",
              display: "flex",
              gap: 4,
              fontSize: 12,
              fontWeight: 500,
              color: th.mutedFg,
            }}
          >
            <span
              style={{ background: th.muted, color: th.fg, borderRadius: 7, padding: "4px 9px" }}
            >
              All {16}
            </span>
            <span style={{ padding: "4px 9px" }}>Decisions 10</span>
            <span style={{ padding: "4px 9px" }}>FYI 6</span>
          </span>
        </div>
        <div style={{ position: "relative", padding: "4px 6px" }}>
          <div
            style={{
              position: "absolute",
              left: 8,
              right: 8,
              top: 6,
              opacity: Math.min(1, s.drop * 2),
              translate: `0 ${(1 - s.drop) * -120}px`,
              scale: String(0.92 + s.drop * 0.08),
              zIndex: 2,
            }}
          >
            <ResultCard
              approve={s.approve}
              style={{
                boxShadow: `0 0 0 ${2 * s.select}px ${STATUS.waiting}66, 0 24px 50px -20px rgba(0,0,0,0.6)`,
              }}
            />
          </div>
          <div style={{ translate: `0 ${shift}px` }}>
            {INBOX.map((r) => (
              <InboxRow key={r.title} r={r} />
            ))}
          </div>
        </div>
      </div>
      {/* projeler */}
      <div
        style={{
          position: "absolute",
          left: 488,
          right: 32,
          top: 84,
          bottom: 24,
          borderRadius: 12,
          background: th.card,
          border: `1px solid ${th.border}`,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: 50,
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "0 16px",
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          Projects{" "}
          <span style={{ fontSize: 12.5, fontWeight: 400, color: th.mutedFg }}>
            Roadmap progress
          </span>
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
            Last 8 weeks <ChevronDown size={13} />
          </span>
        </div>
        <div style={{ padding: "14px 16px 0" }}>
          <Chart rise={s.rise} />
        </div>
        <div
          style={{
            margin: "18px 16px 0",
            display: "grid",
            gridTemplateColumns: "180px 1fr 140px 70px 60px",
            fontSize: 12,
            color: th.subtleFg,
            paddingBottom: 8,
            borderBottom: `1px solid ${th.border}`,
          }}
        >
          <span style={{ paddingLeft: 26 }}>Project</span>
          <span>Current phase</span>
          <span>Status</span>
          <span>Progress</span>
          <span>Team</span>
        </div>
        {PROJECT_ROWS.map((r) => (
          <div
            key={r.name}
            style={{
              margin: "0 8px",
              padding: "0 8px",
              height: 40,
              display: "grid",
              alignItems: "center",
              gridTemplateColumns: "180px 1fr 140px 70px 60px",
              fontSize: 13.5,
              borderRadius: 8,
              background:
                r.name === "Mensyn"
                  ? `rgba(${th.dark ? "255,255,255" : "0,0,0"},${0.03 + s.rise * 0.03})`
                  : "transparent",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600 }}>
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 14,
                  border: `1.6px solid ${th.accent[r.key]}`,
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <span
                  style={{ width: 6, height: 6, borderRadius: 6, background: th.accent[r.key] }}
                />
              </span>
              {r.name}
            </span>
            <span>
              {r.phase} <span style={{ color: th.subtleFg, fontSize: 12 }}>{r.step}</span>
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 7, color: th.fgSoft }}>
              {statusIcon(r.status)} {r.status}
            </span>
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{pct(r)}%</span>
            <span style={{ display: "flex", gap: 3 }}>
              {r.name === "Mensyn" ? (
                <>
                  <span
                    style={{ width: 8, height: 8, borderRadius: 8, background: STATUS.running }}
                  />
                  <span
                    style={{ width: 8, height: 8, borderRadius: 8, background: STATUS.thinking }}
                  />
                  <span
                    style={{ width: 8, height: 8, borderRadius: 8, background: STATUS.waiting }}
                  />
                </>
              ) : (
                <span style={{ width: 14, height: 1, background: th.border, marginTop: 4 }} />
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
