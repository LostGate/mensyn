"use client";
// Karşılama akışının sunucu bağlantısı: GET/PUT /api/setup (kısmi yama) ve GET/PUT /api/profile
// (ETag + If-Match; arada değişmişse 409, üzerine yazılmaz).

export interface SetupData {
  ownerName: string;
  /** Boş metin = ownerName kullanılır. */
  addressAs: string;
  language: "en" | "tr";
  teamNames: Record<string, string>;
  usageGoals: string[];
  onboardingDone: boolean;
  title: string;
}

export type SetupPatch = Partial<Omit<SetupData, "title">>;

/** Ayarlar'dan "yeniden başlat": adreste bu sorgu varsa akış açılır. */
export const RESTART_PARAM = "onboarding";

export class ProfileConflictError extends Error {
  constructor() {
    super("profile changed elsewhere");
  }
}

export async function loadSetup(): Promise<SetupData | null> {
  try {
    const res = await fetch("/api/setup", { cache: "no-store" });
    return res.ok ? ((await res.json()) as SetupData) : null;
  } catch {
    return null;
  }
}

export async function patchSetup(patch: SetupPatch): Promise<SetupData> {
  const res = await fetch("/api/setup", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`setup ${res.status}`);
  return (await res.json()) as SetupData;
}

export interface ProfileData {
  markdown: string;
  etag: string | null;
}

export async function loadProfile(): Promise<ProfileData> {
  try {
    const res = await fetch("/api/profile", { cache: "no-store" });
    if (!res.ok) return { markdown: "", etag: null };
    const v = (await res.json()) as { markdown?: unknown };
    return {
      markdown: typeof v.markdown === "string" ? v.markdown : "",
      etag: res.headers.get("etag"),
    };
  } catch {
    return { markdown: "", etag: null };
  }
}

export async function saveProfile(markdown: string, etag: string | null): Promise<void> {
  const res = await fetch("/api/profile", {
    method: "PUT",
    headers: { "content-type": "application/json", ...(etag ? { "if-match": etag } : {}) },
    body: JSON.stringify({ markdown }),
  });
  if (res.status === 409) throw new ProfileConflictError();
  if (!res.ok) throw new Error(`profile ${res.status}`);
}

/** Akışı yeniden başlatır (Ayarlar düğmesi için): durum "kurulmadi" yazılır, sayfa akışla açılır. */
export async function restartOnboarding(): Promise<void> {
  await patchSetup({ onboardingDone: false }).catch(() => undefined);
  const url = new URL(window.location.href);
  url.searchParams.set(RESTART_PARAM, "1");
  window.location.assign(url.toString());
}
