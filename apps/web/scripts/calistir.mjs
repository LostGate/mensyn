// Web arayüzünü .env'deki WEB_PORT ile başlatır (varsayılan 4100); her zaman yalnızca 127.0.0.1.
// Kullanım: node scripts/calistir.mjs dev | start
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { envFileFor } from "@workspace/shared/yerlesim";
import {
  PERMISSION_MODE_KEY,
  REMOTE_ACCESS_KEY,
  pinSecurityDefaults,
} from "@workspace/shared/safe-defaults";

const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootEnv = envFileFor(resolve(webDir, "..", ".."));
// Güvenlik anahtarları eksikse bir kez yazılır (eski kurulum eski davranışla sabitlenir) ve WEB_PORT
// dışarıdan verilmiş olsa da her zaman okunur: proxy uzak erişimin açık olup olmadığını buradan bilir.
if (existsSync(rootEnv)) {
  pinSecurityDefaults(rootEnv);
  const values = parseEnv(stripBom(readFileSync(rootEnv, "utf8")));
  for (const key of [REMOTE_ACCESS_KEY, PERMISSION_MODE_KEY]) {
    if (process.env[key] === undefined && values[key] !== undefined) process.env[key] = values[key];
  }
}
if (!process.env.WEB_PORT && existsSync(rootEnv)) {
  // BOM'a dayanıklı (Not Defteri/PowerShell 5.1); var olan değişkenler ezilmez.
  const text = stripBom(readFileSync(rootEnv, "utf8"));
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
const port = String(Number(process.env.WEB_PORT) || 4100);
const mode = process.argv[2] === "dev" ? "dev" : "start";
if (mode === "start" && !process.env.NEXT_DIST_DIR) {
  // Canlı güncelleme iki derleme klasörü arasında geçer (.next / .next-b); etkin olan .next-aktif'te.
  process.env.NEXT_DIST_DIR = aktifDerleme();
}

function aktifDerleme() {
  try {
    const ad = readFileSync(resolve(webDir, ".next-aktif"), "utf8").trim();
    if (/^\.next(-b)?$/.test(ad) && existsSync(resolve(webDir, ad, "BUILD_ID"))) return ad;
  } catch {
    // işaret yok: varsayılan
  }
  return ".next";
}

const child = spawn("npx", ["next", mode, "-H", "127.0.0.1", "-p", port], {
  cwd: webDir,
  stdio: "inherit",
  shell: true,
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
