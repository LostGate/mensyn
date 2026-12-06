// Kullanıcı profili (owner-profile.md) okuma/yazma — Ayarlar > Profil (`/api/profile`). Yalnız node.
// Dosya veri\ ile beyin\kimlik\ arasında sabit bağlantı (aynı dosya): yeniden adlandırarak (atomik)
// yazmak bağlantıyı koparır, bu yüzden yerinde yazılır; her kayıttan önce yedek alınır.
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { hasControlChars } from "./setup-view";

/** Yedek klasöründe tutulan en çok yedek sayısı (eskiler silinir). */
export const PROFILE_BACKUP_LIMIT = 30;
export const PROFILE_MAX_BYTES = 256 * 1024;
const MIN_CHARS = 40;

export interface ProfileRead {
  markdown: string;
  /** İçeriğin özeti: eşzamanlı düzenlemeyi yakalamak için (ETag / If-Match). */
  version: string;
}

export const profileVersion = (markdown: string): string =>
  createHash("sha256").update(markdown, "utf8").digest("hex").slice(0, 16);

const stripBom = (s: string): string => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

export function readProfile(path: string): ProfileRead {
  const markdown = existsSync(path) ? stripBom(readFileSync(path, "utf8")) : "";
  return { markdown, version: profileVersion(markdown) };
}

export type ProfileError = "invalid" | "too-short" | "too-large" | "no-heading" | "control-chars";

/**
 * Hatalı yazımı engeller: boş/çok kısa metin, başlıksız metin (ilk dolu satır `# ` olmalı),
 * kontrol karakteri (sekme ve satır sonu dışında) ve aşırı büyük dosya reddedilir.
 */
export function validateProfile(
  markdown: unknown,
): { ok: true; markdown: string } | { ok: false; error: ProfileError } {
  if (typeof markdown !== "string") return { ok: false, error: "invalid" };
  // Satır sonları LF'e; sondaki boşluk tek satır sonuna.
  const text = `${stripBom(markdown).replace(/\r\n?/g, "\n").trimEnd()}\n`;
  if (Buffer.byteLength(text, "utf8") > PROFILE_MAX_BYTES) return { ok: false, error: "too-large" };
  if (text.trim().length < MIN_CHARS) return { ok: false, error: "too-short" };
  if (hasControlChars(text, "\t\n")) return { ok: false, error: "control-chars" };
  const first = text.split("\n").find((l) => l.trim());
  if (!first || !/^#\s+\S/.test(first)) return { ok: false, error: "no-heading" };
  return { ok: true, markdown: text };
}

export type ProfileWrite =
  | { ok: true; markdown: string; version: string; backup: string | null }
  | { ok: false; error: ProfileError | "conflict"; current?: ProfileRead };

const stamp = (d: Date): string => d.toISOString().replace(/[:.]/g, "-");

function pruneBackups(dir: string, prefix: string): void {
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith(".md"))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - PROFILE_BACKUP_LIMIT))) {
    rmSync(join(dir, f), { force: true });
  }
}

/**
 * Doğrular, `ifMatch` verilmişse dosyanın o sürümde olduğunu denetler (değilse `conflict`),
 * eskisini `backupDir`'e kopyalar ve yerinde yazar. Değişiklik yoksa dosyaya dokunmaz.
 */
export function writeProfile(
  path: string,
  markdown: unknown,
  {
    backupDir,
    ifMatch,
    now = new Date(),
  }: { backupDir: string; ifMatch?: string | null; now?: Date },
): ProfileWrite {
  const valid = validateProfile(markdown);
  if (!valid.ok) return valid;
  const current = readProfile(path);
  if (ifMatch && ifMatch !== current.version) return { ok: false, error: "conflict", current };
  if (valid.markdown === current.markdown) {
    return { ok: true, markdown: current.markdown, version: current.version, backup: null };
  }

  let backup: string | null = null;
  if (existsSync(path)) {
    mkdirSync(backupDir, { recursive: true });
    const prefix = basename(path, ".md");
    backup = join(backupDir, `${prefix}-${stamp(now)}.md`);
    copyFileSync(path, backup);
    pruneBackups(backupDir, `${prefix}-`);
  }
  writeFileSync(path, valid.markdown, "utf8");
  return { ok: true, markdown: valid.markdown, version: profileVersion(valid.markdown), backup };
}
