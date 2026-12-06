// Kök .env dosyasını yükler ve doğrular. Yollar yalnızca buradan gelir (CLAUDE.md).
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { envSchema, type Env } from "@workspace/shared";
import { loadEnvFile } from "@workspace/shared/env-file";
import { pinSecurityDefaults } from "@workspace/shared/safe-defaults";
import { envFileFor } from "@workspace/shared/yerlesim";

export const repoRoot = resolve(import.meta.dirname, "../../..");

export function loadEnv(): Env {
  // <veri>\config\.env (yeni yer) ya da system\.env (taşınmamış kurulum)
  const envPath = envFileFor(repoRoot);
  if (existsSync(envPath)) {
    // Güvenlik anahtarları eksikse bir kez yazılır (eski kurulum eski davranışla sabitlenir).
    pinSecurityDefaults(envPath);
    loadEnvFile(envPath);
  }
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`.env is invalid or missing (${envPath}): ${issues}`);
  }
  return parsed.data;
}
