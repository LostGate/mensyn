// Sesli mod VAD varlıkları (Silero modeli, AudioWorklet, onnxruntime wasm): node_modules'tan sunulur,
// depoya kopyalanmaz. Yalnızca izin listesindeki dosyalar.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const FILES: Record<string, { paket: string; tur: string }> = {
  "vad.worklet.bundle.min.js": { paket: "@ricky0123/vad-web/dist", tur: "text/javascript" },
  "silero_vad_v5.onnx": { paket: "@ricky0123/vad-web/dist", tur: "application/octet-stream" },
  "ort-wasm-simd-threaded.wasm": { paket: "onnxruntime-web/dist", tur: "application/wasm" },
  "ort-wasm-simd-threaded.mjs": { paket: "onnxruntime-web/dist", tur: "text/javascript" },
  "ort-wasm-simd-threaded.jsep.wasm": { paket: "onnxruntime-web/dist", tur: "application/wasm" },
  "ort-wasm-simd-threaded.jsep.mjs": { paket: "onnxruntime-web/dist", tur: "text/javascript" },
};

/** Depo kökündeki (npm workspaces) ya da uygulamanın node_modules klasörü. */
function find(pkg: string, file: string): string | null {
  for (const root of [
    resolve(process.cwd(), "../../node_modules"),
    resolve(process.cwd(), "node_modules"),
  ]) {
    const path = join(root, pkg, file);
    if (existsSync(path)) return path;
  }
  return null;
}

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  const info = FILES[file];
  const path = info ? find(info.paket, file) : null;
  if (!info || !path) return new Response(apiError.notFound, { status: 404 });
  return new Response(readFileSync(path), {
    headers: {
      "content-type": info.tur,
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
