// Hızlı yol uygunluk kuralları. Saf fonksiyonlar; veritabanına ve diske dokunmaz.
// Korumalı çekirdeğin parçasıdır (core/): kuralları gevşetmek `kritik` onay ister.
// İlke: şüphede normal yol. Eksik bilgi, belirsiz yol veya beklenmedik veri → ret.
import type { FastPathReason, TaskSize } from "@workspace/shared";
import { isProtectedPath } from "./protected";

export type { FastPathReason } from "@workspace/shared";

/** Depoda değişebilecek en çok satır (eklenen + silinen). */
export const FAST_PATH_MAX_LINES = 40;
/** Depoda değişebilecek en çok dosya; `.ciktilar` teslim dosyası ayrıca en çok 1. */
export const FAST_PATH_MAX_FILES = 1;

export type FastPathVerdict =
  { ok: true; note: string } | { ok: false; reason: FastPathReason; detail: string };

/** Teslim dosyalarının göreli klasörü (outputs.ts › OUTPUT_DIR ile aynı). */
const OUTPUT_PREFIX = ".ciktilar/";

/** Her projede korumalı sayılan yollar (Workspace dışı projeler dahil). */
const ALWAYS_PROTECTED_NAMES = new Set(["claude.md", "plan.md"]);
const ALWAYS_PROTECTED_DIRS = [".memory", ".hafiza", ".git"];

/** Paket manifesti ve kilit dosyaları (ad bazında, her derinlikte). */
const PACKAGE_FILES = new Set([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "pyproject.toml",
  "poetry.lock",
  "pipfile",
  "pipfile.lock",
  "setup.py",
  "setup.cfg",
  "cargo.toml",
  "cargo.lock",
  "go.mod",
  "go.sum",
]);
const PACKAGE_FILE_PATTERNS = [/^requirements.*\.txt$/];

// Harf/rakam sınırı: \b Türkçe harflerde çalışmadığı için Unicode sınıfı kullanılır.
const L = String.raw`(?<![\p{L}\p{N}_])`;
const R = String.raw`\p{L}*`; // Türkçe ekler (gönderir, yayınlanır, pushla …)

function markers(stems: string[], exact: string[] = []): RegExp {
  const parts = [
    ...stems.map((s) => `${L}${s}${R}`),
    ...exact.map((s) => `${L}${s}(?![\\p{L}\\p{N}_])`),
  ];
  return new RegExp(parts.join("|"), "u");
}

/**
 * Dışarıya gönderim, yayın ve ağ işi işaretleri (K4). Metin önce `fold` ile küçültülür;
 * bu yüzden kalıplarda "ı" yerine "i" yazılır.
 */
export const EXTERNAL_MARKERS = markers(
  [
    "push",
    "deploy",
    "publish",
    "release",
    "yayi[nm]", // yayın, yayınla, yayımla, yayımlanır
    "gönder",
    "paylaş",
    "yükle",
    "upload",
    "e-?posta",
    "e-?mail",
    "mail",
    "webhook",
    "tweet",
    "slack",
    "telegram",
    "discord",
    "whatsapp",
    "curl",
    "wget",
  ],
  ["post", "sms", "ftp", "scp"],
);

/** Paket kurulumu işaretleri (K5). */
export const INSTALL_MARKERS = new RegExp(
  [
    // "pip" kök değil tam kelime: "pipeline" yakalanmasın.
    markers(["install"], ["winget", "choco", "brew", "pip3?", "conda", "apt(-get)?"]).source,
    String.raw`${L}(npm|pnpm|yarn)\s+(i|add|ci)(?![\p{L}\p{N}_])`,
    String.raw`${L}(paket|bağimlilik|kütüphane|modül)${R}\s+(kur|ekle|yükle)`,
  ].join("|"),
  "u",
);

/** Büyük/küçük harf ve Türkçe i/ı farkını kaldırır. */
function fold(text: string): string {
  return text.replace(/[İI]/g, "i").toLowerCase().replace(/ı/g, "i");
}

function normalizePath(p: string): string {
  return p
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "");
}

function baseName(p: string): string {
  return p.slice(p.lastIndexOf("/") + 1);
}

/** Tek, göreli, somut bir dosya yolu mu? (mutlak yol, "..", joker, klasör → hayır) */
function isPlainRelativeFile(p: string): boolean {
  if (!p || p.endsWith("/")) return false;
  if (p.startsWith("/") || /^[a-zA-Z]:/.test(p)) return false;
  if (/[*?[\]{}]/.test(p) || p.includes("=>")) return false;
  return !p.split("/").some((seg) => seg === ".." || seg === "." || seg === "");
}

function isOutputFile(p: string): boolean {
  return p.startsWith(OUTPUT_PREFIX) && !p.slice(OUTPUT_PREFIX.length).includes("/");
}

/** Korumalı mı? Workspace'in kendi deposunda protected.ts listesi; her projede CLAUDE.md, PLAN.md, .hafiza/, .git/, .env*. */
function isGuarded(file: string, isSelf: boolean): boolean {
  if (isSelf && isProtectedPath(file)) return true;
  const name = fold(baseName(file));
  if (ALWAYS_PROTECTED_NAMES.has(name) || name.startsWith(".env")) return true;
  const segs = file.split("/");
  return segs.some((s) => ALWAYS_PROTECTED_DIRS.includes(fold(s)));
}

function isPackageFile(file: string): boolean {
  const name = fold(baseName(file));
  return PACKAGE_FILES.has(name) || PACKAGE_FILE_PATTERNS.some((re) => re.test(name));
}

function reject(reason: FastPathReason, detail: string): FastPathVerdict {
  return { ok: false, reason, detail };
}

export interface EligibilityInput {
  size: TaskSize | null | undefined;
  request: string;
  title: string;
  summary: string | null | undefined;
  /** Netleştirmenin tahmin ettiği dokunulacak dosyalar; yoksa ret. */
  files?: readonly string[] | null | undefined;
  /** Netleştirmenin dış etki beyanı; `true` → ret. */
  externalEffect?: boolean | null | undefined;
  /** Workspace'in kendi deposu mu (protected.ts listesi uygulanır). */
  isSelf: boolean;
}

/** 1. kapı: netleştirme çıktısından ön sınıflandırma. Varsayılan ret. */
export function assessEligibility(input: EligibilityInput): FastPathVerdict {
  if (input.size !== "kucuk") return reject("boyut", `size ${input.size ?? "none"}`);

  const text = fold([input.request, input.title, input.summary ?? ""].join("\n"));
  if (input.externalEffect === true)
    return reject("dis_etki", "clarification reported an external effect");
  const ext = EXTERNAL_MARKERS.exec(text);
  if (ext) return reject("dis_etki", `request mentions "${ext[0]}"`);
  const inst = INSTALL_MARKERS.exec(text);
  if (inst) return reject("paket", `request mentions "${inst[0]}"`);

  const files = [...new Set((input.files ?? []).map(normalizePath))];
  if (files.length !== FAST_PATH_MAX_FILES) {
    return reject("dosya_sayisi", `estimated file count ${files.length}`);
  }
  const file = files[0] ?? "";
  if (!isPlainRelativeFile(file) || (file.startsWith(OUTPUT_PREFIX) && !isOutputFile(file))) {
    return reject("dosya_sayisi", `unclear path: ${file || "(empty)"}`);
  }
  if (isGuarded(file, input.isSelf)) return reject("korumali", file);
  if (isPackageFile(file)) return reject("paket", file);

  return { ok: true, note: `small task, single file: ${file}` };
}

export interface NumstatEntry {
  file: string;
  /** null = ikili dosya (git numstat "-"). */
  added: number | null;
  deleted: number | null;
}

export interface DiffInput {
  /** `git diff --numstat base...HEAD` satırları (.hafiza/ hariç tutulmuş olabilir). */
  numstat: readonly NumstatEntry[];
  /** `.ciktilar` altındaki teslim dosyası sayısı. */
  outputFiles: number;
  /** Görevde yürütme sırasında açılmış `sinir` onayı sayısı (K10). */
  limitApprovals: number;
  isSelf: boolean;
}

function validCount(n: number | null): n is number {
  return n !== null && Number.isInteger(n) && n >= 0;
}

/** 2. kapı: gerçek diff denetimi. Ölçütlerden biri aşılırsa görev hızlı yoldan çıkar. */
export function checkDiff(input: DiffInput): FastPathVerdict {
  if (!(input.limitApprovals >= 0) || input.limitApprovals > 0) {
    return reject("dis_etki", `${input.limitApprovals} limit approval(s) requested`);
  }

  const files = input.numstat.map((e) => ({ ...e, file: normalizePath(e.file) }));
  for (const e of files) {
    if (!isPlainRelativeFile(e.file)) return reject("dosya_sayisi", `unclear path: ${e.file}`);
    if (isGuarded(e.file, input.isSelf)) return reject("korumali", e.file);
    if (isPackageFile(e.file)) return reject("paket", e.file);
  }

  const repoCount = new Set(files.map((e) => e.file)).size;
  const outputs = Number.isInteger(input.outputFiles) ? input.outputFiles : -1;
  if (outputs < 0 || repoCount > FAST_PATH_MAX_FILES || outputs > 1 || repoCount + outputs !== 1) {
    return reject(
      "dosya_sayisi",
      `${repoCount} file(s) in the repo, ${input.outputFiles} in the delivery`,
    );
  }

  let lines = 0;
  for (const e of files) {
    if (!validCount(e.added) || !validCount(e.deleted)) return reject("ikili", e.file);
    lines += e.added + e.deleted;
  }
  if (lines > FAST_PATH_MAX_LINES) return reject("satir", `${lines} > ${FAST_PATH_MAX_LINES}`);

  const what = files[0] ? `${files[0].file}, ${lines} lines` : "single delivery file";
  return { ok: true, note: what };
}

/**
 * Deneme ortamını atlamak için dar "yalnız belge" tanımı: yalnızca `docs/**` ve kök `README.md`.
 * Uzantıya bakılmaz (packages/prompts/*.md çalışma zamanı davranışıdır, belge sayılmaz).
 * Boş liste → true (depoda kod değişmedi).
 */
export function isDocsOnly(files: readonly string[]): boolean {
  return files.every((raw) => {
    const f = normalizePath(raw);
    if (!isPlainRelativeFile(f)) return false;
    return f === "README.md" || (f.startsWith("docs/") && f.length > "docs/".length);
  });
}

/** `tasks.fast_path_exit_reason` için "<kod>: <ayrıntı>" metni; ret değilse null. */
export function exitReasonText(verdict: FastPathVerdict): string | null {
  if (verdict.ok) return null;
  return `${verdict.reason}: ${verdict.detail}`.slice(0, 300);
}
