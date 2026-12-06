// .env yükleyici: Not Defteri/PowerShell 5.1'in eklediği UTF-8 BOM'a dayanıklı.
// Node'un process.loadEnvFile'ı BOM'lu dosyada ilk anahtarı tanımaz. Var olan ortam değişkenleri ezilmez.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

export function loadEnvFile(path: string): boolean {
  if (!existsSync(path)) return false;
  const text = stripBom(readFileSync(path, "utf8"));
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  return true;
}
