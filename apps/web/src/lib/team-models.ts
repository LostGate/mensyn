// Model etiketi verisi (2026-11-24): her koordinatör oturumunun ve çalışanın gerçek modeli.
// Kaynak koordinatörün yazdığı ekip etkinliği kaydı (oturum kaydındaki son asistan mesajının modeli;
// koordinatörde SDK'nın bildirdiği model). Kayıt yoksa ya da bayatsa yapılandırmadaki model.
import {
  GENERAL_COORDINATOR_MODEL,
  COORDINATOR_ROLE,
  isWorkerId,
  workerModel,
  isGeneralCoordinator,
  modelLabel,
} from "@workspace/shared";

/** Kayıt bu kadar eskiyse koordinatör kapalı sayılır: yapılandırmadaki model gösterilir. */
export const STALE_MS = 30_000;

/**
 * Ekip etkinliği kaydının model etiketi için gereken kısmı (@workspace/db TeamActivity). Dil geçişi
 * öncesi kayıt eski alan adlarını taşır (`guncellendi`, `uyeler`, `koordinatorModelleri`); ikisi de okunur.
 */
export interface ModelRecord {
  updated?: string;
  members?: Record<string, { model?: string } | undefined>;
  coordinatorModels?: Record<string, string>;
  guncellendi?: string;
  uyeler?: Record<string, { model?: string } | undefined>;
  koordinatorModelleri?: Record<string, string>;
}

/** Etiket anahtarı: çalışan kimliği ya da koordinatör oturumu ("koordinator@genel", "koordinator@<slug>"). */
export function modelKey(role: string, project?: string | null): string {
  if (role !== "koordinator") return role;
  // Kendi oturumu olmayan proje (ör. workspace) genel koordinatörde yürür.
  return `koordinator@${project && !isGeneralCoordinator(project) ? project : "genel"}`;
}

/** Yapılandırmadaki model: genel koordinatör, proje koordinatörü (rolün modeli) ya da çalışan. */
export function defaultModel(key: string): string | undefined {
  if (key === "koordinator@genel") return GENERAL_COORDINATOR_MODEL;
  const role = key.startsWith("koordinator@") ? "koordinator" : key;
  if (role === COORDINATOR_ROLE.id) return COORDINATOR_ROLE.model;
  return isWorkerId(role) ? workerModel(role) : undefined;
}

/** Kayıttan gerçek modeller (anahtar → model kimliği); bayat ya da boş kayıtta boş. */
export function extractModels(
  record: ModelRecord | null | undefined,
  now = Date.now(),
): Record<string, string> {
  const updated = record?.updated ?? record?.guncellendi;
  if (!record || !updated || !(now - Date.parse(updated) < STALE_MS)) return {};
  const result: Record<string, string> = {};
  for (const [id, u] of Object.entries(record.members ?? record.uyeler ?? {})) {
    // Ekip kaydındaki "koordinator" üyesi genel oturumdur; projeler coordinatorModels'te.
    if (u?.model) result[id === "koordinator" ? "koordinator@genel" : id] = u.model;
  }
  const sessions = record.coordinatorModels ?? record.koordinatorModelleri ?? {};
  for (const [session, model] of Object.entries(sessions))
    if (model) result[`koordinator@${session}`] = model;
  return result;
}

/** Etikette yazılan ad ("Fable 5.2"); bilinmeyen kimlik "claude-" öneki atılmış hâliyle. */
export function modelDisplayName(model: string | undefined): string | null {
  if (!model) return null;
  const name = modelLabel(model);
  return name === model ? model.replace(/^claude-/, "") : name;
}

function equal(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

// Paylaşılan abonelik: sayfadaki bütün etiketler tek canlı akış (SSE) bağlantısını kullanır.
type Listener = () => void;
const listeners = new Set<Listener>();
let models: Record<string, string> = {};
let close: (() => void) | null = null;
let lastRecord: ModelRecord | null = null;

function apply(record: ModelRecord | null) {
  lastRecord = record;
  const newValue = extractModels(record);
  if (equal(newValue, models)) return;
  models = newValue;
  for (const d of listeners) d();
}

function start(): () => void {
  const flow = typeof EventSource === "undefined" ? null : new EventSource("/api/team/stream");
  flow?.addEventListener("etkinlik", (e) => {
    try {
      apply(JSON.parse((e as MessageEvent<string>).data) as ModelRecord | null);
    } catch {
      // bozuk olay; sonraki olay ya da yoklama telafi eder
    }
  });
  // Akış kapalıyken (ya da ilk açılışta) yedek yoklama.
  const poll = async () => {
    if (document.hidden || flow?.readyState === EventSource.OPEN) return;
    try {
      const res = await fetch("/api/queue", { cache: "no-store" });
      if (res.ok) apply(((await res.json()) as { team: ModelRecord | null }).team);
    } catch {
      // bir sonraki yoklamada denenir
    }
  };
  void poll();
  const timer = setInterval(() => {
    // Kayıt bayatladıysa (koordinatör kapandı) etiket yapılandırmadaki modele döner.
    apply(lastRecord);
    void poll();
  }, 10_000);
  return () => {
    clearInterval(timer);
    flow?.close();
  };
}

export function subscriber(d: Listener): () => void {
  listeners.add(d);
  close ??= start();
  return () => {
    listeners.delete(d);
    if (!listeners.size) {
      close?.();
      close = null;
    }
  };
}

export const instantModels = (): Record<string, string> => models;
const EMPTY: Record<string, string> = {};
export const serverModels = (): Record<string, string> => EMPTY;
