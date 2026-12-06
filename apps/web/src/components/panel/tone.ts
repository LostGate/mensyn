// Panel dilinin pastel vurguları (globals.css --pastel-*). Anlam: teal süren/aktif, peach bekleyen,
// lavender ekip, mint biten, rose hata, sky bilgi/teslim.
export type Tone = "teal" | "peach" | "lavender" | "mint" | "rose" | "sky";

export const toneText: Record<Tone, string> = {
  teal: "text-pastel-teal",
  peach: "text-pastel-peach",
  lavender: "text-pastel-lavender",
  mint: "text-pastel-mint",
  rose: "text-pastel-rose",
  sky: "text-pastel-sky",
};

export const toneBg: Record<Tone, string> = {
  teal: "bg-pastel-teal",
  peach: "bg-pastel-peach",
  lavender: "bg-pastel-lavender",
  mint: "bg-pastel-mint",
  rose: "bg-pastel-rose",
  sky: "bg-pastel-sky",
};

/** Kart yüzeyi: tüm panel kartlarında aynı köşe, çizgi ve gölge. */
export const panelSurface = "border-panel-line bg-panel-card shadow-panel rounded-xl border";
