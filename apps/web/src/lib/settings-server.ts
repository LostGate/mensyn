// Ayarlar sayfasının sunucu yardımcıları: Workspace kökü, profil dosyası ve yedek klasörü.
import { join } from "node:path";
import { activeSetup, teamPaths } from "@workspace/shared";
import { placeResolve } from "@workspace/shared/yerlesim";

/** Workspace kökü: `.env WORKSPACE_ROOT`, yoksa kurulumdaki kök; ikisi de yoksa null. */
export function workspaceRoot(): string | null {
  return process.env.WORKSPACE_ROOT || activeSetup().yollar.kok || null;
}

/** Profil dosyası ve yedeklerinin klasörü (`<veri>\backups\profile`). */
export function profileLocation(): { path: string; backupDir: string } | null {
  const root = workspaceRoot();
  if (!root) return null;
  return {
    path: teamPaths(root).profile,
    backupDir: join(placeResolve(root, "veri", "yedek"), "profile"),
  };
}
