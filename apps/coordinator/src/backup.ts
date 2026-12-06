// Büyük dosya yedeği (Direktör kararı, 2026-09-27): projelerin git dışında tuttuğu dosyalar
// (SolidWorks, STL, Blender, render…) GitHub'a gitmez. Günde bir kez `<kök>/depo/<proje>/` altına
// kopyalanır. Değişen dosyanın eski kopyası `depo/_onceki/<tarih>/` altına taşınır (30 gün),
// kaynakta silinen dosya yedekte kalır. Önbellekler, bağımlılık klasörleri ve gizli dosyalar hariç.
// Not: aynı diskte durur; disk arızasına karşı koruma değildir.
import { execFile } from "node:child_process";
import { placeResolve } from "@workspace/shared/yerlesim";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { ne } from "drizzle-orm";
import { projects, type Db, readSetting, writeSetting } from "@workspace/db";
import { BACKUP_STATE_KEY } from "@workspace/shared";

const run = promisify(execFile);

/** Yedek klasörünün eski adı; yeni düzende `backup` (çözümleyici seçer). */
export const BACKUP_DIR_NAME = "depo";

/** `<kök>\backup` (eski düzende `<kök>\depo`). */
export const backupDir = (workspaceRoot: string): string =>
  placeResolve(workspaceRoot, BACKUP_DIR_NAME);
export const BACKUP_INTERVAL_MS = 24 * 3_600_000;
export const BACKUP_KEEP_DAYS = 30;
const PREVIOUS = "_onceki";

const SKIP_DIRS = new Set([
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".ruff_cache",
  ".mypy_cache",
  ".next",
  ".turbo",
  ".cache",
  "dist",
  "build",
  ".history",
  ".mcp-backups",
  ".ciktilar-calisma",
]);
const SKIP_FILE =
  /^\.env(\..+)?$|\.(pyc|log|tmp)$|^fp-info-cache$|^_autosave-|\.(pem|key|pfx|p12)$|~\$/i;

export interface BackupState {
  at: string;
  files: number;
  bytes: number;
  copied: number;
  errors: string[];
}

export function backupRoot(workspaceRoot: string): string {
  return backupDir(workspaceRoot);
}

/** Yedeklenecek mi? (göreli yol, "/" ayraçlı) */
export function shouldBackup(rel: string): boolean {
  const parts = rel.split("/");
  const name = parts.at(-1) ?? "";
  if (parts.slice(0, -1).some((p) => SKIP_DIRS.has(p) || p.endsWith("-backups"))) return false;
  return !SKIP_FILE.test(name);
}

/** Git'in yok saydığı dosyalar (depo köküne göre). */
async function ignoredFiles(repo: string): Promise<string[]> {
  const { stdout } = await run(
    "git",
    ["ls-files", "--others", "--ignored", "--exclude-standard", "-z"],
    { cwd: repo, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  return stdout.split("\0").filter(Boolean);
}

function stamp(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Tek projeyi yedekler; kopyalanan dosya sayısı ve toplam boyut. */
export async function backupProject(
  repo: string,
  dest: string,
  previousRoot: string,
  now = new Date(),
): Promise<{ files: number; bytes: number; copied: number }> {
  let files = 0;
  let bytes = 0;
  let copied = 0;
  for (const rel of await ignoredFiles(repo)) {
    if (!shouldBackup(rel)) continue;
    const src = join(repo, ...rel.split("/"));
    let s;
    try {
      s = statSync(src);
    } catch {
      continue;
    }
    if (!s.isFile()) continue;
    files++;
    bytes += s.size;
    const target = join(dest, ...rel.split("/"));
    if (existsSync(target)) {
      const t = statSync(target);
      if (t.size === s.size && Math.abs(t.mtimeMs - s.mtimeMs) < 2000) continue;
      const old = join(previousRoot, stamp(now), relative(dirname(previousRoot), target));
      mkdirSync(dirname(old), { recursive: true });
      renameSync(target, old);
    }
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(src, target);
    copied++;
  }
  return { files, bytes, copied };
}

/** `_onceki` altında saklama süresini aşan günleri siler. */
export function pruneOld(previousRoot: string, now = new Date()): void {
  if (!existsSync(previousRoot)) return;
  const limit = now.getTime() - BACKUP_KEEP_DAYS * 86_400_000;
  for (const day of readdirSync(previousRoot)) {
    const t = Date.parse(`${day}T00:00:00Z`);
    if (Number.isFinite(t) && t < limit)
      rmSync(join(previousRoot, day), { recursive: true, force: true });
  }
}

export function readBackupState(db: Db): BackupState | null {
  const raw = readSetting(db, BACKUP_STATE_KEY);
  try {
    return raw ? (JSON.parse(raw) as BackupState) : null;
  } catch {
    return null;
  }
}

/** Zamanı geldiyse (24 saatte bir) tüm açık projeleri yedekler. Asla fırlatmaz. */
export async function backupIfDue(
  db: Db,
  workspaceRoot: string,
  now = new Date(),
): Promise<BackupState | null> {
  const last = readBackupState(db);
  if (last && now.getTime() - Date.parse(last.at) < BACKUP_INTERVAL_MS) return null;
  const root = backupRoot(workspaceRoot);
  const previousRoot = join(root, PREVIOUS);
  const state: BackupState = { at: now.toISOString(), files: 0, bytes: 0, copied: 0, errors: [] };
  for (const p of db.select().from(projects).where(ne(projects.category, "kapali")).all()) {
    if (!existsSync(p.repoPath)) continue;
    try {
      const r = await backupProject(p.repoPath, join(root, p.slug), previousRoot, now);
      state.files += r.files;
      state.bytes += r.bytes;
      state.copied += r.copied;
    } catch (error) {
      state.errors.push(`${p.slug}: ${String(error).slice(0, 200)}`);
    }
  }
  try {
    pruneOld(previousRoot, now);
  } catch (error) {
    state.errors.push(`cleanup: ${String(error).slice(0, 200)}`);
  }
  const value = JSON.stringify(state);
  writeSetting(db, BACKUP_STATE_KEY, value);
  return state;
}
