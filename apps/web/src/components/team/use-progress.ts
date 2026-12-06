"use client";
// Ekip kartlarının iş gidişatı (adım x/y, şu anki adım): /api/team/progress tek yoklamayla okunur ve
// rol → iş olarak dağıtılır. İş sürerken 3 sn, yokken 8 sn; sekme arkadayken yoklanmaz.
import type { TaskCourse } from "@workspace/shared";
import { useEffect, useState } from "react";
import { roleTasks } from "@/lib/team-card";

const LIVE_MS = 3000;
const IDLE_MS = 8000;

export function useProgress(active: boolean): Record<string, TaskCourse> {
  const [tasks, setTasks] = useState<Record<string, TaskCourse>>({});
  const hasOngoing = Object.values(tasks).some((i) => !i.done);
  useEffect(() => {
    if (!active) return;
    let cancel = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/team/progress", { cache: "no-store" });
        if (!res.ok) return;
        const v = (await res.json()) as { gidisat?: { isler?: TaskCourse[] } };
        const newValue = roleTasks(v.gidisat?.isler ?? []);
        // Değişmediyse aynı nesne kalır: kartlar boşuna yeniden çizilmez.
        if (!cancel)
          setTasks((old) => (JSON.stringify(old) === JSON.stringify(newValue) ? old : newValue));
      } catch {
        // Sunucu yeniden başlıyor olabilir: son bilinen kalır.
      }
    };
    void load();
    const id = window.setInterval(() => void load(), hasOngoing ? LIVE_MS : IDLE_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      cancel = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", load);
    };
  }, [active, hasOngoing]);
  return tasks;
}
