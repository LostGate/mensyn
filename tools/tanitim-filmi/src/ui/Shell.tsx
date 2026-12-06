// Uygulama kabuğu: kenar çubuğu (apps/web/src/components/app-shell.tsx) ve pencere.
import type React from "react";
import {
  Brain,
  ChevronDown,
  FolderOpen,
  LayoutGrid,
  MessageCircle,
  Moon,
  PanelLeft,
  Plus,
  SquareKanban,
  UsersRound,
} from "lucide-react";
import { SANS, SERIF } from "../fonts";
import { useTheme } from "../theme";
import { LogoWord } from "../logo/Logo";

export const APP_W = 1600;
export const APP_H = 900;
export const SIDEBAR_W = 270;

export type NavId = "chat" | "home" | "todos" | "files" | "brain";

const NAV: { id: NavId; label: string; Icon: typeof Brain }[] = [
  { id: "chat", label: "Chat", Icon: MessageCircle },
  { id: "home", label: "Home", Icon: UsersRound },
  { id: "todos", label: "To-dos", Icon: SquareKanban },
  { id: "files", label: "Files", Icon: FolderOpen },
  { id: "brain", label: "Brain", Icon: Brain },
];

const PROJECTS: {
  name: string;
  key: "blue" | "green" | "purple" | "amber" | "teal" | "pink";
  dot?: boolean;
}[] = [
  { name: "Mensyn", key: "purple", dot: true },
  { name: "Website", key: "blue" },
  { name: "Mobile app", key: "teal", dot: true },
  { name: "Docs", key: "green" },
  { name: "Design system", key: "pink" },
  { name: "Research", key: "amber" },
];

export const Sidebar: React.FC<{ active: NavId; activeProject?: string }> = ({
  active,
  activeProject,
}) => {
  const th = useTheme();
  return (
    <aside
      style={{
        width: SIDEBAR_W,
        height: "100%",
        background: th.sidebar,
        borderRight: `1px solid ${th.border}`,
        display: "flex",
        flexDirection: "column",
        fontFamily: SANS,
        color: th.fg,
        flexShrink: 0,
      }}
    >
      <div style={{ height: 36, display: "flex", alignItems: "center", padding: "0 14px 0 20px" }}>
        <LogoWord size={20} color={th.fg} />
        <PanelLeft size={17} color={th.mutedFg} strokeWidth={1.6} style={{ marginLeft: "auto" }} />
      </div>
      <div
        style={{
          margin: "4px 8px 6px",
          height: 34,
          borderRadius: 8,
          border: `1px solid ${th.border}`,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 16px",
          fontSize: 13,
          color: th.mutedFg,
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: 6, background: th.subtleFg }} />
        No background jobs
      </div>
      <div style={{ padding: "0 8px", display: "flex", flexDirection: "column", gap: 2 }}>
        {NAV.map(({ id, label, Icon }) => (
          <div
            key={id}
            style={{
              height: 32,
              borderRadius: 8,
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "0 10px",
              fontSize: 14,
              fontWeight: 500,
              background: id === active ? th.sidebarActive : "transparent",
              color: id === active ? th.fg : th.fgSoft,
            }}
          >
            <Icon size={16} strokeWidth={1.7} />
            {label}
          </div>
        ))}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          padding: "22px 16px 8px",
          fontSize: 12,
          color: th.subtleFg,
        }}
      >
        Projects
        <Plus size={14} style={{ marginLeft: "auto" }} />
      </div>
      <div style={{ padding: "0 8px", display: "flex", flexDirection: "column", gap: 2 }}>
        <div
          style={{
            height: 32,
            borderRadius: 8,
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "0 10px",
            fontSize: 14,
            fontWeight: 500,
            background: activeProject ? "transparent" : th.sidebarActive,
          }}
        >
          <LayoutGrid size={16} strokeWidth={1.6} color={th.mutedFg} />
          All projects
        </div>
        {PROJECTS.map((p) => (
          <div
            key={p.name}
            style={{
              height: 32,
              borderRadius: 8,
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "0 10px",
              fontSize: 14,
              fontWeight: 500,
              color: th.fgSoft,
              background: activeProject === p.name ? th.sidebarActive : "transparent",
            }}
          >
            <span
              style={{
                width: 16,
                height: 16,
                borderRadius: 4,
                background: th.accent[p.key],
                color: th.dark ? "#111" : "#fff",
                fontSize: 10,
                fontWeight: 700,
                display: "grid",
                placeItems: "center",
              }}
            >
              {p.name[0]}
            </span>
            {p.name}
            {p.dot ? (
              <span
                style={{
                  marginLeft: "auto",
                  width: 7,
                  height: 7,
                  borderRadius: 7,
                  background: th.brand,
                }}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div style={{ flex: 1 }} />
      <div
        style={{
          height: 52,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 16px",
          fontSize: 14,
        }}
      >
        <span
          style={{
            width: 20,
            height: 20,
            borderRadius: 20,
            background: th.fgSoft,
            color: th.bg,
            fontSize: 11,
            fontWeight: 600,
            display: "grid",
            placeItems: "center",
          }}
        >
          A
        </span>
        <span style={{ fontWeight: 500 }}>Alex</span>
        <span style={{ color: th.mutedFg }}>· Maker</span>
        <ChevronDown size={14} color={th.mutedFg} />
        <Moon size={16} color={th.mutedFg} style={{ marginLeft: "auto" }} strokeWidth={1.6} />
      </div>
    </aside>
  );
};

/** Uygulama penceresi: 1600×900 sabit; sahneler kamerayla yakınlaştırır. */
export const AppWindow: React.FC<{
  active: NavId;
  children: React.ReactNode;
  style?: React.CSSProperties;
  activeProject?: string;
}> = ({ active, children, style, activeProject }) => {
  const th = useTheme();
  return (
    <div
      style={{
        width: APP_W,
        height: APP_H,
        background: th.bg,
        borderRadius: 14,
        overflow: "hidden",
        display: "flex",
        boxShadow: th.dark
          ? "0 0 0 1px rgba(255,255,255,0.08), 0 40px 120px -30px rgba(0,0,0,0.8)"
          : "0 0 0 1px rgba(0,0,0,0.08), 0 40px 120px -30px rgba(0,0,0,0.35)",
        fontFamily: SANS,
        color: th.fg,
        ...style,
      }}
    >
      <Sidebar active={active} activeProject={activeProject} />
      <div style={{ flex: 1, minWidth: 0, position: "relative" }}>{children}</div>
    </div>
  );
};

/** Sayfa başlığı: serif başlık (Home, Brain, To-dos). */
export const PageTitle: React.FC<{ children: React.ReactNode; size?: number }> = ({
  children,
  size = 26,
}) => {
  const th = useTheme();
  return (
    <span
      style={{
        fontFamily: SERIF,
        fontSize: size,
        fontWeight: 500,
        color: th.fg,
        letterSpacing: "-0.01em",
      }}
    >
      {children}
    </span>
  );
};
