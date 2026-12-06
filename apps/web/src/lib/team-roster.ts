"use client";

// Canlı ekip listesi (arayüz): çalışan sayısı, adı ve modeli Ayarlar'dan değişir; sunucu çiziminin
// verdiği rol listesi sayfa yenilenmeden güncel kuruluma uydurulur. Ekipten çıkan ama işi bitene dek
// terminali açık kalan çalışanlar (`leaving`, ekip etkinliği kaydından) listenin sonunda kalır.
import { useEffect, useSyncExternalStore } from "react";
import {
  WORKER_MODEL_IDS,
  defaultRoleName,
  isWorkerId,
  modelLabel,
  workerIds,
  type ClientSetupView,
} from "@workspace/shared";

let leaving: readonly string[] = [];
const listeners = new Set<() => void>();
const EMPTY: readonly string[] = [];

/** Ekip etkinliği kaydı her geldiğinde çağrılır; liste değişmediyse hiçbir şey olmaz. */
export function setLeavingRoles(ids: readonly string[]): void {
  const next = [...ids].sort(byNumber);
  if (next.length === leaving.length && next.every((id, i) => id === leaving[i])) return;
  leaving = next;
  for (const l of listeners) l();
}

/** Ekip etkinliği kaydından çıkmakta olan çalışanlar (kayıt yoksa boş). */
export function leavingFromActivity(
  team: { members?: Record<string, { leaving?: boolean } | undefined> } | null | undefined,
): string[] {
  return Object.entries(team?.members ?? {})
    .filter(([, u]) => u?.leaving === true)
    .map(([id]) => id);
}

/**
 * Ekip kartlarının olmadığı sayfada (Ayarlar) çıkmakta olan çalışanları yoklar; kartların olduğu
 * sayfada aynı kaydı `useTeamActivity` besler.
 */
export function useLeavingPoll(everyMs = 3000): void {
  useEffect(() => {
    let on = true;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/queue", { cache: "no-store" });
        if (!res.ok || !on) return;
        setLeavingRoles(leavingFromActivity(((await res.json()) as { team: never }).team));
      } catch {
        // bir sonraki yoklamada denenir
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), everyMs);
    return () => {
      on = false;
      clearInterval(timer);
    };
  }, [everyMs]);
}

/** Ekipten çıkmış, işi bitene dek açık kalan çalışanlar. */
export function useLeavingRoles(): readonly string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => leaving,
    () => EMPTY,
  );
}

const number = (id: string): number => Number(/\d+$/.exec(id)?.[0] ?? 0);
const byNumber = (a: string, b: string): number => number(a) - number(b);

/** Çalışanın Ayarlar'daki modelinin görünen adı ("Opus 5.5"); eski sunucu göndermediyse boş. */
export function settingModelLabel(setup: Pick<ClientSetupView, "ekip">, role: string): string {
  const key = setup.ekip.modeller?.[role];
  return key ? modelLabel(WORKER_MODEL_IDS[key]) : "";
}

/**
 * Sunucunun verdiği rol listesini güncel kuruluma uydurur: çalışanlar `calisan1..n` (+ çıkmakta
 * olanlar), adlar ve (rol `model` taşıyorsa) model etiketi kurulumdan. Çalışan olmayan roller
 * (koordinatör) yerinde kalır. Kurulum yoksa liste olduğu gibi döner.
 */
export function liveRoles<T extends { id: string; label: string }>(
  roles: readonly T[],
  setup: Pick<ClientSetupView, "ekip"> | null,
  leavingIds: readonly string[] = EMPTY,
): T[] {
  if (!setup) return [...roles];
  const ids = workerIds(setup.ekip);
  for (const id of leavingIds) if (isWorkerId(id) && !ids.includes(id)) ids.push(id);
  const hasModel = roles.some((r) => "model" in r);
  const workers = ids.map((id) => {
    const base = roles.find((r) => r.id === id);
    const label =
      setup.ekip.adlar[id] ?? setup.ekip.ekipDisiAdlar?.[id] ?? base?.label ?? defaultRoleName(id);
    const model = settingModelLabel(setup, id);
    return {
      ...(base ?? { id }),
      label,
      ...(hasModel && (model || !base) ? { model } : {}),
    } as T;
  });
  return [...roles.filter((r) => !isWorkerId(r.id)), ...workers];
}
