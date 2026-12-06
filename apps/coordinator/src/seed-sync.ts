// Çekirdek kural tohumunun eşitlenmesi (Mensyn güncelleme mimarisi, Aşama 1, 2026-12-06).
// Çekirdek varsayılanları `system/packages/prompts/{team,playbooks}`; kullanıcının kopyası
// `<veri>/knowledge/rules/{team,playbooks}`. Debian'ın conffile kuralı: kullanıcının değiştirmediği kopya
// yeni çekirdek sürümüne yükseltilir, değiştirdiği korunur. Hangi kopyanın "değiştirilmemiş" olduğu son
// eşitlemede yazılan özetlerden (`<rules>/.seed.json`) bilinir. Özet kaydı olmayan ve çekirdekten farklı
// dosya kullanıcının sayılır (eski kurulum güvenli tarafta kalır).
// Yalnız kullanıcı modunda koordinatör açılışında çalışır; geliştirici modunda (sahip) kural klasörü
// tek kaynaktır ve bu modül yalnız ilk kurulumda eksik dosyaları kopyalar (setupBrain).
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { FOLDERS, keyedResolve } from "@workspace/shared/yerlesim";

export const SEED_STATE_FILE = ".seed.json";
/** Eşitlenen alt klasörler (eski anahtar adlarıyla; diskte hangi ad varsa). */
const SUBS = ["ekip", "is-turleri"] as const;
const RULES_KEY = "veri/beyin/kurallar";

interface SeedState {
  version: 1;
  files: Record<string, string>;
}

export interface SeedSyncResult {
  /** Kullanıcıda yoktu, çekirdekten kopyalandı. */
  copied: string[];
  /** Kullanıcı değiştirmemişti, yeni çekirdek sürümüyle değişti. */
  updated: string[];
  /** Kullanıcı değiştirmiş; korunur (çekirdekte yeni sürüm var). */
  kept: string[];
}

const sha = (text: Buffer | string): string => createHash("sha256").update(text).digest("hex");

function readState(file: string): SeedState {
  try {
    const s = JSON.parse(readFileSync(file, "utf8")) as Partial<SeedState>;
    if (s && typeof s.files === "object" && s.files) return { version: 1, files: { ...s.files } };
  } catch {
    // yok ya da bozuk: boş durum (her dosya kullanıcının sayılır, yalnız eksikler kopyalanır)
  }
  return { version: 1, files: {} };
}

/** Çekirdekteki yeni ad → kullanıcı klasöründe aranacak eski ad (ör. common.md → ortak.md). */
function oldName(sub: string, name: string): string {
  const prefix = `${RULES_KEY}/${sub}/`;
  for (const [key, t] of Object.entries(FOLDERS))
    if (key.startsWith(prefix) && t.yeni === name && !key.slice(prefix.length).includes("/"))
      return key.slice(prefix.length);
  return name;
}

function writeAtomic(path: string, data: Buffer | string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, data);
  renameSync(temporary, path);
}

/**
 * Tohumu kullanıcı kural klasörüne eşitler. `onlyMissing`: yalnız eksik dosyaları kopyalar ve özetlerini
 * yazar, var olana dokunmaz (geliştirici modu / ilk kurulum).
 */
export function seedSync(
  seedDir: string,
  rulesDir: string,
  o: { onlyMissing?: boolean } = {},
): SeedSyncResult {
  const result: SeedSyncResult = { copied: [], updated: [], kept: [] };
  const stateFile = join(rulesDir, SEED_STATE_FILE);
  const state = readState(stateFile);
  let changed = false;
  for (const sub of SUBS) {
    const seedSub = keyedResolve(seedDir, RULES_KEY, sub);
    if (!existsSync(seedSub)) continue;
    for (const name of readdirSync(seedSub).sort()) {
      const seedFile = join(seedSub, name);
      if (!name.endsWith(".md") || !statSync(seedFile).isFile()) continue;
      const key = `${sub}/${name}`;
      const seed = readFileSync(seedFile);
      const seedHash = sha(seed);
      const userFile = keyedResolve(rulesDir, RULES_KEY, sub, oldName(sub, name));
      if (!existsSync(userFile)) {
        // Eksik dosya çekirdekteki adla, kullanıcının alt klasörüne (diskte hangi ad varsa) yazılır.
        const target = join(keyedResolve(rulesDir, RULES_KEY, sub), name);
        writeAtomic(target, seed);
        state.files[key] = seedHash;
        result.copied.push(target);
        changed = true;
        continue;
      }
      const userHash = sha(readFileSync(userFile));
      if (userHash === seedHash) {
        if (state.files[key] !== seedHash) {
          state.files[key] = seedHash;
          changed = true;
        }
      } else if (!o.onlyMissing && state.files[key] === userHash) {
        writeAtomic(userFile, seed);
        state.files[key] = seedHash;
        result.updated.push(userFile);
        changed = true;
      } else result.kept.push(userFile);
    }
  }
  if (changed) writeAtomic(stateFile, `${JSON.stringify(state, null, 2)}\n`);
  return result;
}
