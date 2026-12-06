// `npm test -- --changed <taban>` (teslimin artımlı test koşusu) için: vitest yalnız modül grafiğini
// izler. İstem .md'leri (packages/prompts) içe aktarılmaz, çalışma anında dosya olarak okunur; değişince
// --changed hiçbir testi seçmiyordu, bu yüzden packages/prompts/ tamamı tam takımı tetikliyordu
// (check-record.ts CORE_FILES). Artık değişen veri dosyası, onu okuyan modüller de değişmiş sayılarak
// `vitest related` ile koşulur: yalnız o modüllere dayanan testler.

/** Çalışma anında okunan veri dosyaları → onları okuyan modüller (depo köküne göre). */
export const RUNTIME_DATA = /^packages\/prompts\/(?!src\/).+\.md$/;
export const RUNTIME_READERS = [
  "packages/prompts/src/index.ts",
  "apps/coordinator/src/brain.ts",
  "apps/coordinator/src/team/terminals.ts",
  "apps/coordinator/src/index.ts",
  "scripts/instruction-scan.mjs",
  "scripts/temiz-kurulum/buro/convert.mjs",
];

const normalize = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/** `--changed <taban>` değerini döner (yoksa null). */
export function changedBase(args) {
  const i = args.indexOf("--changed");
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith("-")) return args[i + 1];
  const eq = args.find((a) => a.startsWith("--changed="));
  return eq ? eq.slice("--changed=".length) : null;
}

/**
 * Değişen dosyalar arasında çalışma anında okunan veri dosyası varsa vitest argümanlarını
 * `related <değişenler + okuyucular> --run …` biçimine çevirir; yoksa null (argümanlar aynen kalır).
 * @param {string[]} args vitest'e giden argümanlar (`run` komutu hariç)
 * @param {string[]} changed vitest'in --changed için kullandığı liste (depo köküne göre)
 */
export function relatedArgs(args, changed) {
  const files = changed.map(normalize);
  if (!files.some((f) => RUNTIME_DATA.test(f))) return null;
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--changed") {
      if (args[i + 1] && !args[i + 1].startsWith("-")) i++;
      continue;
    }
    if (args[i].startsWith("--changed=")) continue;
    rest.push(args[i]);
  }
  return ["related", ...new Set([...files, ...RUNTIME_READERS]), "--run", ...rest];
}
