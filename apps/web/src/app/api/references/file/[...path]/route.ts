// Referans medyasını sunar: yalnız `veri\referanslar` içindeki görsel, video ve ses dosyaları.
// Yol kaçışı, kök dışına bağlantı ve diğer türler 404 (yol güvenliği `referansDosyasi`nda).
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { MEDIA_CONTENT, referenceFile } from "@/lib/references";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const parts = path.map((p) => {
    try {
      return /%[0-9a-f]{2}/i.test(p) ? decodeURIComponent(p) : p;
    } catch {
      return "";
    }
  });
  const file = referenceFile(parts);
  if (!file) return new Response(apiError.noFile, { status: 404 });
  return new Response(readFileSync(file), {
    headers: {
      "content-type": MEDIA_CONTENT[extname(file).toLowerCase()] ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, max-age=60",
    },
  });
}
