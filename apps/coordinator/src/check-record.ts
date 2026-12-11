// Teslim kontrollerinin kaydı ve test çıktısı ayrıştırma (onaylı birleşmeyi hızlandırma, 2026-10-30).
// Kontroller (typecheck + tam test) kart açılırken (`onay ac`) koşar; geçtiği commit burada kaydedilir.
// Onay gelince birleşen commit aynıysa (main ilerlememiş, dal değişmemiş) kontroller yeniden koşmaz;
// main ilerlediyse yalnız o aradan beri değişen dosyaları etkileyen testler koşar (çekirdek dosya
// değiştiyse tam takım). Kayıt deponun ortak .git klasöründedir: tüm worktree'ler görür, depoya girmez.
import { logFile, placeResolve } from "@workspace/shared/yerlesim";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";

export interface CheckRecord {
  /** Kontrollerin geçtiği commit (main üzerine kurulmuş dal ucu). */
  commit: string;
  /** O sırada main'in commit'i. */
  main: string;
  dal: string;
  komutlar: string[];
  /** tam: bütün kontroller; artimli: önceki kayıttan beri değişenlerle ilgili testler. */
  tur: "tam" | "artimli";
  zaman: string;
  sureMs: number;
  /** İlk denemede düşüp ikincide geçen testler. */
  kararsiz: string[];
  /** Test komutlarının vitest özeti (eski kayıtta yok; null: özet bulunamadı). */
  test?: TestSummary | null;
}

/** Vitest özet satırlarının sayıları (yeniden deneme birleşmiş). */
export interface TestSummary {
  /** Geçen testler (kararsızlar dahil: yeniden denemede geçtiler). */
  gecen: number;
  dusen: number;
  /** Atlanan + todo. */
  atlanan: number;
  /** İlk koşuda düşüp yeniden denemede geçenler. */
  kararsiz: number;
  /** Test dosyası sayısı. */
  dosya: number;
}

const SUMMARY_PART = /(\d+) (failed|passed|expected fail|skipped|todo)/g;

function parts(text: string) {
  const say = { failed: 0, passed: 0, skipped: 0, todo: 0, "expected fail": 0 };
  for (const m of text.matchAll(SUMMARY_PART)) say[m[2] as keyof typeof say] += Number(m[1]);
  const toplam = /\((\d+)\)\s*$/.exec(text);
  return { ...say, toplam: toplam ? Number(toplam[1]) : null };
}

/**
 * Vitest çıktısının özeti (" Test Files  1 failed | 79 passed (80)" ve "      Tests  2 failed | 703
 * passed | 2 skipped (707)"). Birden çok koşu varsa (npm test ayrı takımı ayrı koşar) toplanır.
 * "Tests" satırı yoksa null.
 */
export function extractTestSummary(output: string): TestSummary | null {
  let summary: TestSummary | null = null;
  for (const line of output.replace(ANSI, "").split(/\r?\n/)) {
    const fileLine = /^\s*Test Files\s+(\d.*)$/.exec(line);
    const testLine = fileLine ? null : /^\s*Tests\s+(\d.*)$/.exec(line);
    if (!fileLine && !testLine) continue;
    summary ??= { gecen: 0, dusen: 0, atlanan: 0, kararsiz: 0, dosya: 0 };
    const p = parts((fileLine ?? testLine)![1]!);
    if (fileLine) {
      summary.dosya += p.toplam ?? p.passed + p.failed + p.skipped + p.todo;
      continue;
    }
    summary.gecen += p.passed + p["expected fail"];
    summary.dusen += p.failed;
    summary.atlanan += p.skipped + p.todo;
  }
  // Yalnız "Test Files" satırı (test sayısı yok) özet sayılmaz.
  return summary && summary.gecen + summary.dusen + summary.atlanan > 0 ? summary : null;
}

/**
 * İlk koşu ile yeniden denemenin birleşik özeti (yeniden deneme geçti). Yalnız düşen dosyalar
 * yeniden denendiyse ikinci koşunun "geçen"i o dosyaların ilk koşuda da geçmiş testlerini içerir:
 * geçen = ilk koşuda geçenler + ilk koşuda düşüp şimdi geçenler. Aynı komut baştan koştuysa (işçi
 * çöktü) ikinci koşu tamdır: onun sayıları alınır.
 */
export function mergeTestSummary(
  first: TestSummary | null,
  repeat: TestSummary | null,
  fullRepeat: boolean,
  flakyCount: number,
): TestSummary | null {
  if (fullRepeat) return repeat ? { ...repeat, kararsiz: flakyCount } : null;
  if (!first) return null;
  const flaky = Math.max(first.dusen, flakyCount);
  return { ...first, gecen: first.gecen + flaky, dusen: 0, kararsiz: flaky };
}

/** İki test komutunun özetini toplar (null: özet yok, toplam da bilinmez). */
export function collectTestSummary(
  a: TestSummary | null | undefined,
  b: TestSummary | null,
): TestSummary | null {
  if (a === undefined) return b;
  if (!a || !b) return null;
  return {
    gecen: a.gecen + b.gecen,
    dusen: a.dusen + b.dusen,
    atlanan: a.atlanan + b.atlanan,
    kararsiz: a.kararsiz + b.kararsiz,
    dosya: a.dosya + b.dosya,
  };
}

/** "1234 passed · 0 failed · 3 flaky" (atlanan varsa eklenir); özet yoksa "no summary". */
export function testCountsText(o: TestSummary | null | undefined): string {
  if (!o) return "no summary";
  return [
    `${o.gecen} passed`,
    `${o.dusen} failed`,
    `${o.kararsiz} flaky`,
    ...(o.atlanan ? [`${o.atlanan} skipped`] : []),
  ].join(" · ");
}

/** Bu kadar eski kayıt kullanılmaz ve yeni kayıt yazılırken silinir. */
const RECORD_LIFETIME_MS = 14 * 24 * 60 * 60_000;

/**
 * Değişince artımlı test yetmez, tam takım koşar: bağımlılıklar, test/derleme ayarı ve her pakete
 * dokunan ortak kod.
 *   "klasör/"   → klasörün tamamı
 *   "a/b.ext"   → depo köküne göre tam yol
 *   "ad.ext"    → hangi klasörde olursa olsun bu adlı dosya
 * Belge (.md) ve test dosyaları hiçbir zaman çekirdek değildir: değişen test dosyasını vitest --changed
 * zaten koşar; çalışma anında okunan istem .md'leri okuyan modüllerle koşar (scripts/changed-readers.mjs).
 * Alt paketlerin package.json'u yalnız bağımlılık/çözümleme alanı değiştiyse çekirdektir
 * (packageJsonCore); kökteki her zaman. 2026-12-05: playbook .md'si, ortak paketin testi ya da bir alt
 * paketin sürüm/betik satırı her land'de ~18 dk'lık tam takımı tetikliyordu.
 */
export const CORE_FILES: readonly string[] = [
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "tsconfig.base.json",
  "vitest.config.mts",
  "vitest.config.ts",
  "vitest.ortam.mts",
  "scripts/typecheck-parallel.mjs",
  ".calisma.json",
  "scripts/test-slot.mjs",
  "packages/shared/",
];

/** Çekirdekliği içeriğe bağlı dosya: alt paket package.json'u (kökteki doğrudan çekirdek). */
const SUB_PACKAGE_JSON = /(^|\/)package\.json$/;
/** Belge ve test dosyaları (çekirdek listesindeki klasörlerde de) çekirdek sayılmaz. */
const NEVER_CORE = /\.md$|\.test\.[cm]?[jt]sx?$|\/__tests__\//;

/** package.json'da değişince tam takım gereken alanlar: bağımlılıklar ve modül çözümlemesi. */
export const PACKAGE_CORE_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "workspaces",
  "overrides",
  "exports",
  "imports",
  "main",
  "module",
  "types",
  "type",
] as const;

/** Bundan çok dosya değiştiyse artımlı seçim yerine tam takım. */
export const INCREMENTAL_MAX_FILE = 200;

const normalize = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/**
 * Dosya adına göre çekirdek mi. Alt paket package.json'u burada çekirdek sayılmaz; içeriği
 * coreFiles() içinde packageJsonCore ile denetlenir.
 */
export function isCore(file: string): boolean {
  const f = normalize(file);
  if (NEVER_CORE.test(f)) return false;
  if (f === "package.json") return true;
  if (SUB_PACKAGE_JSON.test(f)) return false;
  return CORE_FILES.some((c) =>
    c.endsWith("/") ? f.startsWith(c) : c.includes("/") ? f === c : basename(f) === c,
  );
}

/** İki package.json metni arasında bağımlılık/çözümleme alanı değişti mi (okunamayan: değişti). */
export function packageJsonCore(before: string | null, after: string | null): boolean {
  if (before === null || after === null) return true; // eklendi/silindi: yeni paket ya da paket kaldırıldı
  let a: Record<string, unknown>;
  let b: Record<string, unknown>;
  try {
    a = JSON.parse(before) as Record<string, unknown>;
    b = JSON.parse(after) as Record<string, unknown>;
  } catch {
    return true;
  }
  return PACKAGE_CORE_FIELDS.some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** taban..uc arasında değişen dosyalardan çekirdek olanlar (alt paket package.json'u içeriğe göre). */
export function coreFiles(path: string, changed: string[], base: string, end: string): string[] {
  const show = (rev: string, f: string) => readGit(path, ["show", `${rev}:${f}`]);
  return changed.filter((file) => {
    const f = normalize(file);
    if (f !== "package.json" && SUB_PACKAGE_JSON.test(f) && !NEVER_CORE.test(f))
      return packageJsonCore(show(base, f), show(end, f));
    return isCore(f);
  });
}

function readGit(cwd: string, args: string[]): string | null {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Kayıt klasörü: <ortak .git>/workspace-kontrol */
export function recordFolder(path: string): string | null {
  const common = readGit(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return common ? join(resolve(common), "workspace-kontrol") : null;
}

const SHA = /^[0-9a-f]{40}$/;

function valid(k: unknown): k is CheckRecord {
  const x = k as CheckRecord;
  return (
    !!x &&
    typeof x.commit === "string" &&
    SHA.test(x.commit) &&
    typeof x.main === "string" &&
    typeof x.dal === "string" &&
    Array.isArray(x.komutlar) &&
    (x.tur === "tam" || x.tur === "artimli") &&
    typeof x.zaman === "string" &&
    Array.isArray(x.kararsiz)
  );
}

function isFresh(k: CheckRecord, now: number): boolean {
  const t = Date.parse(k.zaman);
  return Number.isFinite(t) && now - t < RECORD_LIFETIME_MS;
}

export function writeRecord(path: string, k: CheckRecord, now = Date.now()): void {
  const dir = recordFolder(path);
  if (!dir || !SHA.test(k.commit)) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${k.commit}.json`), JSON.stringify(k, null, 2));
  for (const name of readdirSync(dir)) {
    const d = join(dir, name);
    try {
      if (now - statSync(d).mtimeMs > RECORD_LIFETIME_MS) unlinkSync(d);
    } catch {
      // başkası sildi
    }
  }
}

/** Bu commit için geçmiş kontrol kaydı (yoksa, bozuksa ya da eskiyse null). */
export function readRecord(path: string, commit: string, now = Date.now()): CheckRecord | null {
  const dir = recordFolder(path);
  if (!dir || !SHA.test(commit)) return null;
  try {
    const k: unknown = JSON.parse(readFileSync(join(dir, `${commit}.json`), "utf8"));
    return valid(k) && k.commit === commit && isFresh(k, now) ? k : null;
  } catch {
    return null;
  }
}

/**
 * Dalın en yeni kontrol kaydı: commit'i hâlâ depoda ve aynı kontrol komutlarıyla geçmiş olmalı.
 * Artımlı testin tabanı budur (bu commit'ten beri değişenler denetlenir).
 */
export function lastRecord(
  path: string,
  branch: string,
  commands: readonly string[],
  now = Date.now(),
): CheckRecord | null {
  const dir = recordFolder(path);
  if (!dir) return null;
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((a) => a.endsWith(".json"));
  } catch {
    return null;
  }
  const sameCommand = (k: CheckRecord) =>
    k.komutlar.length === commands.length && k.komutlar.every((c, i) => c === commands[i]);
  const candidates = names
    .map((a) => readRecord(path, a.slice(0, -5), now))
    .filter((k): k is CheckRecord => !!k && k.dal === branch && sameCommand(k))
    .sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman));
  return (
    candidates.find((k) => readGit(path, ["cat-file", "-e", `${k.commit}^{commit}`]) !== null) ??
    null
  );
}

/** taban..uc arasında değişen dosyalar (yeniden adlandırmada iki ad da). */
export function changedFiles(path: string, base: string, end: string): string[] | null {
  const out = readGit(path, ["diff", "--name-only", "--no-renames", base, end]);
  return out === null ? null : out.split("\n").filter(Boolean);
}

// ── test çıktısı ──────────────────────────────────────────────────────────────

export interface FailingTest {
  dosya: string;
  /** "dosya > grup > test" (dosya düzeyi hatada yalnız dosya). */
  ad: string;
  /** İlk hata satırları (kod çerçevesi atlanır). */
  hata: string[];
}

export const WORKER_CRASHED = /Worker exited unexpectedly/;

// "|genel| " gibi proje etiketi (vitest projects, vitest.config.mts) isteğe bağlı.
// Proje etiketi düz çıktıda "|sirali|", renkli çıktıda (ANSI temizlenince) çizgisiz " sirali ".
const FAIL_LINE =
  /^\s*FAIL\s+(?:(?:\|[^|\s]+\||[^|\s/.>]+)\s+)?(\S+?\.(?:test|spec)\.[cm]?[jt]sx?)(?:\s+\[[^\]]*\])?(?:\s+>\s+(.+?))?\s*$/;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

/** Vitest çıktısındaki düşen testler ("Failed Tests"/"Failed Suites" bölümünden), sırasıyla. */
export function failingTests(output: string): FailingTest[] {
  const lines = output.replace(ANSI, "").split(/\r?\n/);
  const result: FailingTest[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const m = FAIL_LINE.exec(lines[i]!);
    if (!m) continue;
    const file = normalize(m[1]!);
    const name = m[2] ? `${file} > ${m[2]}` : file;
    const error: string[] = [];
    for (let j = i + 1; j < lines.length && error.length < 4; j++) {
      const s = lines[j]!;
      if (FAIL_LINE.test(s) || /^\s*⎯/.test(s) || /^\s*(Test Files|Tests)\s/.test(s)) break;
      if (!s.trim() || /^\s*\d*\s*\|/.test(s)) continue; // boş satır ve kod çerçevesi
      error.push(s.trim().slice(0, 300));
    }
    if (seen.has(name)) continue;
    seen.add(name);
    result.push({ dosya: file, ad: name, hata: error });
  }
  return result;
}

/** Düşen testlerin okunur özeti (kartta ve çıktının sonunda; kesilmesin diye kısa). */
export function failingSummary(tests: readonly FailingTest[], max = 8): string {
  const shown = tests.slice(0, max);
  const lines = shown.flatMap((t) => [`✗ ${t.ad}`, ...t.hata.map((h) => `    ${h}`)]);
  if (tests.length > max) lines.push(`… and ${tests.length - max} more test(s)`);
  return lines.join("\n");
}

/** Kararsız testleri günlüğe ekler: <kök>\veri\logs\kararsiz-testler.log */
export function writeFlakyToLog(
  root: string,
  info: { depo: string; dal: string; commit: string; tests: readonly string[] },
  now = new Date(),
): string | null {
  if (!info.tests.length) return null;
  const file = logFile(join(placeResolve(root, "veri"), "logs"), "kararsiz-testler.log");
  try {
    mkdirSync(join(placeResolve(root, "veri"), "logs"), { recursive: true });
    appendFileSync(
      file,
      info.tests
        .map(
          (t) =>
            `${now.toISOString()}\t${info.depo}\t${info.dal}\t${info.commit.slice(0, 7)}\t${t}\n`,
        )
        .join(""),
      "utf8",
    );
    return file;
  } catch {
    return null;
  }
}
