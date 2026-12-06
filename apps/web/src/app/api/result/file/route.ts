// Sonuç kartındaki dosyayı sunar: Workspace kökünün her yerinden, gizli dosyalar hariç
// (packages/shared/src/sonuc-dosya.ts). Görsel, video, PDF ve düz metin satır içi;
// diğerleri ve ?download=1 indirilir. Video için Range desteklenir (telefonda oynatma ve ileri sarma).
// PDF dışındaki her yanıt CSP sandbox ile gider: etkin içerik arayüzün kökeninde çalışmaz.
import { createReadStream, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { Readable } from "node:stream";
import { resultFileResolve } from "@workspace/shared/sonuc-dosya";
import { resolveInterval } from "@/lib/interval";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LINE_INNER: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
};

function workspaceRoot(): string {
  return process.env.WORKSPACE_ROOT || join(process.env.DB_PATH ?? "", "..", "..");
}

export function GET(request: Request) {
  const url = new URL(request.url);
  const file = resultFileResolve(url.searchParams.get("path"), workspaceRoot());
  if (!file) return new Response(apiError.noFile, { status: 404 });
  const extension = extname(file).toLowerCase();
  const type = LINE_INNER[extension];
  const download = url.searchParams.has("download") || !type;
  const size = statSync(file).size;
  const titles: Record<string, string> = {
    "content-type": type ?? "application/octet-stream",
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(basename(file))}`,
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
    "accept-ranges": "bytes",
  };
  if (extension !== ".pdf") titles["content-security-policy"] = "sandbox";
  const interval = request.headers.has("range")
    ? resolveInterval(request.headers.get("range"), size)
    : undefined;
  if (interval === null) {
    return new Response(null, {
      status: 416,
      headers: { ...titles, "content-range": `bytes */${size}` },
    });
  }
  const [start, last] = interval ?? [0, Math.max(0, size - 1)];
  const flow =
    size === 0
      ? null
      : (Readable.toWeb(createReadStream(file, { start, end: last })) as ReadableStream);
  return new Response(flow, {
    status: interval ? 206 : 200,
    headers: {
      ...titles,
      "content-length": String(size === 0 ? 0 : last - start + 1),
      ...(interval ? { "content-range": `bytes ${start}-${last}/${size}` } : {}),
    },
  });
}
