// Günlük teslim arşivi (teslim-arsivi.ts): taslak temizliğiyle aynı günlük tikte çalışır.
// Ayar kapalıyken (ilk kurulum) yalnız kuru çalıştırma listesi günlüğe yazılır.
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { dirname } from "node:path";
import { archiveRun } from "@workspace/shared/teslim-arsivi";
import { deliveryRoots } from "@workspace/shared/teslimler";

export function runSubmitArchive(
  dbPath: string,
  workspaceRoot: string,
  projects: { slug: string; name: string; repoPath: string; accentColor?: string | null }[],
  protectedValue: string[],
) {
  const data = dirname(dbPath);
  const roots = deliveryRoots(workspaceRoot, projects, dataPlaceResolve(data, "ciktilar"));
  return archiveRun(
    { workspaceRoot, veri: data, roots, icerikKaydi: dataPlaceResolve(data, "teslim-kaydi.json") },
    { korunan: protectedValue },
  );
}
