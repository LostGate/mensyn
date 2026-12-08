// Mensyn simgesi, 16 px kenar çubuğu karosu: kil turuncusu zemin, koyu işaret (m'yi çizen iki ajan, tepede
// koordinatör, iki yanda birer ajan). 16'lık ızgaraya oturtulmuş çizim (apps/desktop/ikon/ikon_uret.py PIXEL16 ile aynı).
import { cn } from "@/lib/utils";

// [x, y, genişlik, yükseklik] piksel dikdörtgenleri
const PIXELS = [
  [7, 2, 2, 2], // koordinatör
  [5, 5, 2, 2], // baş
  [9, 5, 2, 2], // baş
  [1, 6, 2, 2], // yan ajan
  [13, 6, 2, 2], // yan ajan
  [3, 8, 2, 1], // sol sap tepesi (SF Rounded tipi m, 2026-12-08)
  [6, 8, 2, 1], // sol kemer üstü (x=5 çentik)
  [10, 8, 2, 1], // sağ kemer üstü
  [3, 9, 10, 1], // kemerler
  [3, 10, 2, 4], // saplar
  [7, 10, 2, 4],
  [11, 10, 2, 4],
] as const;

export function WorkspaceMarker({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn("size-4 shrink-0", className)}
      shapeRendering="crispEdges"
      aria-hidden
    >
      <rect width="16" height="16" rx="3.5" fill="#EF6535" shapeRendering="geometricPrecision" />
      {PIXELS.map(([x, y, w, h]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} fill="#0E0E12" />
      ))}
    </svg>
  );
}
