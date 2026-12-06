// iPhone açılış ekranı görseli (lib/acilis-ekrani.ts): tema zemini üstünde ortada Workspace işareti.
import { ImageResponse } from "next/og";
import { OPENING_BACKGROUND, resolveOpening } from "@/lib/splash-screen";
import { apiError } from "@/lib/strings-api";

// Simgenin 512'lik ızgaradaki çevre noktaları (public/ikon-512.png ile aynı çizim).
const DOTS = [
  [256, 114],
  [379, 185],
  [379, 327],
  [256, 398],
  [133, 327],
  [133, 185],
] as const;

export async function GET(_: Request, { params }: { params: Promise<{ ad: string }> }) {
  const g = resolveOpening((await params).ad);
  if (!g) return new Response(apiError.unknownOpeningScreen, { status: 404 });
  // Simge 76 pt (ana ekran simgesinden biraz büyük); k = 512'lik ızgaradan piksele çevirme.
  const edge = 76 * g.oran;
  const k = edge / 512;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: OPENING_BACKGROUND[g.theme],
      }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          width: edge,
          height: edge,
          borderRadius: 114 * k,
          background: "#151515",
          // Koyu zeminde simge karosu zeminden ayrışsın diye ince çizgi.
          border: g.theme === "koyu" ? `${g.oran}px solid rgba(255,255,255,0.1)` : "none",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: (256 - 54) * k,
            top: (256 - 54) * k,
            width: 108 * k,
            height: 108 * k,
            borderRadius: 54 * k,
            background: "#da7250",
          }}
        />
        {DOTS.map(([x, y]) => (
          <div
            key={`${x}-${y}`}
            style={{
              position: "absolute",
              left: (x - 33) * k,
              top: (y - 33) * k,
              width: 66 * k,
              height: 66 * k,
              borderRadius: 33 * k,
              background: "#f0efec",
            }}
          />
        ))}
      </div>
    </div>,
    {
      width: g.width,
      height: g.height,
      headers: { "cache-control": "public, max-age=31536000, immutable" },
    },
  );
}
