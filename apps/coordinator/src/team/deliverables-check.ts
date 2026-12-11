// Teslim klasörü denetimi: `deliverables\` yalnız Yöneticiye verilen son dosyaları tutar (ortak kural
// "Files"). `task submit` işin başlangıcından beri bu klasöre düşen ara malzemeyi (referans, kaynak
// betik, kare, kanıt, ölçüm, log, ekran görüntüsü, eski sürüm) bulup uyarır; teslimi durdurmaz.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { placeResolve, projectPlaceResolve } from "@workspace/shared/yerlesim";

/** Adı ara malzeme olan klasörler (tam ad ya da `-referanslar`/`-references` soneki). */
const INTERMEDIATE_DIR =
  /^(referans(lar)?|references?|refs?|kaynak|src|source|kareler|frames?|png-dizisi|kanit|evidence|olcum|measurements?|onizleme|previews?|ekran|screenshots?|once|sonra|yan-yana|taslak|drafts?|tmp|temp|gecici|logs?|test|tests|eski|old|ses-ornekleri|__pycache__|node_modules)$|-(referanslar|references)$/i;
/** Çalışma notları: çıta tablosu, fark listesi, referans gerekçesi, teslim notu. */
const WORK_NOTE = /^(cita|diff|fark|neden|teslim|olcum|kontrol)\.(md|txt)$/i;
const WORK_EXT = /\.(log|tmp|bak|pyc|py|cjs|mjs|sh|map|blend1)$/i;
/** Uygulama ekran görüntüsü: pencere boyutu ya da önce/sonra adlı görsel (çıplak 1920 genişlikte dışa aktarım olabilir). */
const SCREENSHOT = /(^|[-_])(once|sonra|before|after|1366(x\d{3,4})?|1920x\d{3,4}|390)([-_.]|$)/i;
const IMAGE = /\.(png|jpe?g|webp)$/i;
const VERSIONED = /^(.*?)[-_ ]?v(\d+)[a-z]?(\.[^.]+)$/i;

export interface Finding {
  /** Teslim klasörüne göre yol ("/" ile). */
  path: string;
  reason: string;
}

/** Tek bir yolun (teslim klasörüne göre, "/" ile) ara malzeme nedeni; son teslimse null. */
export function intermediateReason(rel: string): string | null {
  const parts = rel.split("/").filter(Boolean);
  const name = parts.at(-1) ?? "";
  const dir = parts.slice(0, -1).find((p) => INTERMEDIATE_DIR.test(p));
  if (dir) return `in a "${dir}" folder`;
  if (WORK_NOTE.test(name)) return "work note";
  if (WORK_EXT.test(name)) return "source/log file";
  if (IMAGE.test(name) && SCREENSHOT.test(name.replace(IMAGE, ""))) return "screenshot";
  return null;
}

/** Aynı klasörde daha yüksek sürümü olan dosyalar (`rapor-v1.pdf` yanında `rapor-v2.pdf`). */
export function olderVersions(names: string[]): Set<string> {
  const best = new Map<string, number>();
  const parsed = names.map((n) => {
    const m = VERSIONED.exec(n);
    if (!m) return null;
    const key = `${m[1]!.toLowerCase()}${m[3]!.toLowerCase()}`;
    const v = Number(m[2]);
    best.set(key, Math.max(best.get(key) ?? 0, v));
    return { n, key, v };
  });
  return new Set(parsed.filter((p) => p && p.v < best.get(p.key)!).map((p) => p!.n));
}

const MAX_FILES = 5_000;

/** `dir` altında `since` (ms) sonrası değişen dosyalardan ara malzeme olanlar. Gizli öğeler atlanır. */
export function scanDeliverables(dir: string, since: number): Finding[] {
  const out: Finding[] = [];
  if (!existsSync(dir)) return out;
  let seen = 0;
  const walk = (d: string, rel: string) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    const old = olderVersions(files);
    for (const e of entries) {
      if (e.name.startsWith(".") || seen >= MAX_FILES) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      const full = join(d, e.name);
      if (e.isDirectory()) {
        walk(full, path);
        continue;
      }
      if (!e.isFile()) continue;
      seen++;
      let mtime: number;
      try {
        mtime = statSync(full).mtimeMs;
      } catch {
        continue;
      }
      if (mtime < since) continue;
      const reason = intermediateReason(path) ?? (old.has(e.name) ? "older version" : null);
      if (reason) out.push({ path, reason });
    }
  };
  walk(dir, "");
  return out;
}

/** İşin teslim klasörü: `workspace` projesi → `<kök>\system`, diğerleri `<kök>\projects\<ad>`. */
export function taskDeliverablesDir(
  root: string,
  project: string | null,
  repo: string | null,
): string | null {
  const repoPath = taskRepoPath(root, project, repo);
  return repoPath ? projectPlaceResolve(repoPath, "teslim", { kok: root }) : null;
}

/** İşin deposu: workspace/system → sistem, proje → projeler\<ad>; yoksa ya da bilinmiyorsa null. */
export function taskRepoPath(
  root: string,
  project: string | null,
  repo: string | null,
): string | null {
  const path =
    project === "workspace" || repo === "system"
      ? placeResolve(root, "sistem")
      : project && /^[a-z0-9][a-z0-9._-]*$/i.test(project)
        ? join(placeResolve(root, "projeler"), project)
        : null;
  return path && existsSync(path) ? path : null;
}

const SHOWN = 8;

/** Uyarı metni (bulgu yoksa null). */
export function warningText(findings: Finding[], dir: string): string | null {
  if (!findings.length) return null;
  const lines = findings.slice(0, SHOWN).map((f) => `  - ${f.path} (${f.reason})`);
  if (findings.length > SHOWN) lines.push(`  … and ${findings.length - SHOWN} more`);
  return [
    `Warning: ${findings.length} intermediate item(s) in ${dir}:`,
    ...lines,
    "deliverables\\ holds only the final files. Move these to data\\temp\\<topic>\\ (a source worth keeping to data\\archive\\<topic>\\), then send.",
  ].join("\n");
}
