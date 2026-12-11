// `/api/setup` sözleşmesi (Ayarlar sayfası ve karşılama ekranı aynı uçla konuşur): kurulum.json'un
// arayüzde düzenlenen alanları, İngilizce adlarla. Saf fonksiyonlar; dosya okuma/yazma çağıranda.
import { z } from "zod";
import {
  WORKER_COUNT_MAX,
  WORKER_COUNT_MIN,
  defaultRoleName,
  displayUserName,
  duplicateWorkerNames,
  withPoolNames,
  workerModelKey,
  type Setup,
} from "./kurulum";
import { WORKER_MODEL_KEYS, type WorkerModelKey } from "./models";

export type SetupLanguage = "en" | "tr";

export interface SetupView {
  ownerName: string;
  /** Ekibin kullanıcıya hitabı; boş metin = `ownerName` kullanılır. */
  addressAs: string;
  /** Arayüz dili (her cihaz aynı dili görür). */
  language: SetupLanguage;
  /** `calisan1..calisanN` → görünen ad (ayarda yoksa varsayılan ad). */
  teamNames: Record<string, string>;
  usageGoals: string[];
  onboardingDone: boolean;
  /** Ek alan: adın yanında görünen unvan (boş olabilir). */
  title: string;
  /** Çalışan (ajan) sayısı; Ayarlar'dan 2–12. */
  workerCount: number;
  /** `calisan1..calisanN` → model anahtarı (`opus`, `sonnet`, `fable`, `haiku`). */
  teamModels: Record<string, WorkerModelKey>;
}

/** Çalışan rol kimlikleri (`calisan1..n`); koordinatör ad değiştirmez. */
export function workerRoles(setup: Pick<Setup, "ekip">): string[] {
  return Array.from({ length: setup.ekip.calisanSayisi }, (_, i) => `calisan${i + 1}`);
}

export function setupView(setup: Setup, language: SetupLanguage): SetupView {
  const teamNames: Record<string, string> = {};
  const teamModels: Record<string, WorkerModelKey> = {};
  for (const role of workerRoles(setup)) {
    teamNames[role] = setup.ekip.adlar[role] ?? defaultRoleName(role, language);
    teamModels[role] = workerModelKey(setup.ekip, role);
  }
  return {
    ownerName: displayUserName(setup.kullanici.ad, language),
    addressAs: setup.kullanici.hitap,
    language,
    teamNames,
    usageGoals: [...setup.usageGoals],
    onboardingDone: setup.durum === "hazir",
    title: setup.kullanici.unvan,
    workerCount: setup.ekip.calisanSayisi,
    teamModels,
  };
}

/** Görünmeyen kontrol karakteri var mı (`allow`: izin verilen karakterler, ör. sekme ve satır sonu). */
export function hasControlChars(s: string, allow = ""): boolean {
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if ((c < 0x20 || c === 0x7f) && !allow.includes(ch)) return true;
  }
  return false;
}

const name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .refine((s) => !hasControlChars(s), "control characters are not allowed");

/** PUT gövdesi: her alan isteğe bağlı (yalnız gönderilen değişir); bilinmeyen alan reddedilir. */
export const setupPatchSchema = z
  .object({
    ownerName: name.optional(),
    addressAs: z.union([name, z.literal("")]).optional(),
    language: z.enum(["en", "tr"]).optional(),
    teamNames: z.record(z.string().regex(/^calisan\d{1,2}$/), name.max(40)).optional(),
    usageGoals: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    onboardingDone: z.boolean().optional(),
    title: z.union([name.max(80), z.literal("")]).optional(),
    workerCount: z.number().int().min(WORKER_COUNT_MIN).max(WORKER_COUNT_MAX).optional(),
    teamModels: z
      .record(z.string().regex(/^calisan\d{1,2}$/), z.enum(WORKER_MODEL_KEYS))
      .optional(),
  })
  .strict();

export type SetupPatch = z.infer<typeof setupPatchSchema>;

export type SetupPatchResult = { ok: true; kurulum: Setup } | { ok: false; error: string };

/**
 * Doğrulanmış yamayı kuruluma uygular (girdi değişmez). Kurulumda olmayan çalışan rolü hata verir.
 * Dil kurulumun `dil` alanına da yazılır; arayüz dilinin asıl kaydını çağıran tutar.
 */
export function applySetupPatch(setup: Setup, patch: SetupPatch): SetupPatchResult {
  const newValue: Setup = structuredClone(setup);
  // Sayı önce uygulanır: aynı yamadaki ad/model yeni ekibe göre doğrulanır. 7. ve sonraki çalışanlar
  // adını hazır listeden alır (kayıtlı adı olan korur; sayı azalıp yeniden artınca ad geri gelir).
  if (patch.workerCount !== undefined) {
    newValue.ekip.calisanSayisi = patch.workerCount;
    newValue.ekip = withPoolNames(newValue.ekip);
  }
  const roles = new Set(workerRoles(newValue));
  const unknown = [
    ...Object.keys(patch.teamNames ?? {}),
    ...Object.keys(patch.teamModels ?? {}),
  ].filter((r) => !roles.has(r));
  if (unknown.length) return { ok: false, error: `unknown team role: ${unknown.join(", ")}` };

  if (patch.ownerName !== undefined) newValue.kullanici.ad = patch.ownerName;
  if (patch.addressAs !== undefined) newValue.kullanici.hitap = patch.addressAs;
  if (patch.title !== undefined) newValue.kullanici.unvan = patch.title;
  if (patch.language !== undefined) newValue.dil = patch.language;
  if (patch.teamNames) {
    newValue.ekip.adlar = { ...newValue.ekip.adlar, ...patch.teamNames };
    // İki çalışan aynı adı taşıyamaz (koordinatör ve bildirimler adla ayırır).
    const duplicate = duplicateWorkerNames(newValue.ekip, newValue.dil);
    if (duplicate.length)
      return { ok: false, error: `duplicate team name: ${duplicate.join(", ")}` };
  }
  if (patch.teamModels) newValue.ekip.modeller = { ...newValue.ekip.modeller, ...patch.teamModels };
  if (patch.usageGoals !== undefined) newValue.usageGoals = [...new Set(patch.usageGoals)];
  if (patch.onboardingDone !== undefined)
    newValue.durum = patch.onboardingDone ? "hazir" : "kurulmadi";
  return { ok: true, kurulum: newValue };
}
