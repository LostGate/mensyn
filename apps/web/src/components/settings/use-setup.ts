"use client";

// `/api/setup` istemci tarafı: Ayarlar sayfasının bölümleri aynı değeri paylaşır. Kayıttan sonra
// kenar çubuğu ve rol adları da güncellensin diye `useKurulum()` deposu yenilenir.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { SetupPatch, SetupView } from "@workspace/shared";
import { refreshSetup } from "@/lib/setup";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; setup: SetupView };

let state: State = { status: "loading" };
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const l of listeners) l();
}

function load(): Promise<void> {
  inFlight ??= fetch("/api/setup", { cache: "no-store" })
    .then((r) =>
      r.ok ? (r.json() as Promise<SetupView>) : Promise.reject(new Error(String(r.status))),
    )
    .then((setup) => set({ status: "ready", setup }))
    .catch(() => {
      if (state.status !== "ready") set({ status: "error" });
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Yamayı gönderir; başarılıysa yeni değeri yayar, başarısızsa hata fırlatır (alan eski değere döner). */
export async function patchSetup(patch: SetupPatch): Promise<SetupView> {
  const r = await fetch("/api/setup", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error(String(r.status));
  const setup = (await r.json()) as SetupView;
  set({ status: "ready", setup });
  void refreshSetup();
  return setup;
}

export function useSetup(): { state: State; reload: () => void } {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
  useEffect(() => {
    void load();
  }, []);
  const reload = useCallback(() => {
    set({ status: "loading" });
    void load();
  }, []);
  return { state: s, reload };
}
