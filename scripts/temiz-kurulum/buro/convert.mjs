// Büro sürümü: temiz kurulum kopyasını Excel/rapor ağırlıklı büro işine çevirir (pack.mjs --tur buro).
// Canlı sisteme dokunmaz; yalnız paketleme sırasında geçici kopyada uygulanır. Kurallar kaynağı değişirse
// sessizce boşa düşmesin diye her kural eşleşmeyi doğrular (test: convert.test.mjs).
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const OFFICE_FOLDER = dirname(fileURLToPath(import.meta.url));
export const PROMPTS = join(OFFICE_FOLDER, "istemler");

/** Kaynak metin değişiklikleri: { dosya, bul (RegExp), yeni, neden }. */
export const RULES = [
  {
    // Varsayılan sayı; kullanıcı Ayarlar'dan değiştirebilir.
    dosya: "packages/shared/src/kurulum.ts",
    bul: /export const DEFAULT_WORKER_COUNT = \d+;/,
    yeni: "export const DEFAULT_WORKER_COUNT = 2;",
    neden:
      "Koordinatör + 2 asistan: büro işi sıralı, iki bağımsız iş yeter; kullanım ve ekran sade kalır.",
  },
  {
    // Görünen adlar kurulum ayarından gelir; ayarda ad yoksa kullanılan varsayılan değişir.
    dosya: "packages/shared/src/kurulum.ts",
    bul: /return lang === "en" \? `Agent \$\{n\}` : `Çalışan \$\{n\}`;/,
    yeni: 'return lang === "en" ? `Assistant ${n}` : `Asistan ${n}`;',
    neden: "Kurumsal, nötr adlar.",
  },
  {
    dosya: "packages/shared/src/team.ts",
    bul: /export const OLD_ROLES: Readonly<Record<string, string>> = \{[^}]*\};/,
    yeni: "export const OLD_ROLES: Readonly<Record<string, string>> = {};",
    neden: "Eski uzman adları bu sürümde hiç olmadı.",
  },
];

/** Büro istemleri: packages/prompts altında bu dosyalar yerine geçer; playbooks tamamen değişir. */
export function officePromptFiles() {
  const result = [];
  for (const alt of ["team", "playbooks"])
    for (const name of readdirSync(join(PROMPTS, alt)))
      result.push({ kaynak: join(PROMPTS, alt, name), hedef: `packages/prompts/${alt}/${name}` });
  return result;
}

/**
 * Kopyaya uygular. `yaz(hedefYol, kaynakDosya)` istem dosyalarını yazar (paketleyici taramadan geçirir).
 * Döndürür: uygulanan kural sayısı. Eşleşmeyen kural hata fırlatır.
 */
export function applyOffice(system, write) {
  for (const k of RULES) {
    const path = join(system, k.dosya);
    const text = readFileSync(path, "utf8");
    if (!k.bul.test(text)) throw new Error(`Büro kuralı eşleşmedi: ${k.dosya} ${k.bul}`);
    writeFileSync(path, text.replace(k.bul, k.yeni));
  }
  const taskTypes = join(system, "packages", "prompts", "playbooks");
  if (existsSync(taskTypes)) rmSync(taskTypes, { recursive: true, force: true });
  for (const { kaynak: source, hedef: target } of officePromptFiles()) write(target, source);
  writeFileSync(join(system, "TUR.txt"), "buro\n");
  return RULES.length;
}
