"use client";

// Ekip etkinliği (koordinatörün yazdığı kayıt): kim çalışıyor, son adımlar, iş başlığı, bağlam.
// Canlı akış (SSE, /api/team/stream) değişikliği ~0,3 sn içinde getirir; yoklama yalnız yedek.
// Masaüstü kart ızgarası ve telefon ekip şeridi aynı kancayı kullanır.
import type { TeamContextDump } from "@workspace/db";
import { useEffect, useState } from "react";
import type { MemberActivity } from "@/lib/workshop/status";
import { keepTheSame } from "./keep-same";
import { isWorkerId } from "@workspace/shared";
import { refreshSetup } from "@/lib/setup";
import { setLeavingRoles } from "@/lib/team-roster";

const ACTIVITY_MS = 3000;
const FLOW_BACKUP_MS = 30_000;
const STALE_MS = 30_000;
/** Ekip listesi uyuşmazlığında kurulumun yeniden çekilme aralığı. */
const SETUP_REFRESH_MS = 10_000;
let lastSetupRefresh = 0;

export interface ContextIndicator {
  context?: number | null;
  contextLevel?: "normal" | "esik" | "uyari";
  /** Son model isteğinin kesin kullanımı ve varsa son /context dökümü (bağlam paneli). */
  contextDump?: TeamContextDump;
}

/** Koordinatörün yazdığı ekip etkinliği kaydı (/api/queue "team" ve /api/team/stream). */
interface TeamRecord {
  updated: string;
  members: Record<string, MemberActivity & ContextIndicator & { leaving?: boolean }>;
}

export function useTeamActivity(roles: readonly { id: string }[]) {
  const [members, setMembers] = useState<Record<string, MemberActivity | undefined>>({});
  // Oturum bağlamı (token) ve eşik seviyesi; terminal sunucusu ölçer (oturum-temizleme.ts).
  const [contexts, setContexts] = useState<Record<string, ContextIndicator>>({});

  // "Çalışıyor": koordinatörün yazdığı ekip etkinliği (transcript'teki süren tur). Ham terminal
  // çıktısı kullanılmaz; boştaki Claude Code da ekranı yeniden çizer ve durum satırı yazar.
  // Canlı akış (SSE, /api/team/stream) değişikliği ~0,3 sn içinde getirir; yoklama yalnız yedek.
  useEffect(() => {
    let alive = true;
    const apply = (team: TeamRecord | null) => {
      const fresh = team !== null && Date.now() - Date.parse(team.updated) < STALE_MS;
      if (!alive) return;
      // Ekipten çıkıp işi bitene dek açık kalan çalışanlar: kart listesi bunları da gösterir.
      if (fresh) {
        // Ekip başka pencereden/cihazdan değişti (kayıttaki çalışanlar listeyle uyuşmuyor): kurulum
        // yeniden çekilir, kartlar yeni ekibe uyar.
        const active = Object.entries(team!.members)
          .filter(([id, u]) => isWorkerId(id) && !u.leaving)
          .map(([id]) => id);
        const shown = roles.map((r) => r.id).filter(isWorkerId);
        const differs =
          active.some((id) => !shown.includes(id)) || shown.some((id) => !(id in team!.members));
        if (differs && Date.now() - lastSetupRefresh > SETUP_REFRESH_MS) {
          lastSetupRefresh = Date.now();
          void refreshSetup();
        }
      }
      if (fresh)
        setLeavingRoles(
          Object.entries(team!.members)
            .filter(([, u]) => u.leaving && u.open)
            .map(([id]) => id),
        );
      setMembers((prev) => {
        const next: Record<string, MemberActivity | undefined> = {};
        for (const r of roles) {
          const u = fresh ? team!.members[r.id] : undefined;
          next[r.id] = u && {
            open: u.open,
            running: u.running,
            // Kart son çıktı damgasını göstermez; her terminal parçasında değiştiği için state'e
            // koyulsa altı kart saniyede birkaç kez boşuna çizilirdi.
            lastOutput: null,
            action: u.action,
            ...(u.steps ? { steps: u.steps } : {}),
            ...(u.lastDelivery ? { lastDelivery: u.lastDelivery } : {}),
            ...(u.task ? { task: u.task } : {}),
            ...(u.turnStartedAt ? { turnStartedAt: u.turnStartedAt } : {}),
            ...(u.helpers ? { helpers: u.helpers } : {}),
            ...(u.fableHelpers ? { fableHelpers: u.fableHelpers } : {}),
            ...(u.waiting ? { waiting: u.waiting } : {}),
            ...(u.delivered ? { delivered: u.delivered } : {}),
            ...(u.openTask ? { openTask: u.openTask } : {}),
          };
        }
        return keepTheSame(prev, next);
      });
      setContexts((prev) => {
        const next: Record<string, ContextIndicator> = {};
        for (const r of roles) {
          const u = fresh ? team!.members[r.id] : undefined;
          next[r.id] = {
            context: u?.context ?? null,
            contextLevel: u?.contextLevel ?? "normal",
            ...(u?.contextDump ? { contextDump: u.contextDump } : {}),
          };
        }
        return keepTheSame(prev, next);
      });
    };
    const flow = typeof EventSource === "undefined" ? null : new EventSource("/api/team/stream");
    let lastLoading = 0;
    const load = async () => {
      if (document.hidden) return;
      if (flow?.readyState === EventSource.OPEN && Date.now() - lastLoading < FLOW_BACKUP_MS)
        return;
      lastLoading = Date.now();
      try {
        const res = await fetch("/api/queue", { cache: "no-store" });
        if (!res.ok) return;
        const { team } = (await res.json()) as { team: TeamRecord | null };
        apply(team);
      } catch {
        // bir sonraki yoklamada denenir
      }
    };
    void load();
    const timer = setInterval(load, ACTIVITY_MS);
    flow?.addEventListener("etkinlik", (e) => {
      try {
        apply(JSON.parse((e as MessageEvent<string>).data) as TeamRecord | null);
      } catch {
        // bozuk olay; yoklama telafi eder
      }
    });
    return () => {
      alive = false;
      clearInterval(timer);
      flow?.close();
    };
  }, [roles]);
  return { members: members, baglamlar: contexts };
}
