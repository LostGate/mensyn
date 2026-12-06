// onnxruntime-web ile uyumlu en küçük arayüz (testte de aynı paket kullanılır).
export interface OrtTensor {
  data: unknown;
  dims: readonly number[];
}

export interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
}

export type MakeTensor = (data: Float32Array, size: number[]) => OrtTensor;
