// Workspace'in kendi güncellemesini başlatır (PLAN bölüm 10). Güncelleme, koordinatörü de yeniden
// başlatacağı için bağımsız bir süreçte (scripts/update.ps1) yürür; koordinatör ağacının dışında
// ve penceresiz kalması için ayri-surec.ts ile başlatılır.
import { startSeparate } from "../detached-process";
import { resolve } from "node:path";
import { type Db, writeSetting } from "@workspace/db";
import { repoRoot } from "../env";
import { UPDATE_RECORD_KEY } from "@workspace/shared";

export function recordUpdate(db: Db, status: string, message: string, commit: string | null): void {
  const value = JSON.stringify({
    status,
    commit,
    message,
    time: new Date().toISOString(),
  });
  writeSetting(db, UPDATE_RECORD_KEY, value);
}

export function scheduleSelfUpdate(previousHead: string): void {
  const script = resolve(repoRoot, "scripts", "update.ps1");
  if (process.platform !== "win32") return; // Aşama 1: yalnızca Windows masaüstü
  startSeparate(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      script,
      "-Onceki",
      previousHead,
    ],
    { cwd: repoRoot },
  );
}
