// Proje vurgu rengi → metin/stroke sınıfı (SVG grafikler currentColor kullanır).
const accentText: Record<string, string> = {
  blue: "text-accent-blue",
  amber: "text-accent-amber",
  green: "text-accent-green",
  purple: "text-accent-purple",
  pink: "text-accent-pink",
  teal: "text-accent-teal",
};

export function accentTextClass(color: string): string {
  return accentText[color] ?? "text-subtle-foreground";
}
