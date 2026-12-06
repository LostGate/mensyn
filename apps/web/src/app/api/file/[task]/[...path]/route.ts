// Görev teslim dosyasını sunar. PDF ve resimler tarayıcıda açılabilir; diğerleri (ve ?download=1)
// indirilir. HTML ve SVG ajan üretimi olduğu için arayüzün kökeninde çalıştırılmaz: her zaman indirilir.
import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { resolveTaskFile } from "@/lib/files";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".zip": "application/zip",
};
const INLINE = new Set([".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".txt", ".md", ".csv"]);

export async function GET(
  request: Request,
  context: { params: Promise<{ task: string; path: string[] }> },
) {
  const { task, path } = await context.params;
  // Next parametreleri çoğu durumda çözülmüş verir; çözülmemiş gelirse bir kez çözülür.
  const decode = (p: string) => {
    try {
      return /%[0-9a-f]{2}/i.test(p) ? decodeURIComponent(p) : p;
    } catch {
      return p;
    }
  };
  const file = resolveTaskFile(task, path.map(decode));
  if (!file) return new Response(apiError.noFile, { status: 404 });
  const ext = extname(file).toLowerCase();
  const download = new URL(request.url).searchParams.has("download") || !INLINE.has(ext);
  const name = basename(file);
  return new Response(readFileSync(file), {
    headers: {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "no-store",
    },
  });
}
