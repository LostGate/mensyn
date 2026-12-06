// Uygulamanın gerçek tema belirteçleri: apps/web/src/app/globals.css (2026-12-06'da kopyalandı).
import { createContext, useContext } from "react";

export type Palette = {
  id: string;
  name: string;
  dark: boolean;
  bg: string;
  fg: string;
  fgSoft: string;
  sidebar: string;
  sidebarActive: string;
  card: string;
  muted: string;
  bubble: string;
  mutedFg: string;
  subtleFg: string;
  border: string;
  borderSoft: string;
  borderInput: string;
  brand: string;
  brandStrong: string;
  /** Terminal kartı zemini (kartlar her temada koyu). */
  term: string;
  termFg: string;
  termSoft: string;
  termMuted: string;
  accent: {
    blue: string;
    amber: string;
    green: string;
    purple: string;
    pink: string;
    teal: string;
  };
};

const darkAccent = {
  blue: "#6aabf1",
  amber: "#e3a53b",
  green: "#84b35a",
  purple: "#ae91e0",
  pink: "#e388a6",
  teal: "#66beb3",
};
const lightAccent = {
  blue: "#1757ac",
  amber: "#c58200",
  green: "#53852f",
  purple: "#8764c0",
  pink: "#c35177",
  teal: "#2b8c83",
};

export const DARK: Palette = {
  id: "koyu",
  name: "Dark",
  dark: true,
  bg: "#191919",
  fg: "#efefef",
  fgSoft: "#dcdcdc",
  sidebar: "#1f1f1f",
  sidebarActive: "#414141",
  card: "#202020",
  muted: "#252525",
  bubble: "#252525",
  mutedFg: "#9c9c9c",
  subtleFg: "#8c8c8c",
  border: "#303030",
  borderSoft: "#262626",
  borderInput: "#404040",
  brand: "#d97757",
  brandStrong: "#ba5938",
  term: "#141414",
  termFg: "#faf9f5",
  termSoft: "#c2c0b6",
  termMuted: "#898781",
  accent: darkAccent,
};

export const LIGHT: Palette = {
  ...DARK,
  id: "acik",
  name: "Light",
  dark: false,
  bg: "#ffffff",
  fg: "#1a1a1a",
  fgSoft: "#3d3d3d",
  sidebar: "#fafafa",
  sidebarActive: "#ebebeb",
  card: "#ffffff",
  muted: "#f3f3f3",
  bubble: "#f3f3f3",
  mutedFg: "#666666",
  subtleFg: "#737373",
  border: "#e6e6e6",
  borderSoft: "#ebebeb",
  borderInput: "#dbdbdb",
  term: "#1b1a19",
  accent: lightAccent,
};

export const OLED: Palette = {
  ...DARK,
  id: "oled",
  name: "OLED Black",
  bg: "#000000",
  fg: "#ededed",
  fgSoft: "#d6d6d6",
  sidebar: "#0a0a0a",
  sidebarActive: "#2a2a2a",
  card: "#0a0a0a",
  muted: "#141414",
  bubble: "#1a1a1a",
  mutedFg: "#a1a1a1",
  subtleFg: "#8f8f8f",
  border: "#262626",
  borderSoft: "#1a1a1a",
  borderInput: "#2e2e2e",
  term: "#0a0a0a",
};

export const NIGHT: Palette = {
  ...DARK,
  id: "gece",
  name: "Night Blue",
  bg: "#0f1420",
  fg: "#e8ecf3",
  fgSoft: "#d0d7e2",
  sidebar: "#131a28",
  sidebarActive: "#2a3548",
  card: "#141b2a",
  muted: "#1a2232",
  bubble: "#1c2537",
  mutedFg: "#98a3b6",
  subtleFg: "#8a95a8",
  border: "#232d3f",
  borderSoft: "#1c2535",
  borderInput: "#313c51",
  term: "#0b101b",
  termFg: "#e8ecf3",
  termSoft: "#c0c8d6",
  termMuted: "#8f9ab0",
};

export const PAPER: Palette = {
  ...LIGHT,
  id: "kagit",
  name: "Paper",
  bg: "#f7f4ee",
  fg: "#24211c",
  fgSoft: "#433d35",
  sidebar: "#f0ece4",
  sidebarActive: "#e2dbcf",
  card: "#fbfaf6",
  muted: "#ede8df",
  bubble: "#ece6db",
  mutedFg: "#6b6357",
  subtleFg: "#706759",
  border: "#e2dccf",
  borderSoft: "#e8e2d6",
  borderInput: "#d8d0c1",
  termMuted: "#94928b",
};

export const CONTRAST: Palette = {
  ...DARK,
  id: "kontrast",
  name: "High Contrast",
  bg: "#000000",
  fg: "#ffffff",
  fgSoft: "#f2f2f2",
  sidebar: "#0a0a0a",
  sidebarActive: "#3a3a3a",
  card: "#0a0a0a",
  muted: "#1a1a1a",
  bubble: "#1f1f1f",
  mutedFg: "#d4d4d4",
  subtleFg: "#c7c7c7",
  border: "#7a7a7a",
  borderSoft: "#5c5c5c",
  borderInput: "#a6a6a6",
  brand: "#a3472a",
  brandStrong: "#8a3719",
  term: "#000000",
};

export const THEMES = [DARK, LIGHT, OLED, NIGHT, PAPER, CONTRAST];

/** Ekip kartı durum renkleri (globals.css --terminal-*; kartlar her temada koyu). */
export const STATUS = {
  thinking: "#ae91e0",
  waiting: "#66beb3",
  running: "#da7250",
  research: "#66a7e3",
  done: "#84b35a",
  approval: "#e3a53b",
  idle: "#898781",
  error: "#e97468",
} as const;

export const ThemeCtx = createContext<Palette>(DARK);
export const useTheme = () => useContext(ThemeCtx);
