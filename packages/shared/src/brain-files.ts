// Beyin sayfası (2026-12-05): bilgi deposundaki (veri\beyin) metin dosyalarını listeler, okur, yerinde yazar,
// her kayıtta yedek alır ve ilgili git deposuna yalnız o dosyayı commit'ler. Yalnız node.
// - Kimlik dosyaları veri\ ile sabit bağlantı (aynı dosya): yeniden adlandırarak yazmak bağlantıyı koparır,
//   bu yüzden her yazım yerinde (truncate + write). Geri alma da `git checkout` değil, içerik yazımıdır.
// - Proje hafızaları beyinde junction: yazım junction üzerinden projenin kendi deposuna gider, commit orada.
// - Referanslar git'te değil: geçmiş ve geri al yedek kopyalardan.
// Silme ve yeni dosya yok; yalnız var olan dosyanın içeriği değişir.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, isAbsolute, join, relative, sep } from "node:path";
import { validateProfile } from "./profile-file";
import { hasControlChars } from "./setup-view";

export type BrainCategory =
  | "identity"
  | "rules"
  | "playbooks"
  | "lessons"
  | "projects"
  | "references"
  | "sources"
  | "general";

/** Ağaçtaki sıra. */
export const BRAIN_CATEGORIES: BrainCategory[] = [
  "identity",
  "rules",
  "playbooks",
  "lessons",
  "projects",
  "references",
  "sources",
  "general",
];

export interface BrainContext {
  /** Beyin kökü (veri\beyin ya da data\knowledge). */
  brain: string;
  /** Projelerin kökü; `projects/<ad>` junction'ı `<projeler>\<ad>\.memory`'yi gösterir. */
  projects: string;
  /** Kayıt öncesi kopyaların klasörü (veri\yedek\beyin). */
  backupDir: string;
  /** Profil dosyası (Ayarlar > Profil ile aynı dosya); bu dosyaya profil doğrulaması uygulanır. */
  profile?: string | undefined;
}

export interface BrainFileEntry {
  /** Beyin köküne göre yol, `/` ayraçlı (ör. `lessons/always-turkish.md`). */
  id: string;
  category: BrainCategory;
  /** Kategori içindeki klasör yolu (ör. `robot-projesi`, `ui/sweepdynamics`); kökteyse boş. */
  folder: string;
  name: string;
  /** İlk `# ` başlığı ya da frontmatter `name`; yoksa dosya adı. */
  title: string;
  mtime: number;
  size: number;
}

export type HistoryKind = "git" | "backup";

export interface BrainFile {
  id: string;
  category: BrainCategory;
  markdown: string;
  version: string;
  mtime: number;
  /** Geçmişin kaynağı: git deposu ya da yedek kopyalar (referanslar). */
  history: HistoryKind;
  editable: boolean;
}

export interface HistoryEntry {
  rev: string;
  short: string;
  date: string;
  message: string;
  author: string;
}

export interface SearchHit {
  id: string;
  category: BrainCategory;
  folder: string;
  title: string;
  /** Eşleşme dosya adında/başlıkta mı. */
  inName: boolean;
  snippet: string;
  /** Parçadaki [baş, son) vurgu aralıkları. */
  marks: [number, number][];
  score: number;
}

export type WriteError =
  | "not-found"
  | "not-editable"
  | "invalid"
  | "empty"
  | "too-large"
  | "control-chars"
  | "bad-json"
  | "profile"
  | "conflict"
  | "no-version";

export type WriteResult =
  | {
      ok: true;
      version: string;
      markdown: string;
      changed: boolean;
      /** Oluşan commit (`kısa-hash`); yedekten geçmişte null. */
      commit: string | null;
      /** Dosya yazıldı ama commit edilemedi (ör. depo kilitli): kullanıcıya gösterilir. */
      warning?: string;
    }
  | {
      ok: false;
      error: WriteError;
      detail?: string;
      current?: { markdown: string; version: string };
    };

const TEXT_EXT = new Set([".md", ".txt", ".json"]);
export const BRAIN_FILE_MAX_BYTES = 1024 * 1024;
/** Dosya başına tutulan yedek sayısı. */
export const BRAIN_BACKUP_LIMIT = 30;
const MAX_DEPTH = 6;

/** Disk adı → kategori (eski Türkçe ve yeni İngilizce düzen). */
const TOP: Record<string, BrainCategory> = {
  identity: "identity",
  kimlik: "identity",
  rules: "rules",
  kurallar: "rules",
  lessons: "lessons",
  dersler: "lessons",
  projects: "projects",
  projeler: "projects",
  references: "references",
  referanslar: "references",
  sources: "sources",
  kaynaklar: "sources",
};
const PLAYBOOK_DIRS = new Set(["playbooks", "is-turleri"]);

export const brainVersion = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);

const stripBom = (s: string): string => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
const slash = (p: string): string => p.split(sep).join("/");

function categorize(parts: string[]): BrainCategory {
  if (parts.length === 1) return "general";
  const top = TOP[parts[0]!.toLowerCase()] ?? "general";
  if (top === "rules" && parts.length > 2 && PLAYBOOK_DIRS.has(parts[1]!.toLowerCase()))
    return "playbooks";
  return top;
}

/** Kategori içindeki klasör (kategori klasörü ve dosya adı hariç). */
function folderOf(parts: string[], category: BrainCategory): string {
  if (category === "general") return parts.slice(0, -1).join("/");
  const skip = category === "playbooks" ? 2 : 1;
  return parts.slice(skip, -1).join("/");
}

const clean = (s: string): string => s.replace(/[*`]/g, "").trim();

/** Başlık adayları: ilk `# ` başlığı ve frontmatter `name`. */
function headingOf(text: string): { heading?: string; fmName?: string } {
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  const fmName = fm ? /^name:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]!)?.[1] : undefined;
  const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(fm ? text.slice(fm[0].length) : text)?.[1];
  return {
    ...(heading ? { heading: clean(heading) } : {}),
    ...(fmName ? { fmName: clean(fmName) } : {}),
  };
}

/** `hep-turkce` → `Hep turkce` (son çare). */
function humanize(slug: string): string {
  const s = slug
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);
}

const INDEX_FILES = ["MEMORY.md", "INDEX.md", "README.md"];

/** Klasördeki dizin dosyasının `[Başlık](dosya.md)` bağlantıları: dosya adı → başlık. */
function indexLabels(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of INDEX_FILES) {
    const p = join(dir, f);
    if (!existsSync(p)) continue;
    try {
      const text = readFileSync(p, "utf8").slice(0, 200_000);
      for (const m of text.matchAll(/\[([^\]\n]{2,120})\]\(([^)\s/\\]+\.md)\)/g)) {
        const key = m[2]!.toLowerCase();
        if (!out.has(key)) out.set(key, clean(m[1]!));
      }
    } catch {
      // okunamadı
    }
  }
  return out;
}

const readText = (p: string): string => stripBom(readFileSync(p, "utf8"));

/** Beyindeki tüm metin dosyaları (junction'lar izlenir; nokta ile başlayan klasörler atlanır). */
export function listBrainFiles(ctx: BrainContext): BrainFileEntry[] {
  const out: BrainFileEntry[] = [];
  const walk = (dir: string, parts: string[]) => {
    if (parts.length > MAX_DEPTH) return;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return; // ölü junction
    }
    let labels: Map<string, string> | undefined;
    for (const n of names.sort((a, b) => a.localeCompare(b, "tr"))) {
      if (n.startsWith(".") || n === "node_modules") continue;
      const p = join(dir, n);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      const next = [...parts, n];
      if (st.isDirectory()) walk(p, next);
      else if (st.isFile() && TEXT_EXT.has(extname(n).toLowerCase())) {
        const category = categorize(next);
        let h: { heading?: string; fmName?: string } = {};
        if (st.size <= BRAIN_FILE_MAX_BYTES) {
          try {
            h = headingOf(readText(p).slice(0, 4000).replace(/\r\n/g, "\n"));
          } catch {
            // okunamadı: dosya adı kalır
          }
        }
        // Başlık: `# ` başlığı > klasör dizinindeki bağlantı etiketi > frontmatter adı > dosya adı.
        const title =
          h.heading ??
          (labels ??= indexLabels(dir)).get(n.toLowerCase()) ??
          humanize(h.fmName ?? n);
        out.push({
          id: next.join("/"),
          category,
          folder: folderOf(next, category),
          name: n,
          title,
          mtime: st.mtimeMs,
          size: st.size,
        });
      }
    }
  };
  walk(ctx.brain, []);
  return out;
}

interface Located {
  id: string;
  category: BrainCategory;
  /** Beyin içindeki yol (junction üzerinden). */
  path: string;
  /** Gerçek yol (junction çözülmüş). */
  real: string;
  /** Commit'in yapılacağı depo ve depodaki göreli yol; referanslarda null. */
  repo: { dir: string; rel: string } | null;
}

const isInside = (child: string, parent: string): boolean => {
  const r = relative(parent.toLowerCase(), child.toLowerCase());
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
};

/**
 * Kimliği doğrular ve dosyayı bulur: `..`, mutlak yol, desteklenmeyen uzantı, nokta klasörleri ve
 * beynin dışına (proje hafızası dışında) çıkan yollar reddedilir. Dosya yoksa null.
 */
export function locate(ctx: BrainContext, id: unknown): Located | null {
  if (typeof id !== "string" || !id || id.length > 400) return null;
  if (id.includes("\\") || id.includes("\0") || id.startsWith("/") || /^[a-z]:/i.test(id))
    return null;
  const parts = id.split("/");
  if (parts.some((s) => !s || s === "." || s === ".." || s.startsWith("."))) return null;
  if (!TEXT_EXT.has(extname(id).toLowerCase())) return null;
  const path = join(ctx.brain, ...parts);
  if (!existsSync(path)) return null;
  let real: string;
  try {
    real = realpathSync.native(path);
    if (!statSync(real).isFile()) return null;
  } catch {
    return null;
  }
  const category = categorize(parts);
  const brainReal = realpathSync.native(ctx.brain);
  if (category === "projects") {
    if (parts.length < 3) return null;
    const repoDir = join(ctx.projects, parts[1]!);
    let repoReal: string;
    try {
      repoReal = realpathSync.native(repoDir);
    } catch {
      return null;
    }
    if (!isInside(real, repoReal)) return null;
    return {
      id,
      category,
      path,
      real,
      repo: { dir: repoReal, rel: slash(relative(repoReal, real)) },
    };
  }
  if (category === "references") {
    // Referans klasörü beyin dışında (junction); yalnız oraya çıkan yol geçerli.
    const refRoot = join(ctx.brain, parts[0]!);
    let refReal: string;
    try {
      refReal = realpathSync.native(refRoot);
    } catch {
      return null;
    }
    if (!isInside(real, refReal)) return null;
    return { id, category, path, real, repo: null };
  }
  if (!isInside(real, brainReal)) {
    // Sabit bağlantılı kimlik dosyası gerçek yolu beyin içindedir; başka bir yere çıkan yol reddedilir.
    return null;
  }
  return {
    id,
    category,
    path,
    real,
    repo: { dir: brainReal, rel: slash(relative(brainReal, real)) },
  };
}

function git(dir: string, args: string[], input?: string): string {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
    stdio: ["pipe", "pipe", "pipe"],
  });
}

const sameFile = (a: string, b: string): boolean => {
  try {
    const x = statSync(a, { bigint: true });
    const y = statSync(b, { bigint: true });
    return x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false;
  }
};

const isProfile = (ctx: BrainContext, l: Located): boolean =>
  !!ctx.profile &&
  (sameFile(l.real, ctx.profile) ||
    (l.category === "identity" && basename(l.real) === basename(ctx.profile)));

export function readBrainFile(ctx: BrainContext, id: unknown): BrainFile | null {
  const l = locate(ctx, id);
  if (!l) return null;
  const st = statSync(l.real);
  const markdown = st.size > BRAIN_FILE_MAX_BYTES ? "" : readText(l.real);
  return {
    id: l.id,
    category: l.category,
    markdown,
    version: brainVersion(markdown),
    mtime: st.mtimeMs,
    history: l.repo ? "git" : "backup",
    editable: st.size <= BRAIN_FILE_MAX_BYTES,
  };
}

/** Yedek dosya adı öneki: kimlik yolundaki ayraçlar `__`. */
const backupPrefix = (id: string): string => `${id.replace(/\//g, "__")}~`;
const stamp = (d: Date): string => d.toISOString().replace(/[:.]/g, "-");

function backup(ctx: BrainContext, l: Located, now: Date): string {
  mkdirSync(ctx.backupDir, { recursive: true });
  const prefix = backupPrefix(l.id);
  const to = join(ctx.backupDir, `${prefix}${stamp(now)}${extname(l.id)}`);
  copyFileSync(l.real, to);
  const all = readdirSync(ctx.backupDir)
    .filter((f) => f.startsWith(prefix))
    .sort();
  for (const f of all.slice(0, Math.max(0, all.length - BRAIN_BACKUP_LIMIT)))
    rmSync(join(ctx.backupDir, f), { force: true });
  return to;
}

function validate(
  ctx: BrainContext,
  l: Located,
  text: unknown,
  original: string,
): { ok: true; text: string } | { ok: false; error: WriteError; detail?: string } {
  if (typeof text !== "string") return { ok: false, error: "invalid" };
  if (isProfile(ctx, l)) {
    const v = validateProfile(text);
    if (!v.ok) return { ok: false, error: "profile", detail: v.error };
    text = v.markdown;
  }
  let t = stripBom(text as string).replace(/\r\n?/g, "\n");
  if (!t.trim()) return { ok: false, error: "empty" };
  if (Buffer.byteLength(t, "utf8") > BRAIN_FILE_MAX_BYTES) return { ok: false, error: "too-large" };
  if (hasControlChars(t, "\t\n")) return { ok: false, error: "control-chars" };
  if (extname(l.id).toLowerCase() === ".json") {
    try {
      JSON.parse(t);
    } catch {
      return { ok: false, error: "bad-json" };
    }
  }
  if (!t.endsWith("\n")) t += "\n";
  // Satır sonu düzeni korunur (dosya CRLF ise CRLF yazılır).
  if (original.includes("\r\n")) t = t.replace(/\n/g, "\r\n");
  return { ok: true, text: t };
}

function commitFile(l: Located, message: string): { commit: string | null; warning?: string } {
  if (!l.repo) return { commit: null };
  const { dir, rel } = l.repo;
  try {
    git(dir, ["add", "--", rel]);
    git(dir, ["commit", "-q", "--no-verify", "-m", message, "--", rel]);
    return { commit: git(dir, ["log", "-1", "--format=%h", "--", rel]).trim() };
  } catch (e) {
    const err = e as { stderr?: string; message?: string };
    const why = (err.stderr || err.message || "").trim().split("\n").slice(-1)[0] ?? "";
    return { commit: null, warning: why.slice(0, 200) };
  }
}

const defaultMessage = (id: string, note?: string): string => {
  const n = (note ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 120);
  return n ? `${n}\n\nBrain page: ${id}` : `Edit ${id}\n\nBrain page`;
};

/**
 * Doğrular, `ifMatch` sürümünü denetler (farklıysa `conflict` + güncel içerik), eskisini yedekler,
 * yerinde yazar ve yalnız bu dosyayı commit'ler. İçerik aynıysa dokunmaz.
 */
export function writeBrainFile(
  ctx: BrainContext,
  id: unknown,
  text: unknown,
  opts: { ifMatch: string | null; note?: string; message?: string; now?: Date },
): WriteResult {
  const l = locate(ctx, id);
  if (!l) return { ok: false, error: "not-found" };
  if (statSync(l.real).size > BRAIN_FILE_MAX_BYTES) return { ok: false, error: "not-editable" };
  if (!opts.ifMatch) return { ok: false, error: "no-version" };
  const raw = readFileSync(l.real, "utf8");
  const current = stripBom(raw);
  const currentVersion = brainVersion(current);
  if (opts.ifMatch !== currentVersion)
    return {
      ok: false,
      error: "conflict",
      current: { markdown: current, version: currentVersion },
    };
  const v = validate(ctx, l, text, current);
  if (!v.ok) return v;
  // BOM korunur.
  const out = raw.charCodeAt(0) === 0xfeff ? `\ufeff${v.text}` : v.text;
  if (out === raw)
    return { ok: true, version: currentVersion, markdown: current, changed: false, commit: null };
  backup(ctx, l, opts.now ?? new Date());
  writeFileSync(l.real, out, "utf8"); // yerinde: sabit bağlantı ve junction korunur
  const markdown = stripBom(out);
  const c = commitFile(l, opts.message ?? defaultMessage(l.id, opts.note));
  return {
    ok: true,
    version: brainVersion(markdown),
    markdown,
    changed: true,
    commit: c.commit,
    ...(c.warning ? { warning: c.warning } : {}),
  };
}

const SEP = "\x1f";

/** Dosyanın değişiklik geçmişi (en yeni önce). Referanslarda yedek kopyalar. */
export function brainHistory(ctx: BrainContext, id: unknown, limit = 50): HistoryEntry[] | null {
  const l = locate(ctx, id);
  if (!l) return null;
  if (!l.repo) {
    if (!existsSync(ctx.backupDir)) return [];
    const prefix = backupPrefix(l.id);
    return readdirSync(ctx.backupDir)
      .filter((f) => f.startsWith(prefix))
      .sort()
      .reverse()
      .slice(0, limit)
      .map((f) => {
        const st = statSync(join(ctx.backupDir, f));
        return {
          rev: `backup:${f}`,
          short: "yedek",
          date: new Date(st.mtimeMs).toISOString(),
          message: "",
          author: "",
        };
      });
  }
  try {
    const out = git(l.repo.dir, [
      "log",
      `-n${limit}`,
      "--follow",
      `--format=%H${SEP}%h${SEP}%aI${SEP}%an${SEP}%s`,
      "--",
      l.repo.rel,
    ]);
    return out
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [rev, short, date, author, message] = line.split(SEP);
        return { rev: rev!, short: short!, date: date!, author: author!, message: message ?? "" };
      });
  } catch {
    return [];
  }
}

/** Geçmişteki bir sürümün içeriği (o sürümde dosya yoksa null). */
export function brainFileAt(ctx: BrainContext, id: unknown, rev: unknown): string | null {
  const l = locate(ctx, id);
  if (!l || typeof rev !== "string") return null;
  if (rev.startsWith("backup:")) {
    const f = rev.slice(7);
    if (
      !f.startsWith(backupPrefix(l.id)) ||
      f.includes("/") ||
      f.includes("\\") ||
      f.includes("..")
    )
      return null;
    const p = join(ctx.backupDir, f);
    return existsSync(p) ? readText(p) : null;
  }
  if (!l.repo || !/^[0-9a-f]{7,40}$/i.test(rev)) return null;
  // Yeniden adlandırılmış dosyada eski yol: --follow ile o sürümdeki adı bul.
  try {
    return stripBom(git(l.repo.dir, ["show", `${rev}:${l.repo.rel}`]));
  } catch {
    try {
      const names = git(l.repo.dir, [
        "log",
        "--follow",
        "--name-only",
        "--format=%H",
        "--",
        l.repo.rel,
      ]).split("\n");
      const i = names.findIndex((s) => s.toLowerCase().startsWith(rev.toLowerCase()));
      const old = i >= 0 ? names.slice(i + 1).find((s) => s.trim()) : undefined;
      return old ? stripBom(git(l.repo.dir, ["show", `${rev}:${old}`])) : null;
    } catch {
      return null;
    }
  }
}

/** Bir sürüme döner: o içerik bugünkü dosyanın üzerine yazılır (yeni commit; geçmiş silinmez). */
export function revertBrainFile(
  ctx: BrainContext,
  id: unknown,
  rev: unknown,
  opts: { ifMatch: string | null; now?: Date },
): WriteResult {
  const text = brainFileAt(ctx, id, rev);
  if (text === null) return { ok: false, error: "not-found" };
  const short =
    typeof rev === "string" ? (rev.startsWith("backup:") ? "backup" : rev.slice(0, 7)) : "";
  return writeBrainFile(ctx, id, text, {
    ifMatch: opts.ifMatch,
    message: `Revert ${String(id)} to ${short}\n\nBrain page`,
    ...(opts.now ? { now: opts.now } : {}),
  });
}

// ── Arama ───────────────────────────────────────────────────────────────────────────────────

const LETTER: Record<string, string> = {
  ı: "i",
  ş: "s",
  ğ: "g",
  ü: "u",
  ö: "o",
  ç: "c",
  â: "a",
  î: "i",
  û: "u",
};

/** Karakter başına katlama (uzunluk korunur): küçük harf + Türkçe harfler düz Latin. */
export function foldKeep(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const low = c.toLowerCase();
    const one = low.length === 1 ? low : low[0]!;
    out += LETTER[one] ?? one;
  }
  return out;
}

const SNIPPET = 160;

/** Dosya adı + içerik araması; sorgudaki her sözcük dosyada geçmeli. Adda geçen önde. */
export function searchBrainFiles(ctx: BrainContext, query: string, limit = 40): SearchHit[] {
  const terms = foldKeep(query.trim())
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 8);
  if (!terms.length) return [];
  const hits: SearchHit[] = [];
  for (const f of listBrainFiles(ctx)) {
    if (f.size > BRAIN_FILE_MAX_BYTES) continue;
    let text: string;
    try {
      text = readText(join(ctx.brain, ...f.id.split("/"))).replace(/\r\n/g, "\n");
    } catch {
      continue;
    }
    const nameF = foldKeep(`${f.id} ${f.title}`);
    const textF = foldKeep(text);
    if (!terms.every((t) => nameF.includes(t) || textF.includes(t))) continue;
    const inName = terms.every((t) => nameF.includes(t));
    let count = 0;
    for (const t of terms) {
      let i = textF.indexOf(t);
      while (i !== -1 && count < 50) {
        count++;
        i = textF.indexOf(t, i + t.length);
      }
    }
    // Parça: ilk eşleşmenin çevresi, satır sonları boşluk.
    const first = Math.min(...terms.map((t) => textF.indexOf(t)).filter((i) => i >= 0), Infinity);
    let snippet = "";
    const marks: [number, number][] = [];
    if (Number.isFinite(first)) {
      const start = Math.max(0, first - 50);
      const end = Math.min(text.length, start + SNIPPET);
      // Düz metin: markdown işaretleri (#, *, `, >, |) ve fazla boşluk atılır; vurgu bu metinde aranır.
      const plain = text
        .slice(start, end)
        .replace(/[#*`>|]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      snippet = (start > 0 ? "…" : "") + plain + (end < text.length ? "…" : "");
      const partF = foldKeep(snippet);
      for (const t of terms) {
        let i = partF.indexOf(t);
        while (i !== -1) {
          marks.push([i, i + t.length]);
          i = partF.indexOf(t, i + t.length);
        }
      }
      marks.sort((a, b) => a[0] - b[0]);
    }
    hits.push({
      id: f.id,
      category: f.category,
      folder: f.folder,
      title: f.title,
      inName,
      snippet,
      marks,
      score: (inName ? 1000 : 0) + Math.min(count, 50) + f.mtime / 1e13,
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
