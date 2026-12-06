// Onaylanan teslimdeki CAD dosyalarını projenin CAD klasörüne yazar (Direktör kararı, 2026-09-27).
// Yalnızca git'in yok saydığı hedefe yazılır: ana çalışma ağacı temiz kalır, dosyalar büyük dosya
// yedeğine girer. Aynı adlı eski dosya önce `depo/_onceki/<tarih>/<proje>/…` altına kopyalanır.
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { promisify } from "node:util";
import { backupRoot } from "./backup";

const run = promisify(execFile);

export const CAD_EXTENSIONS = new Set([
  ".sldprt",
  ".sldasm",
  ".slddrw",
  ".step",
  ".stp",
  ".stl",
  ".3mf",
  ".blend",
  ".x_t",
  ".igs",
  ".iges",
]);

/** Projede CAD dosyalarının durduğu klasör (ilk bulunan); yoksa null. */
export const CAD_DIR_CANDIDATES = ["donanim/mekanik/cad", "cad"];

async function isIgnored(repo: string, rel: string): Promise<boolean> {
  try {
    await run("git", ["check-ignore", "-q", rel], { cwd: repo, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export interface CadCopyResult {
  targetDir: string | null;
  copied: string[];
  skipped: string[];
}

export async function copyApprovedCad(
  repo: string,
  projectSlug: string,
  outputsDir: string,
  workspaceRoot: string,
  now = new Date(),
): Promise<CadCopyResult> {
  const result: CadCopyResult = { targetDir: null, copied: [], skipped: [] };
  if (!existsSync(outputsDir)) return result;
  const files = readdirSync(outputsDir).filter((f) => CAD_EXTENSIONS.has(extname(f).toLowerCase()));
  if (files.length === 0) return result;
  const dir = CAD_DIR_CANDIDATES.find((d) => existsSync(join(repo, d)));
  if (!dir) {
    result.skipped.push(...files.map((f) => `${f} (no CAD folder in the project)`));
    return result;
  }
  result.targetDir = dir;
  for (const f of files) {
    const rel = `${dir}/${f}`;
    if (!(await isIgnored(repo, rel))) {
      result.skipped.push(`${f} (hedef git'te izleniyor)`);
      continue;
    }
    const target = join(repo, ...rel.split("/"));
    if (existsSync(target)) {
      const old = join(
        backupRoot(workspaceRoot),
        "_onceki",
        now.toISOString().slice(0, 10),
        projectSlug,
        ...rel.split("/"),
      );
      mkdirSync(dirname(old), { recursive: true });
      copyFileSync(target, old);
    }
    copyFileSync(join(outputsDir, f), target);
    result.copied.push(rel);
  }
  return result;
}
