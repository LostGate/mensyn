"use client";

// Model etiketi (kullanıcı, 2026-11-24): koordinatör ve çalışanın hangi modelde çalıştığı, adın
// yanında ince, tek renk meta yazı ("Fable 5.2"). Karo/çerçeve yok; renk çağıran bağlamdan
// (kartta terminal soluk tonu, açık zeminde ikincil yazı). Veri oturumun gerçek modelinden gelir,
// değişince anında güncellenir (lib/ekip-modelleri.ts, tek paylaşılan canlı akış).
import { useSyncExternalStore } from "react";
import {
  subscriber,
  instantModels,
  modelDisplayName,
  modelKey,
  serverModels,
  defaultModel,
} from "@/lib/team-models";
import { cn } from "@/lib/utils";
import { WORKER_MODEL_IDS } from "@workspace/shared";
import { useVisibleSetup } from "@/components/first-setup";

export function useModel(role: string, project?: string | null): string | undefined {
  const models = useSyncExternalStore(subscriber, instantModels, serverModels);
  const key = modelKey(role, project);
  // Kayıt yoksa Ayarlar'daki güncel model (derleme anındaki kurulum bayat olabilir).
  const setting = useVisibleSetup()?.ekip.modeller?.[role];
  return models[key] ?? (setting ? WORKER_MODEL_IDS[setting] : defaultModel(key));
}

export function ModelLabel({
  rol: role,
  proje: project,
  className,
}: {
  /** Çalışan kimliği (calisan1…) ya da "koordinator". */
  rol: string;
  /** Koordinatör için oturumun projesi (slug); yoksa genel. */
  proje?: string | null;
  className?: string;
}) {
  const name = modelDisplayName(useModel(role, project));
  if (!name) return null;
  return (
    <span
      data-model-etiketi={name}
      title={`Model: ${name}`}
      className={cn(
        "shrink-0 text-[11px] leading-none font-normal tracking-normal whitespace-nowrap tabular-nums",
        className ?? "text-subtle-foreground",
      )}
    >
      {name}
    </span>
  );
}
