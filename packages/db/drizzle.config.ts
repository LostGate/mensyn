import { defineConfig } from "drizzle-kit";

// Migrasyon üretimi (drizzle-kit generate) veritabanına bağlanmaz; url yalnızca
// drizzle-kit'in kendi komutları için verilir. Çalışma zamanında migrasyonu koordinatör uygular.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    // DB_PATH yoksa ana checkout düzeni varsayılır: <kök>/sistem/packages/db → <kök>/veri.
    url: process.env.DB_PATH ?? "../../../veri/workspace.db",
  },
  strict: true,
  verbose: true,
});
