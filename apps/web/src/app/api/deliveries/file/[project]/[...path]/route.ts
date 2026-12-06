// Teslim dosyasını sunar (yalnızca projelerin `teslim\` klasörlerinden). PDF, görsel, video ve
// metin önizleme için satır içi (video kare atlayabilsin diye Range isteklerini yanıtlar); diğerleri
// ve ?download=1 indirilir. HTML/SVG gibi etkin içerik hiçbir zaman arayüzün kökeninde çalıştırılmaz:
// satır içi türler dışında her şey ek olarak ve CSP sandbox ile gider.
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { fromArchiveResolve } from "@workspace/shared/teslim-arsivi";
import { currentData, resolveDelivery } from "@/lib/deliveries";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const INLINE: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};
// Önizlemede tablo ya da kod olarak gösterilen metinler: düz metin olarak (CSP sandbox ile) sunulur.
const TEXT =
  /^\.(csv|tsv|log|json|ts|tsx|js|jsx|mjs|cjs|py|c|h|cpp|hpp|ino|ps1|sh|ya?ml|toml|ini|css|html?|xml|sql|rs|go|java|kt|cs)$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ project: string; path: string[] }> },
) {
  const { project, path } = await context.params;
  const decode = (p: string) => {
    try {
      return /%[0-9a-f]{2}/i.test(p) ? decodeURIComponent(p) : p;
    } catch {
      return p;
    }
  };
  // Arşive taşınmış dosyanın eski bağlantısı kırılmaz: özgün yol yoksa arşivdeki karşılığı sunulur.
  const file =
    resolveDelivery(getDeliveryRoots(), decode(project), path.map(decode)) ??
    fromArchiveResolve(currentData(), decode(project), path.map(decode).join("/"));
  if (!file) return new Response(apiError.noFile, { status: 404 });
  const ext = extname(file).toLowerCase();
  const type = INLINE[ext] ?? (TEXT.test(ext) ? "text/plain; charset=utf-8" : undefined);
  const download = new URL(request.url).searchParams.has("download") || !type;
  const headers: Record<string, string> = {
    "content-type": type ?? "application/octet-stream",
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(basename(file))}`,
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  };
  // PDF görüntüleyicisi sandbox altında açılmaz; PDF ve görseller betik çalıştırmaz.
  if (ext !== ".pdf") headers["content-security-policy"] = "sandbox";
  if (type?.startsWith("video/") && !download) {
    headers["accept-ranges"] = "bytes";
    const size = statSync(file).size;
    const interval = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (interval && (interval[1] || interval[2])) {
      const start = interval[1] ? Number(interval[1]) : Math.max(0, size - Number(interval[2]));
      const last = interval[1] && interval[2] ? Math.min(Number(interval[2]), size - 1) : size - 1;
      if (start > last || start >= size)
        return new Response(null, {
          status: 416,
          headers: { "content-range": `bytes */${size}` },
        });
      const part = Buffer.alloc(last - start + 1);
      const fd = openSync(file, "r");
      try {
        readSync(fd, part, 0, part.length, start);
      } finally {
        closeSync(fd);
      }
      headers["content-range"] = `bytes ${start}-${last}/${size}`;
      return new Response(part, { status: 206, headers });
    }
  }
  // Izgaradaki metin küçük resmi yalnız baştaki birkaç KB'ı ister (?first=4096); büyük dosya taşınmaz.
  const first = Number(new URL(request.url).searchParams.get("first"));
  if (type?.startsWith("text/") && !download && Number.isInteger(first) && first > 0) {
    const part = Buffer.alloc(Math.min(first, 65_536, statSync(file).size));
    const fd = openSync(file, "r");
    try {
      readSync(fd, part, 0, part.length, 0);
    } finally {
      closeSync(fd);
    }
    return new Response(part, { headers });
  }
  return new Response(readFileSync(file), { headers });
}
