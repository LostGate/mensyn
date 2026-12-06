"use client";

// Kurulum ayarı (ad, unvan, ekip görünen adları, kısayollar) arayüz tarafı: `useKurulum()`.
// Kaynak `GET /api/setup-view` (`<veri>\kurulum.json`), ilk abonelikte bir kez sorulur. O gelene dek
// (`yuklendi: false`) değer derlemede gömülü kurulumdur (next.config `env`; sunucu çizimi ve hidrasyon
// aynı değeri görür). Kök layout'un sunucuda gömdüğü taze değer `first-setup.tsx`'te bu aralıkta geçer.
import { useSyncExternalStore } from "react";
import {
  activeSetup,
  clientSetupView,
  defaultRoleName,
  type ClientSetupView,
} from "@workspace/shared";
import { activeLanguage } from "./language";

export type { ClientSetupView } from "@workspace/shared";

export interface SetupStatus extends ClientSetupView {
  /** Sunucudan (`/api/setup-view`) geldi mi; false iken değer derlemede gömülü kurulumdur. */
  yuklendi: boolean;
}

const FIRST: SetupStatus = { ...clientSetupView(activeSetup(), activeLanguage()), yuklendi: false };

let status: SetupStatus = FIRST;
let requested = false;
const listeners = new Set<() => void>();

function isValid(v: unknown): v is ClientSetupView {
  if (!v || typeof v !== "object") return false;
  const k = v as Partial<ClientSetupView>;
  return (
    typeof k.kullanici?.ad === "string" &&
    typeof k.kullanici.unvan === "string" &&
    typeof k.ekip?.adlar === "object" &&
    k.ekip.adlar !== null
  );
}

async function getFromServer(): Promise<void> {
  try {
    const res = await fetch("/api/setup-view", { cache: "no-store" });
    if (!res.ok) return;
    const v: unknown = await res.json();
    if (!isValid(v)) return;
    const next: SetupStatus = { ...v, yuklendi: true };
    if (JSON.stringify(next) === JSON.stringify(status)) return;
    status = next;
    for (const d of listeners) d();
  } catch {
    // Ağ hatası: gömülü değer kalır.
  }
}

function subscriber(d: () => void): () => void {
  listeners.add(d);
  if (!requested) {
    requested = true;
    void getFromServer();
  }
  return () => listeners.delete(d);
}

/** Kurulum ayarını yeniden çeker (ör. ayar ekranında kaydettikten sonra). */
export function refreshSetup(): Promise<void> {
  return getFromServer();
}

/** Ad, unvan, ekip görünen adları (rol → ad) ve proje kısayolları. */
export function useSetup(): SetupStatus {
  return useSyncExternalStore(
    subscriber,
    () => status,
    () => FIRST,
  );
}

/** Rolün görünen adı (ör. `calisan6` → ayardaki ad); ayarda yoksa varsayılan ad. */
export function roleName(setup: Pick<ClientSetupView, "ekip">, role: string): string {
  return (
    setup.ekip.adlar[role] ??
    setup.ekip.ekipDisiAdlar?.[role] ??
    defaultRoleName(role, activeLanguage())
  );
}
