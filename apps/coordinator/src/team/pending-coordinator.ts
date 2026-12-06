// Koordinatör oturumunun bekleyen mesajları (`settings.coordinator_pending:<oturum>`): süren tur bitince verilir.
import { withNewKeys, type KeyTable } from "@workspace/shared";

export interface PendingCoordinator {
  kind?: "koordinator" | "bildirim" | "ekip";
  from: string;
  text: string;
  time: number;
  silent?: boolean;
  id?: string;
}
/** Eski (Türkçe) alan adlı bekleyen kayıtlar okunurken yeni adlara çevrilir (alan 12). */
export const PENDING_LEGACY_KEYS: KeyTable = {
  tur: "kind",
  kimden: "from",
  metin: "text",
  zaman: "time",
  sessiz: "silent",
};

/** Kayıtlı değeri (eski ya da yeni alan adlı) bekleyen listesine çevirir; dizi değilse boş. */
export function parsePendingCoordinator(v: unknown): PendingCoordinator[] {
  return Array.isArray(v) ? withNewKeys<PendingCoordinator[]>(v, PENDING_LEGACY_KEYS) : [];
}
