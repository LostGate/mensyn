// Sohbet eklerini sunar (yalnızca `veri/yuklemeler` içinden). Görseller satır içi, diğerleri indirme;
// HTML/SVG her zaman indirilir ve CSP ile yalıtılır (tarayıcıda çalışmasın).
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { NextResponse } from "next/server";
import { resolveUpload, uploadsDir } from "@workspace/shared/uploads";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const INLINE: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const full = resolveUpload(
    uploadsDir(process.env.DB_PATH ?? ""),
    path.map(decodeURIComponent).join("/"),
  );
  if (!full || !existsSync(full) || !statSync(full).isFile()) {
    return NextResponse.json({ error: apiError.noAttachment }, { status: 404 });
  }
  const type = INLINE[extname(full).toLowerCase()];
  const name = encodeURIComponent(basename(full).replace(/^[0-9a-f]{8}-/, ""));
  return new NextResponse(readFileSync(full), {
    headers: {
      "content-type": type ?? "application/octet-stream",
      "content-disposition": `${type ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "content-security-policy": "sandbox",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=86400",
    },
  });
}
