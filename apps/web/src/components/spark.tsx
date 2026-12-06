// Koordinatör işareti: kil turuncusu ışınsal yıldız (Claude Desktop'taki yanıt işareti kalıbı).
// Yanıt yazılırken yavaşça döner ve nefes alır.
import { cn } from "@/lib/utils";

// Açı (derece) ve uzunluk; hafif düzensizlik el çizimi hissi verir.
const r = (n: number) => Math.round(n * 100) / 100; // sunucu/istemci aynı sayıyı üretsin
const RAYS: [number, number][] = [
  [0, 10.2],
  [31, 8.4],
  [58, 9.6],
  [92, 8.1],
  [121, 10],
  [149, 8.6],
  [180, 9.4],
  [211, 8.2],
  [238, 10.1],
  [270, 8.5],
  [301, 9.5],
  [329, 8.3],
];

export function Spark({ className, animate }: { className?: string; animate?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("text-brand size-6 shrink-0", animate && "animate-spark", className)}
      aria-hidden
    >
      <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        {RAYS.map(([deg, len]) => {
          const a = (deg * Math.PI) / 180;
          const r0 = 1.6;
          const r1 = len;
          return (
            <line
              key={deg}
              x1={r(12 + Math.cos(a) * r0)}
              y1={r(12 + Math.sin(a) * r0)}
              x2={r(12 + Math.cos(a) * (r1 + 0.6))}
              y2={r(12 + Math.sin(a) * (r1 + 0.6))}
            />
          );
        })}
      </g>
    </svg>
  );
}
