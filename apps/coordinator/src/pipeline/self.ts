// Workspace'in kendi deposu (PLAN bölüm 10): koordinatörün çalıştığı depo bir proje olarak
// eklendiğinde ona özel korumalar uygulanır (kritik onay, deneme ortamı, güvenli güncelleme).
import { resolve } from "node:path";
import type { Project } from "@workspace/db";
import { repoRoot } from "../env";

export function isSelfProject(
  project: Pick<Project, "repoPath">,
  selfRoot: string = repoRoot,
): boolean {
  const a = resolve(project.repoPath)
    .replace(/[\\/]+$/, "")
    .toLowerCase();
  const b = resolve(selfRoot)
    .replace(/[\\/]+$/, "")
    .toLowerCase();
  return a === b;
}
