// Migrasyon klasörü yolu. Yalnızca Node tarafında (koordinatör, CLI, testler) kullanılır;
// web paketi bunu içe aktarmaz, çünkü paketleyici dosya yolunu çözemez.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** Bu paketin `drizzle/` klasörü. */
export function defaultMigrationsFolder(): string {
  return resolve(import.meta.dirname, "../drizzle");
}

const BREAK = "--> statement-breakpoint";
/** Tohum satırları örnek veriyle değişen göçler → `test-fixtures/` dosyası. */
const EXAMPLE_SEEDS: Record<string, string> = {
  "0019_yapilacaklar": "yapilacaklar.sql",
  "0020_yol_haritasi": "yol-haritasi.sql",
};
let example: string | undefined;

/**
 * Testler için göç klasörü: 0019/0020'deki tohum satırlarının (INSERT) yerine kişisel olmayan örnek veri
 * (`test-fixtures/`; kimlik, sıra, durum ve tarih yapısı aynı). Gerçek göçte tohum olsa da olmasa da
 * (açık kaynak kopyasında yok) testler aynı veriyi görür. Süreç başına bir kez kurulur.
 */
export function exampleMigrationsFolder(): string {
  if (example && existsSync(example)) return example;
  const dir = mkdtempSync(join(tmpdir(), "ws-goc-ornek-"));
  cpSync(defaultMigrationsFolder(), dir, { recursive: true });
  for (const [tag, fixture] of Object.entries(EXAMPLE_SEEDS)) {
    const file = join(dir, `${tag}.sql`);
    const schema = readFileSync(file, "utf8")
      .split(BREAK)
      .filter((part) => !/^\s*INSERT\s/i.test(part))
      .join(BREAK)
      .replace(new RegExp(`(?:\\s*${BREAK})*\\s*$`), "");
    const rows = readFileSync(resolve(import.meta.dirname, "../test-fixtures", fixture), "utf8");
    writeFileSync(file, `${schema}${BREAK}\n${rows}`);
  }
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  example = dir;
  return dir;
}
