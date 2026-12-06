// Dosya çıktıları: ajanlar Direktör'e verilecek dosyaları worktree'deki `.ciktilar/` klasörüne yazar
// (git'e girmez). Teslimde bu dosyalar kalıcı `veri/ciktilar/<görev>/` klasörüne kopyalanır ve
// arayüzde indirme bağlantısı olarak gösterilir. Belge araçları (`belge` komutu, pptxgenjs, docx,
// exceljs) ajan süreçlerine PATH ve NODE_PATH ile açılır.
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { plainPath } from "./plain-path";
import { cpSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { delimiter, dirname, join, relative } from "node:path";
import { repoRoot } from "./env";

export const OUTPUT_DIR = ".ciktilar";
export const OUTPUT_WORK_DIR = ".ciktilar-calisma";

export interface OutputFile {
  /** Görev klasörüne göre yol ("/" ile). */
  ad: string;
  boyut: number;
}

/** Teslim edilen dosyaların kalıcı kökü (veritabanının yanında). */
export function outputsRoot(dbPath: string): string {
  return dataPlaceResolve(dirname(dbPath), "ciktilar");
}

export function listFiles(dir: string): OutputFile[] {
  if (!existsSync(dir)) return [];
  const out: OutputFile[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        out.push({ ad: relative(dir, full).replace(/\\/g, "/"), boyut: statSync(full).size });
      }
    }
  };
  walk(dir);
  // Önce üst düzey dosyalar (asıl teslimler), sonra alt klasörler.
  const depth = (f: OutputFile) => f.ad.split("/").length;
  return out.sort((a, b) => depth(a) - depth(b) || a.ad.localeCompare(b.ad, "tr"));
}

/** Worktree'deki `.ciktilar/` içeriğini görevin kalıcı klasörüne kopyalar (önceki teslimin yerine). */
export function collectOutputs(worktreePath: string, root: string, taskId: string): OutputFile[] {
  const src = join(worktreePath, OUTPUT_DIR);
  const dest = join(root, taskId);
  const files = listFiles(src);
  rmSync(dest, { recursive: true, force: true });
  if (files.length === 0) return [];
  cpSync(src, dest, { recursive: true });
  return files;
}

/** Ajan süreçleri için: `belge`, `cad`, `eda`, `nazik`, `yazici` komutları PATH'te, belge kütüphaneleri NODE_PATH'te. */
export function documentToolEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const bins = [
    ...["belge", "cad", "eda", "nazik", "yazici"].map((p) => join(repoRoot, "packages", p, "bin")),
    join(repoRoot, "apps", "coordinator", "bin"), // kuyruk
  ];
  return {
    // Yinelenenler atılır: servis PATH'i uzunsa ajanların npm komutları cmd sınırına takılır.
    [pathKey]: plainPath([...bins, env[pathKey] ?? ""].filter(Boolean).join(delimiter)),
    NODE_PATH: join(repoRoot, "node_modules"),
  };
}
