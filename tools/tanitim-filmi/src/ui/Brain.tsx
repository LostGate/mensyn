// Brain sayfası: components/brain (kategori ağacı, arama, son değişenler).
import type React from "react";
import { ChevronDown, ChevronRight, FileText, Search } from "lucide-react";
import { SANS } from "../fonts";
import { useTheme } from "../theme";
import { PageTitle, SIDEBAR_W, APP_W } from "./Shell";

const CATS = [
  {
    name: "Identity and profile",
    n: 3,
    open: true,
    files: ["Design checklist", "Owner profile", "Profile history"],
  },
  { name: "Rules", n: 4 },
  { name: "Playbooks", n: 10 },
  { name: "Lessons", n: 60 },
  { name: "Projects", n: 45 },
  { name: "References", n: 51 },
  { name: "Sources", n: 88 },
  { name: "General", n: 3 },
];

const RECENT = [
  { t: "Onboarding decisions", p: "Projects / mensyn", a: "just now" },
  { t: "Release playbook", p: "Playbooks", a: "12 minutes ago" },
  { t: "Technical notes", p: "Projects / mensyn", a: "28 minutes ago" },
  { t: "Lesson: flaky end-to-end tests", p: "Lessons", a: "1 hour ago" },
  { t: "Design checklist", p: "Identity and profile", a: "3 hours ago" },
  { t: "Landing page references", p: "References", a: "5 hours ago" },
  { t: "Status", p: "Projects / mobile-app", a: "6 hours ago" },
  { t: "Vector database comparison", p: "Sources / research", a: "1 day ago" },
  { t: "Code review rules", p: "Rules", a: "2 days ago" },
];

export type BrainState = { query: string; rows: number; caret: boolean; highlight: number };

export const BrainPage: React.FC<{ s: BrainState }> = ({ s }) => {
  const th = useTheme();
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        width: APP_W - SIDEBAR_W,
        fontFamily: SANS,
        color: th.fg,
        display: "flex",
      }}
    >
      <div
        style={{
          width: 288,
          borderRight: `1px solid ${th.border}`,
          padding: "12px 12px",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            height: 36,
            borderRadius: 10,
            border: `1px solid ${th.borderInput}`,
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "0 12px",
            fontSize: 13.5,
            color: s.query ? th.fg : th.mutedFg,
            background: th.card,
          }}
        >
          <Search size={15} color={th.mutedFg} />
          <span style={{ flex: 1 }}>
            {s.query || "Search the brain"}
            {s.caret ? (
              <span
                style={{
                  display: "inline-block",
                  width: 1.5,
                  height: 15,
                  background: th.fg,
                  marginLeft: 1,
                  translate: "0 2px",
                }}
              />
            ) : null}
          </span>
          <span
            style={{
              fontSize: 11.5,
              color: th.subtleFg,
              border: `1px solid ${th.border}`,
              borderRadius: 5,
              padding: "1px 5px",
            }}
          >
            Ctrl K
          </span>
        </div>
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column" }}>
          {CATS.map((c) => (
            <div key={c.name}>
              <div
                style={{
                  height: 34,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "0 6px",
                  fontSize: 13.5,
                  fontWeight: 600,
                }}
              >
                {c.open ? (
                  <ChevronDown size={14} color={th.mutedFg} />
                ) : (
                  <ChevronRight size={14} color={th.mutedFg} />
                )}
                {c.name}
                <span
                  style={{ marginLeft: "auto", fontSize: 12, fontWeight: 400, color: th.subtleFg }}
                >
                  {c.n}
                </span>
              </div>
              {c.files?.map((f) => (
                <div
                  key={f}
                  style={{
                    height: 32,
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "0 6px 0 28px",
                    fontSize: 13.5,
                    color: th.fgSoft,
                  }}
                >
                  <FileText size={14} color={th.mutedFg} strokeWidth={1.6} />
                  {f}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, padding: "40px 0 0 0", display: "flex", justifyContent: "center" }}>
        <div style={{ width: 660 }}>
          <PageTitle size={30}>Brain</PageTitle>
          <div style={{ fontSize: 14.5, color: th.mutedFg, marginTop: 8 }}>
            The team&apos;s identity, rules, lessons and project memory. Pick a file to read or edit
            it.
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, marginTop: 34, marginBottom: 12 }}>
            Recently changed
          </div>
          <div
            style={{
              borderRadius: 12,
              border: `1px solid ${th.border}`,
              background: th.card,
              overflow: "hidden",
            }}
          >
            {RECENT.map((r, i) => {
              const p = Math.min(1, Math.max(0, s.rows - i));
              const hl = i === 0 ? s.highlight : 0;
              return (
                <div
                  key={r.t}
                  style={{
                    height: 62,
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    padding: "0 18px",
                    borderTop: i ? `1px solid ${th.border}` : undefined,
                    opacity: p,
                    translate: `${(1 - p) * 24}px 0`,
                    background: hl
                      ? `rgba(${th.dark ? "255,255,255" : "0,0,0"},${0.05 * hl})`
                      : "transparent",
                  }}
                >
                  <FileText size={17} color={th.mutedFg} strokeWidth={1.5} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: 500 }}>{r.t}</div>
                    <div style={{ fontSize: 12, color: th.mutedFg, marginTop: 2 }}>{r.p}</div>
                  </div>
                  <span style={{ fontSize: 12, color: th.subtleFg }}>{r.a}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
