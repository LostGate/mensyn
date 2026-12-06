import type { Delivery } from "@/lib/deliveries";

// Teslimler sayfasının son görüldüğü an (tarayıcıda). "Yeni" işareti bundan sonraki dosyalar içindir.
const KEY = "workspace.teslimler.gorulme";
export const SEEN_EVENT = "teslimler-goruldu";

export function readSeen(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeSeen(iso: string): void {
  try {
    const prev = window.localStorage.getItem(KEY);
    if (prev && prev >= iso) return;
    window.localStorage.setItem(KEY, iso);
    window.dispatchEvent(new Event(SEEN_EVENT));
  } catch {
    // Depolama kapalıysa işaret yalnızca bu oturumda doğru olmaz; sorun değil.
  }
}

export interface DeliveryListResponse {
  projects: { key: string; name: string; accentColor: string | null }[];
  files: Delivery[];
}
