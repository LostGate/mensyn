// Gündem'deki biten işin sonuç kartı (2026-12-05): iş defterindeki teslim bloğundan koordinatörün
// sonuc_goster kartıyla aynı biçimde öğe derlenir (başlık, açıklama, dosyalar, dal). Dosyalar teslim
// metnindeki mutlak yollardan ve proje deposuna göreli `deliverables\…` yollarından çıkar; klasör
// verilmişse içindeki dosyalar gelir. Her dosya sonuç kartının güvenli çözümünden geçer (sonuc-dosya.ts).
import { readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { resultFileType, type ChatItem, type CourseTask, type ResultItem } from "@workspace/shared";
import { resultFileResolve } from "@workspace/shared/sonuc-dosya";
import { placeResolve } from "@workspace/shared/yerlesim";

export type TaskResultCard = Extract<ChatItem, { kind: "sonuc" }>;

/** Kartta en çok bu kadar dosya (sonuc_goster aracıyla aynı sınır). */
export const RESULT_FILE_MAX = 12;
const CODE_FILE_MAX = 60;

export interface DeliveryParts {
  /** "Done:/Bitti:" satırının açıklaması (dosya bölümü atılmış). */
  summary: string | null;
  /** "Files:/Dosyalar:" bölümünün kelimeleri (virgül, noktalı virgül ve boşlukla ayrılmış; "x.md (§1)" → "x.md"). */
  files: string[];
}

const DONE = /^\s*(?:\[[^\]\n]+\]\s*)*(?:Bitti|Done):\s*/i;
const FILES = /(?:^|\s·\s)(?:Dosyalar|Files):\s*/i;
/** Sonraki "· Etiket:" bölümü (Kareler:, Evidence: …) dosya bölümünü bitirir. */
const NEXT_SEGMENT = /\s·\s[^\s·:]{2,24}:\s/;

/** Teslim bloğunu ayırır: açıklama ve dosya bölümü. */
export function parseDelivery(text: string): DeliveryParts {
  const lines = text.split(/\r?\n/);
  const done = lines.find((s) => DONE.test(s));
  const out: DeliveryParts = { summary: null, files: [] };
  if (done) {
    const body = done.replace(DONE, "");
    const f = FILES.exec(body);
    const summary = (f ? body.slice(0, f.index) : body).replace(/[*_`]/g, "").trim();
    out.summary = summary || null;
    // Dosya bölümü aynı satırda ya da kendi satırında ("Files: …").
    const own = f ? null : lines.find((s) => /^\s*(?:Dosyalar|Files):/i.test(s));
    const source = f ? body : own ? ` · ${own.trim()}` : null;
    const g = source ? FILES.exec(source) : null;
    if (source && g) {
      let rest = source.slice(g.index + g[0].length);
      const next = NEXT_SEGMENT.exec(rest);
      if (next) rest = rest.slice(0, next.index);
      out.files = rest
        .split(/[,;\s]+/)
        .map((s) => s.replace(/^[`(]+|[`).:]+$/g, ""))
        .filter(Boolean);
    }
  }
  return out;
}

/** Metindeki Windows mutlak yolları (boşluksuz); sondaki noktalama atılır. */
export function absolutePaths(text: string): string[] {
  const found = text.match(/[A-Za-z]:[\\/][^\s,;|"'`()<>*?]+/g) ?? [];
  return [...new Set(found.map((p) => p.replace(/[.:]+$/, "")))];
}

/** Metnin herhangi bir yerindeki göreli çıktı yolları (deliverables\…, data\temp\…). */
export function relativeOutputPaths(text: string): string[] {
  const found = text.matchAll(
    /(?:^|[\s(])((?:deliverables|teslim|data[\\/]temp)[\\/][^\s,;|"'`()<>*?]+)/gi,
  );
  return [...new Set([...found].map((m) => m[1]!.replace(/[.:]+$/, "")))];
}

/** Depoya göreli kod yolu mu (apps/web/x.ts, markdown.tsx, src\*.ts). */
const isCodePath = (s: string) =>
  !/\s/.test(s) && !isAbsolute(s) && /^[\w.@\-/\\*]+$/.test(s) && /[/\\]|\.\w{1,6}$/.test(s);

/** Proje deposunun klasörü (`system` → `<kök>\system`, diğerleri `<kök>\projects\<depo>`). */
export function repoFolder(root: string, repo: string | null): string | null {
  if (!repo || !/^[\w.-]+$/.test(repo)) return null;
  return repo === "system" ? placeResolve(root, "sistem") : placeResolve(root, "projeler", repo);
}

export interface ResultFs {
  /** Güvenli çözüm: izinli, gizli olmayan dosyanın gerçek yolu ya da null. */
  resolveFile: (path: string) => string | null;
  isDir: (path: string) => boolean;
  list: (dir: string) => string[];
  size: (path: string) => number;
}

export function nodeResultFs(root: string): ResultFs {
  return {
    resolveFile: (p) => resultFileResolve(p, root),
    isDir: (p) => {
      try {
        return statSync(p).isDirectory();
      } catch {
        return false;
      }
    },
    list: (d) => {
      try {
        return readdirSync(d).sort((a, b) => a.localeCompare(b));
      } catch {
        return [];
      }
    },
    size: (p) => statSync(p).size,
  };
}

/** Yolları kartın dosya öğelerine çevirir; klasörün (bir düzey) dosyaları açılır, tekrarlar atılır. */
export function resultFiles(
  paths: readonly string[],
  fs: ResultFs,
): Extract<ResultItem, { kind: "dosya" }>[] {
  const out: Extract<ResultItem, { kind: "dosya" }>[] = [];
  const seen = new Set<string>();
  const add = (p: string) => {
    if (out.length >= RESULT_FILE_MAX) return;
    const real = fs.resolveFile(p);
    if (!real || seen.has(real.toLowerCase())) return;
    seen.add(real.toLowerCase());
    const name = basename(real);
    out.push({
      kind: "dosya",
      path: real,
      name,
      size: fs.size(real),
      fileType: resultFileType(name),
    });
  };
  for (const p of paths) {
    if (fs.isDir(p)) {
      for (const name of fs.list(p)) if (!name.startsWith(".")) add(join(p, name));
    } else {
      add(p);
    }
  }
  return out;
}

/** Biten işin sonuç kartı. `root`: Workspace kökü. */
export function taskResultCard(
  task: CourseTask,
  root: string,
  fs: ResultFs = nodeResultFs(root),
): TaskResultCard {
  const text = task.result ?? "";
  const parts = parseDelivery(text);
  const repo = repoFolder(root, task.repo);
  // Göreli yollar: deliverables\… ve depodaki belge/görsel (arastirma/x.md) proje deposunda,
  // data\temp\… Workspace kökünde. Kod dosyaları yalnız dal özetinde listelenir.
  const relative: string[] = [];
  for (const s of [...relativeOutputPaths(text), ...parts.files]) {
    if (/^data[\\/]temp[\\/]/i.test(s)) relative.push(join(root, s));
    else if (repo && isCodePath(s) && !s.startsWith(".") && !s.includes("*")) {
      if (/^(?:deliverables|teslim)[\\/]/i.test(s) || resultFileType(basename(s)) !== "diger") {
        relative.push(join(repo, s));
      }
    }
  }
  const items: ResultItem[] = resultFiles([...absolutePaths(text), ...relative], fs);
  const code = parts.files.filter(
    (s) =>
      isCodePath(s) &&
      !/^(?:deliverables|teslim|data)[\\/]/i.test(s) &&
      resultFileType(basename(s)) === "diger",
  );
  if (task.repo && task.topic) {
    items.push({
      kind: "kod",
      branch: `${task.role}/${task.topic}`,
      repo: task.repo,
      files: code.slice(0, CODE_FILE_MAX),
    });
  }
  const at = task.deliveredAt ?? task.updatedAt;
  return {
    id: `is-${task.no}`,
    at: new Date(at).toISOString(),
    kind: "sonuc",
    title: task.title?.trim() || task.topic || `#${task.no}`,
    text:
      parts.summary ??
      text
        .split(/\r?\n/)
        .find((s) => s.trim())
        ?.trim() ??
      "",
    items,
  };
}
