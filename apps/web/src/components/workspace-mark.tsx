// Mensyn simgesi (eski Workspace işareti), 16 px kenar çubuğu karosu: koyu zemin, ortada kil turuncusu koordinatör, çevresinde
// altı krem nokta. 16'lık ızgaraya oturtulmuş çizim (apps/desktop/ikon/ikon_uret.py PIXEL16 ile aynı).
import { cn } from "@/lib/utils";

const DOTS = [
  [7, 2],
  [11, 5],
  [11, 9],
  [7, 12],
  [3, 9],
  [3, 5],
] as const;

export function WorkspaceMarker({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4 shrink-0", className)} aria-hidden>
      <rect width="16" height="16" rx="3.5" fill="#151515" />
      <rect
        x="0.5"
        y="0.5"
        width="15"
        height="15"
        rx="3"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.13"
      />
      <circle cx="8" cy="8" r="2" fill="#da7250" />
      {DOTS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="2" height="2" rx="0.6" fill="#f0efec" />
      ))}
    </svg>
  );
}
