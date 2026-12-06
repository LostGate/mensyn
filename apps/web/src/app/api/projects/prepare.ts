// Yeni proje klasörünü hazırlar: kod bilmeyen kullanıcı git'i bilmez. Klasör yoksa oluşturulur; sürüm
// takibi (git) yoksa başlatılır ve dosyalar değişmeden ilk kayıt alınır (ekip worktree'yi buradan açar).
import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Türkçe ad → klasör ve adres için kısa ad ("Maker Sepeti" → "maker-sepeti"). */
export function slugOf(name: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  return (
    name
      .toLocaleLowerCase("tr")
      .split("")
      .map((c) => map[c] ?? c)
      .join("")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "proje"
  );
}

/** Kişisel eşitlenen klasörler (OneDrive, Masaüstü, Belgeler) proje klasörü olamaz. */
export const protectedFolder = (path: string) =>
  /[\/](OneDrive|Desktop|Masaüstü|Documents|Belgeler)([\/]|$)/i.test(path);

/** Kullanıcının git ayarı olmasa da ilk kayıt alınabilsin diye sabit kimlik. */
const IDENTITY = ["-c", "user.name=Mensyn", "-c", "user.email=workspace@localhost"];

/**
 * Klasörü proje olarak kullanıma hazırlar. Klasör yoksa oluşturur; git deposu değilse başlatır ve
 * mevcut dosyalarla (boşsa boş) ilk kaydı alır. Dosyaların içeriğine dokunmaz.
 * Dönüş: "hazir" (zaten depoydu) | "hazirlandi" (bu çağrıda başlatıldı).
 */
export async function prepareFolder(path: string): Promise<"hazir" | "hazirlandi"> {
  if (existsSync(join(path, ".git"))) return "hazir";
  mkdirSync(path, { recursive: true });
  const git = (...a: string[]) =>
    run("git", a, { cwd: path, windowsHide: true, timeout: 120_000 });
  await git("init", "-b", "main");
  await git("add", "-A");
  await git(...IDENTITY, "commit", "--allow-empty", "-m", "Mensyn: initial commit");
  return "hazirlandi";
}
