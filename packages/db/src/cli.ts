// Komut satırı: `npm run db:migrate` / `npm run db:seed`. Kök .env'i okur.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { envSchema } from "@workspace/shared";
import { loadEnvFile } from "@workspace/shared/env-file";
import { envFileFor } from "@workspace/shared/yerlesim";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { seed } from "./seed";

const envPath = envFileFor(resolve(import.meta.dirname, "../../.."));
if (existsSync(envPath)) {
  loadEnvFile(envPath);
}
const env = envSchema.parse(process.env);

const command = process.argv[2];
const { db, sqlite } = openDatabase({
  path: env.DB_PATH,
  migrationsFolder: defaultMigrationsFolder(),
});
console.log(`migrasyonlar uygulandı: ${env.DB_PATH}`);

if (command === "seed") {
  const result = seed(db, {
    workspaceRoot: env.WORKSPACE_ROOT,
    sampleProject: process.env.WORKSPACE_SAMPLE_PROJECT !== "0",
  });
  console.log(`seed: ${result.projects} proje, ${result.roles} rol eklendi`);
} else if (command !== "migrate") {
  console.error("kullanım: cli.ts migrate | seed");
  process.exitCode = 1;
}
sqlite.close();
