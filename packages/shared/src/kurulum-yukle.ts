// `<veri>\kurulum.json` oluşturma ve yazma (yalnız node). Okuma çekirdeği ve şema `kurulum.ts`'te.
// Dosya yoksa (eski kurulumdan çıkarılanlarla) oluşturulur; bozuksa açılış durmaz, dosya ezilmez.
import { existsSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  userAddress,
  setupResolve,
  setupFile,
  setupRead,
  setupCacheReset,
  setupSchema,
  type Setup,
  type SetupInput,
  type SetupLocation,
} from "./kurulum";

export {
  setupFile as kurulumDosyasi,
  setupRead as kurulumOku,
  setupCacheReset as kurulumOnbellekSifirla,
  setupDataFolder as kurulumVeriKlasoru,
  type SetupLocation as KurulumKonumu,
} from "./kurulum";

/**
 * İlk oluşturmada eski kurulumdan çıkarılabilen değerler. Ayar dosyası gelmeden önce kişinin
 * profili `<veri>\<ad>-profili.md` adıyla duruyordu; adı oradan alınır.
 */
export function oldFromSetupInput(data: string): SetupInput {
  let files: string[];
  try {
    files = readdirSync(data);
  } catch {
    return {};
  }
  const profile = files
    .map((d) => /^([a-zçğıöşü]+)-profili\.md$/i.exec(d)?.[1])
    .find((name): name is string => Boolean(name) && name !== "kullanici");
  if (!profile) return {};
  const name = profile.charAt(0).toLocaleUpperCase("tr-TR") + profile.slice(1);
  return { kullanici: { ad: name }, yollar: { profil: `${profile}-profili.md` } };
}

/** Dosyayı atomik yazar (geçici dosya + yeniden adlandırma). */
export function setupWrite(setup: SetupInput, location: SetupLocation = {}): Setup {
  const path = setupFile(location);
  const right = setupSchema.parse(setup);
  if (!path)
    throw new Error("Kurulum dosyası yazılamadı: veri klasörü bilinmiyor (WORKSPACE_ROOT).");
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(right, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
  setupCacheReset(false);
  return right;
}

/**
 * Kurulumu okur; dosya yoksa eski kurulumdan çıkarılanlarla oluşturur (koordinatör açılışı,
 * `GET /api/kurulum`). Salt okuma için `kurulumOku`/`aktifKurulum` yeter.
 */
export function setupLoad(location: SetupLocation = {}): Setup {
  const path = setupFile(location);
  if (!path) return setupResolve({}).kurulum;
  if (existsSync(path)) return setupRead(location);

  const data = dirname(path);
  const input = oldFromSetupInput(data);
  if (!existsSync(data)) return setupResolve(input).kurulum;
  try {
    return setupWrite(input, location);
  } catch (error) {
    console.warn(
      `[kurulum] ${path}: oluşturulamadı (${error instanceof Error ? error.message : String(error)}) — varsayılan ayarlarla devam ediliyor.`,
    );
    return setupResolve(input).kurulum;
  }
}

/** Ekibe ve istemlere giden hitap; dosya yoksa oluşturur. */
export function setupAddress(location: SetupLocation = {}): string {
  return userAddress(setupLoad(location));
}
