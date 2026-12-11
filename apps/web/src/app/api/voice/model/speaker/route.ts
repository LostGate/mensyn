// Konuşmacı doğrulama modeli (3D-Speaker CAM++, Apache-2.0, ~28 MB): depoya girmez. İlk istekte
// sabit adresten indirilir, SHA-256 doğrulanıp veri\modeller altına yazılır; sonra oradan sunulur.
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SPEAKER_MODEL = {
  dosya: "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
  sha256: "aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2",
};

let download: Promise<Buffer> | null = null;

function modelPath(): string {
  return join(
    dataPlaceResolve(dirname(process.env.DB_PATH ?? "veri/x"), "modeller"),
    SPEAKER_MODEL.dosya,
  );
}

async function getModel(): Promise<Buffer> {
  const path = modelPath();
  if (existsSync(path)) return readFileSync(path);
  download ??= (async () => {
    const res = await fetch(SPEAKER_MODEL.url);
    if (!res.ok) throw new Error(`model indirilemedi (${res.status})`);
    const b = Buffer.from(await res.arrayBuffer());
    const summary = createHash("sha256").update(b).digest("hex");
    if (summary !== SPEAKER_MODEL.sha256) throw new Error(apiError.modelSummaryMismatch);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, b);
    renameSync(`${path}.tmp`, path);
    return b;
  })().finally(() => {
    download = null;
  });
  return download;
}

export async function GET() {
  try {
    const b = await getModel();
    return new Response(new Uint8Array(b), {
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": "public, max-age=604800",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (err) {
    return new Response(apiError.speakerModelFetchFailed((err as Error).message), { status: 503 });
  }
}
