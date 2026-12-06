// Rol başına model (Direktör kararı, 2026-09-27). Ortam değişkeni verilirse (MODEL_COORDINATOR,
// MODEL_WORKER) koordinatör ve Yazılım Mühendisi için o geçerlidir; diğer roller bu tablodan.
import type { RoleCode } from "./constants";

export const MODEL_IDS = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5",
  sonnet55: "claude-sonnet-5-5",
  haiku: "claude-haiku-4-5-20251001",
  haiku55: "claude-haiku-5-5",
  fable: "claude-fable-5-1",
  fable52: "claude-fable-5-2",
} as const;

export const MODEL_LABELS: Readonly<Record<string, string>> = {
  [MODEL_IDS.opus]: "Opus 5.5",
  [MODEL_IDS.sonnet]: "Sonnet 5",
  [MODEL_IDS.sonnet55]: "Sonnet 5.5",
  [MODEL_IDS.haiku]: "Haiku 4.5",
  [MODEL_IDS.haiku55]: "Haiku 5.5",
  [MODEL_IDS.fable]: "Fable 5.1",
  [MODEL_IDS.fable52]: "Fable 5.2",
  opus: "Opus",
  sonnet: "Sonnet",
  haiku: "Haiku",
};

/**
 * Ayarlar'da çalışan başına seçilebilen modeller. Kurulumda anahtar saklanır (`opus`), kimlik değil:
 * model sürümü yükselince (kod değişir) kayıtlı ayar kendiliğinden yeni sürüme geçer.
 */
export const WORKER_MODEL_KEYS = ["opus", "sonnet", "fable", "haiku"] as const;
export type WorkerModelKey = (typeof WORKER_MODEL_KEYS)[number];
export const WORKER_MODEL_IDS: Readonly<Record<WorkerModelKey, string>> = {
  opus: MODEL_IDS.opus,
  sonnet: MODEL_IDS.sonnet55,
  fable: MODEL_IDS.fable52,
  haiku: MODEL_IDS.haiku55,
};

export const ROLE_MODELS: Readonly<Partial<Record<RoleCode, string>>> = {
  coordinator: MODEL_IDS.opus,
  software_engineer: MODEL_IDS.opus,
  qa_engineer: MODEL_IDS.opus,
  // Tasarımcılar Opus 5.5 (Direktör, 2026-10-09: maliyet; önce Fable 5.1).
  electronics_engineer: MODEL_IDS.opus,
  // Araştırma Sonnet 5.5 ile (2026-10-09; önce Sonnet 5, Haiku raporlarında doğruluk sorunu çıkmıştı).
  research_analyst: MODEL_IDS.sonnet55,
  // Günlük işler (hızlı yol dahil).
  operations_assistant: MODEL_IDS.sonnet55,
  // Görsel tasarım ve modelleme (SolidWorks, Blender).
  creative_designer: MODEL_IDS.opus,
  mechanical_engineer: MODEL_IDS.opus,
};

export interface ModelEnv {
  MODEL_COORDINATOR: string;
  MODEL_WORKER: string;
}

/** Rolün modeli; ortam değişkeni (boş değilse) koordinatör ve Yazılım Mühendisi için önceliklidir. */
export function modelFor(role: RoleCode, env: ModelEnv): string {
  if (role === "coordinator" && env.MODEL_COORDINATOR) return env.MODEL_COORDINATOR;
  if (role === "software_engineer" && env.MODEL_WORKER) return env.MODEL_WORKER;
  return ROLE_MODELS[role] ?? MODEL_IDS.opus;
}

export function modelLabel(model: string): string {
  return MODEL_LABELS[model] ?? model;
}
