// Beyin sayfasının sunucu bağlamı: beyin kökü, projeler, yedek klasörü ve profil (Ayarlar > Profil ile aynı dosya).
import { join } from "node:path";
import { teamPaths } from "@workspace/shared";
import type { BrainContext } from "@workspace/shared/brain-files";
import { placeResolve } from "@workspace/shared/yerlesim";
import { workspaceRoot } from "./settings-server";

export function brainContext(): BrainContext | null {
  const root = workspaceRoot();
  if (!root) return null;
  const p = teamPaths(root);
  return {
    brain: p.brain,
    projects: placeResolve(root, "projeler"),
    backupDir: join(placeResolve(root, "veri", "yedek"), "brain"),
    profile: p.profile,
  };
}

export const noStore = { "cache-control": "no-store" } as const;

/** `If-Match` başlığından sürüm (tırnak ve W/ atılır). */
export const ifMatchOf = (request: Request): string | null =>
  request.headers.get("if-match")?.replace(/^W\//, "").replace(/"/g, "") || null;
