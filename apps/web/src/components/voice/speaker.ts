"use client";

// Konuşmacı doğrulamanın tarayıcı tarafı: model (bir kez yüklenir), tanıtma kaydı (bu cihazda) ve
// sözün benzerlik kararı. Ses hiçbir yere gönderilmez; sunucuya yalnızca karar gider.
import {
  SHORTEST,
  SHORTEST_WORD,
  activeThreshold,
  extractEmbedding,
  trim,
  cosine,
  SPEAKER_KEY,
  readSpeaker,
  center,
  type SpeakerRecord,
} from "@/lib/speaker/verifier";
import type { OrtSession, MakeTensor } from "@/lib/speaker/ort";

const MODEL = "/api/voice/model/speaker";
const ORT_ASSET_PATH = "/api/voice/asset/";

let modelPromise: Promise<{ model: OrtSession; tensor: MakeTensor }> | null = null;

export function speakerModel(): Promise<{ model: OrtSession; tensor: MakeTensor }> {
  modelPromise ??= (async () => {
    const ort = await import("onnxruntime-web");
    ort.env.wasm.wasmPaths = ORT_ASSET_PATH;
    ort.env.wasm.numThreads = 1;
    // Çıkarım ort'un kendi worker'ında: ana iş parçacığı serbest kalır (aynı ort örneği, ilk yükleyen belirler).
    ort.env.wasm.proxy = true;
    const model = await ort.InferenceSession.create(MODEL, { executionProviders: ["wasm"] });
    return {
      model,
      tensor: (data: Float32Array, size: number[]) => new ort.Tensor("float32", data, size),
    };
  })().catch((e: unknown) => {
    modelPromise = null;
    throw e;
  });
  return modelPromise;
}

export function readRecord(): SpeakerRecord | null {
  try {
    return readSpeaker(window.localStorage.getItem(SPEAKER_KEY));
  } catch {
    return null;
  }
}

export function writeRecord(k: SpeakerRecord | null): void {
  try {
    if (k) window.localStorage.setItem(SPEAKER_KEY, JSON.stringify(k));
    else window.localStorage.removeItem(SPEAKER_KEY);
    window.dispatchEvent(new Event("konusmaci-kaydi"));
  } catch {
    // depolama kapalı
  }
}

/** 16 kHz sesin birim gömmesi (çok kısaysa null). */
export async function embed(voice: Float32Array): Promise<Float32Array | null> {
  const { model, tensor } = await speakerModel();
  return extractEmbedding(model, tensor, voice);
}

export interface SpeakerDecision {
  uygun: boolean;
  benzerlik: number | null;
}

/**
 * Söz tanıtılan sese ait mi? Çok kısa sözde (benzerlik yok) karar verilemez: uygun sayılmaz,
 * ama `kisa` ile ayrılır (kısa onay sözleri için istemci ne yapacağını bilir).
 */
export async function verify(
  voice: Float32Array,
  k: SpeakerRecord,
  /** Son 20 sn içinde uzun (≥ 0,8 sn) bir söz doğrulandı mı (kısa sözlerde eşik gevşer). */
  nearVerified = false,
): Promise<SpeakerDecision & { long: boolean }> {
  const { model, tensor } = await speakerModel();
  const e = await extractEmbedding(model, tensor, voice, SHORTEST_WORD);
  const n = trim(voice).length;
  const long = n >= SHORTEST;
  if (!e) return { uygun: false, benzerlik: null, long };
  const m = center(k.gommeler.map((g) => Float32Array.from(g)));
  const b = cosine(e, m);
  return {
    uygun: b >= activeThreshold(k.esik, n, nearVerified),
    benzerlik: Math.round(b * 1000) / 1000,
    long,
  };
}

// Tanıtma cümleleri metinler-ek.ts'te (sesMetin.tanitma.cumleler); dile göre değişir.
