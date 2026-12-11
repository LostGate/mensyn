// Kurulum ayarı (genel sürüm Aşama 1): kişiye özel her değer (ad, unvan, yollar, ekip görünen adları,
// proje kısayolları) koddan çıkıp tek dosyada durur: `<veri>\kurulum.json` (git dışı).
// Bu modül web paketine (tarayıcı) de girer: node:fs'i içe aktarmaz. Etkin kurulum (`aktifKurulum`)
// sırayla: Next'in derlemede gömdüğü `process.env.WORKSPACE_SETUP` (istemci ve sunucu çizimi aynı
// değeri görür), node süreçlerinde `<veri>\kurulum.json` (process.getBuiltinModule ile eşzamanlı),
// yoksa varsayılan. Dosyayı oluşturan/yazan taraf `kurulum-yukle.ts` (yalnız node).
import { dataPlaceResolve, placeResolve } from "./yerlesim.mjs";
import { z } from "zod";
import { caseSuffix, type CaseSuffix } from "./tr-ek";
import { WORKER_MODEL_KEYS, type WorkerModelKey } from "./models";
// Yalnız tip: derlemede silinir, tarayıcı paketine node:fs girmez.
import type * as NodeFsModule from "node:fs";
import type * as NodePathModule from "node:path";

export const SETUP_FILE = "kurulum.json";
export const SETUP_VERSION = 1;

/** Varsayılan çalışan sayısı; kurulumda `ekip.calisanSayisi` ile değişir. */
export const DEFAULT_WORKER_COUNT = 6;
/** Ayarlar'dan seçilebilen aralık (şema eski kayıt için 1'i de okur). */
export const WORKER_COUNT_MIN = 2;
export const WORKER_COUNT_MAX = 12;
/** Hazır listeden ad alan ilk çalışan (ilk altısının adı kurulumda ya da karşılamada verilir). */
export const POOL_NAMES_FROM = 7;

/**
 * Hazır ad listesi: 7. çalışandan sonrakiler, sayı artınca sırayla buradan ad alır (başka çalışanın
 * kullandığı ad atlanır). İlk altısı eski varsayılan ekip adlarıdır; liste en çok çalışan sayısından uzun.
 */
export const WORKER_NAME_POOL: readonly string[] = [
  "Pixel",
  "Byte",
  "Nova",
  "Luna",
  "Bolt",
  "Mochi",
  "Kiwi",
  "Echo",
  "Zest",
  "Onyx",
  "Juno",
  "Flux",
  "Rio",
  "Sage",
  "Tofu",
  "Nori",
  "Pico",
  "Vega",
];

const text = z.string().trim();

export const userSchema = z.object({
  /** Arayüzde görünen ad. */
  ad: text.min(1).default("Kullanıcı"),
  /** Ekibe ve istemlere giden hitap; boşsa `ad`. */
  hitap: text.default(""),
  /** Arayüzde adın altındaki unvan; boş olabilir. */
  unvan: text.default(""),
});

export const pathsSchema = z.object({
  /** Workspace kökü; yoksa `.env WORKSPACE_ROOT`, o da yoksa deponun bir üstü. */
  kok: text.min(1).optional(),
  /** Diğerleri kökten türer (`<kök>\veri`, `<kök>\projeler` …); yalnız farklıysa yazılır. */
  veri: text.min(1).optional(),
  projeler: text.min(1).optional(),
  gecici: text.min(1).optional(),
  referanslar: text.min(1).optional(),
  raporlar: text.min(1).optional(),
  /** Zevk/standart profil dosyasının veri klasöründeki adı (varsayılan `kullanici-profili.md`). */
  profil: text.min(1).optional(),
});

export const teamSchema = z.object({
  calisanSayisi: z.number().int().min(1).max(12).default(DEFAULT_WORKER_COUNT),
  /** Rol kimliği → görünen ad (ör. `calisan1` → "Ada"). Eksik rol varsayılan adı alır. */
  adlar: z.record(z.string(), text.min(1)).default({}),
  /** Zor işlerin verildiği çalışan (ör. `calisan6`); `modeller`de kaydı yoksa Fable'da çalışır. */
  zorIsCalisani: text.min(1).optional(),
  /** Rol kimliği → model anahtarı (Ayarlar). Kaydı olmayan rol varsayılanı alır (`workerModelKey`). */
  modeller: z.record(z.string(), z.enum(WORKER_MODEL_KEYS)).default({}),
});

export type TeamSetup = z.infer<typeof teamSchema>;

/** Çalışanın model anahtarı: ayardaki seçim, yoksa zor iş çalışanı Fable, diğerleri Opus. */
export function workerModelKey(team: TeamSetup, role: string): WorkerModelKey {
  return team.modeller[role] ?? (team.zorIsCalisani === role ? "fable" : "opus");
}

const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase("tr-TR") === b.trim().toLocaleLowerCase("tr-TR");

/**
 * 7. ve sonraki çalışanlardan adı olmayanlara hazır listeden sırayla ad verir (girdi değişmez).
 * Kullanılan ad atlanır; liste biterse rol varsayılan adıyla ("Çalışan n") kalır.
 */
export function withPoolNames(team: TeamSetup): TeamSetup {
  const names = { ...team.adlar };
  for (let n = POOL_NAMES_FROM; n <= team.calisanSayisi; n++) {
    const role = `calisan${n}`;
    if (names[role]) continue;
    const used = Object.values(names);
    const free = WORKER_NAME_POOL.find((ad) => !used.some((u) => sameName(u, ad)));
    if (free) names[role] = free;
  }
  return { ...team, adlar: names };
}

/** Aynı görünen adı taşıyan çalışanlar (büyük/küçük harf ayrımsız); çakışma yoksa boş. */
export function duplicateWorkerNames(team: TeamSetup, lang: RoleNameLanguage = "tr"): string[] {
  const seen = new Map<string, string>();
  const dup = new Set<string>();
  for (let n = 1; n <= team.calisanSayisi; n++) {
    const role = `calisan${n}`;
    const name = (team.adlar[role] ?? defaultRoleName(role, lang))
      .trim()
      .toLocaleLowerCase("tr-TR");
    if (seen.has(name)) dup.add(role);
    else seen.set(name, role);
  }
  return [...dup];
}

export const projectShortcutSchema = z.object({
  ad: text.min(1),
  /** Açılacak adres ya da dosya yolu. */
  hedef: text.min(1),
  /** lucide simgesi adı (isteğe bağlı). */
  simge: text.min(1).optional(),
});

export const projectsSchema = z.object({
  kisayollar: z.array(projectShortcutSchema).default([]),
  /** Proje slug'ı → video kontrol profili adı. */
  videoProfilleri: z.record(z.string(), text.min(1)).default({}),
  /** Referans etiketi → anahtar kelimeler (referans bul eşlemesi). */
  referansEtiketleri: z.record(z.string(), z.array(text.min(1))).default({}),
});

/**
 * Arayüz özellik bayrakları. `sesliMod`: sesli konuşma modunun girişleri (düğme, kısayollar, PageUp)
 * görünür olur ve sohbet kutusundaki dikte düğmesinin yerini alır. Kapalıyken (varsayılan) kod
 * yerinde durur, yalnız giriş yolları gizlidir (2026-12-03 kararı: şimdilik yalnız dikte).
 */
/** Kurulum modları (`setup.json` `mode`). */
export const INSTALL_MODES = ["user", "developer"] as const;

export const featuresSchema = z.object({
  sesliMod: z.boolean().default(false),
});

export const setupSchema = z.object({
  surum: z.literal(SETUP_VERSION).default(SETUP_VERSION),
  /** `kurulmadi`: ilk açılış (Aşama 3 kurulum ekranı tetiği); sistem varsayılanlarla çalışır. */
  durum: z.enum(["kurulmadi", "hazir"]).default("kurulmadi"),
  kullanici: userSchema.prefault({}),
  dil: z.enum(["tr", "en"]).default("tr"),
  yollar: pathsSchema.prefault({}),
  ekip: teamSchema.prefault({}),
  projeler: projectsSchema.prefault({}),
  ozellikler: featuresSchema.prefault({}),
  /** Karşılama ekranında seçilen kullanım amaçları (ör. "kod", "tasarım"); ayarlardan değişir. */
  usageGoals: z.array(text.min(1).max(200)).max(20).default([]),
  /**
   * Kurulum modu (Mensyn güncelleme mimarisi): `user` çekirdek ana depodan gelir, ekip `extensions\`
   * katmanına yazar; `developer` ekip çekirdeği geliştirir (bugünkü akış). Alan yoksa `developer`:
   * eski kurulumun davranışı değişmez. Yeni kurulum `user` yazar (scripts/setup-files.mjs).
   */
  mode: z.enum(INSTALL_MODES).default("developer"),
});

/** Kurulum modunun değerleri. */
export type InstallMode = (typeof INSTALL_MODES)[number];

/** Doğrulanmış, varsayılanları doldurulmuş kurulum. */
export type Setup = z.infer<typeof setupSchema>;
/** Dosyaya yazılan / kurulum ekranından gelen ham biçim (her alan isteğe bağlı). */
export type SetupInput = z.input<typeof setupSchema>;

/** Hiçbir alan verilmemiş kurulum: yeni kullanıcının ilk hâli. */
export function defaultSetup(): Setup {
  return setupSchema.parse({});
}

export type SetupReading =
  { ok: true; kurulum: Setup } | { ok: false; kurulum: Setup; hata: string };

/**
 * Ham değeri doğrular. Geçersizse açılış durmaz: varsayılan kurulum + okunur hata döner
 * (çağıran uyarı basar, dosyayı ezmez).
 */
export function setupResolve(raw: unknown): SetupReading {
  const result = setupSchema.safeParse(raw);
  if (result.success) return { ok: true, kurulum: result.data };
  const error = result.error.issues
    .map((i) => `${i.path.join(".") || "(kök)"}: ${i.message}`)
    .join("; ");
  return { ok: false, kurulum: defaultSetup(), hata: error };
}

/** Rol kimlikleri: koordinatör + `calisan1..n`. */
export function teamRoles(setup: Pick<Setup, "ekip">): string[] {
  return [
    "koordinator",
    ...Array.from({ length: setup.ekip.calisanSayisi }, (_, i) => `calisan${i + 1}`),
  ];
}

/** Varsayılan adların dili (arayüz dili; terim sözlüğü: Çalışan → Agent). */
export type RoleNameLanguage = "en" | "tr";

/**
 * Etkin arayüz dili: web sunucusunda `globalThis.__wsDil` (web lib/language.ts yazar), tarayıcıda
 * `<html lang>`; ikisi de yoksa (koordinatör süreci, istemler) Türkçe.
 */
export function activeRoleLanguage(): RoleNameLanguage {
  const g = globalThis as { __wsDil?: unknown; document?: { documentElement?: { lang?: string } } };
  if (g.__wsDil === "en" || g.__wsDil === "tr") return g.__wsDil;
  const lang = g.document?.documentElement?.lang;
  return lang === "en" ? "en" : "tr";
}

/** Ayarda adı olmayan rolün görünen adı, arayüz dilinde. */
export function defaultRoleName(
  role: string,
  lang: RoleNameLanguage = activeRoleLanguage(),
): string {
  if (role === "koordinator") return lang === "en" ? "Coordinator" : "Koordinatör";
  const n = /^calisan(\d+)$/.exec(role)?.[1];
  if (!n) return role;
  return lang === "en" ? `Agent ${n}` : `Çalışan ${n}`;
}

/** Temiz kurulumdaki yer tutucu kullanıcı adı (şema varsayılanı "Kullanıcı" ya da İngilizcesi). */
const PLACEHOLDER_USER = /^(kullanıcı|kullanici|user)$/i;

export function isPlaceholderUserName(name: string): boolean {
  return PLACEHOLDER_USER.test(name.trim());
}

/** Arayüzde görünen kullanıcı adı: ad girilmemişse (yer tutucu) arayüz dilinde varsayılan. */
export function displayUserName(
  name: string,
  lang: RoleNameLanguage = activeRoleLanguage(),
): string {
  if (!isPlaceholderUserName(name)) return name;
  return lang === "en" ? "User" : "Kullanıcı";
}

/** Ekip görünen adları: her rol için ayardaki ad, yoksa arayüz dilinde varsayılan. */
export function teamNames(
  setup: Pick<Setup, "ekip">,
  lang: RoleNameLanguage = activeRoleLanguage(),
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const role of teamRoles(setup))
    names[role] = setup.ekip.adlar[role] ?? defaultRoleName(role, lang);
  return names;
}

/** Ekibe ve istemlere giden hitap (`hitap` boşsa `ad`). */
export function userAddress(setup: Pick<Setup, "kullanici">): string {
  return setup.kullanici.hitap || setup.kullanici.ad;
}

/**
 * Arayüze giden görünüm (`GET /api/kurulum`, `useKurulum()`): yollar ve iç ayrıntılar yok,
 * ekip adları her rol için çözülmüş.
 */
export interface ClientSetupView {
  durum: Setup["durum"];
  dil: Setup["dil"];
  kullanici: { ad: string; hitap: string; unvan: string };
  ekip: {
    calisanSayisi: number;
    adlar: Record<string, string>;
    zorIsCalisani: string | null;
    /** Her çalışanın model anahtarı (çözülmüş; eski sunucu göndermez). */
    modeller?: Record<string, WorkerModelKey>;
    /** Ekipten çıkarılmış rollerin kayıtlı adları (çıkmakta olan ajanın kartı adını korur). */
    ekipDisiAdlar?: Record<string, string>;
  };
  projeler: { kisayollar: Setup["projeler"]["kisayollar"] };
  ozellikler: Setup["ozellikler"];
}

export function clientSetupView(
  setup: Setup,
  lang: RoleNameLanguage = activeRoleLanguage(),
): ClientSetupView {
  return {
    durum: setup.durum,
    dil: setup.dil,
    kullanici: {
      ad: displayUserName(setup.kullanici.ad, lang),
      // Ad girilmemişse selamlama adsız ("Good afternoon"); yer tutucu ad hiç gösterilmez.
      hitap: isPlaceholderUserName(userAddress(setup)) ? "" : userAddress(setup),
      unvan: setup.kullanici.unvan,
    },
    ekip: {
      calisanSayisi: setup.ekip.calisanSayisi,
      adlar: teamNames(setup, lang),
      zorIsCalisani: setup.ekip.zorIsCalisani ?? null,
      modeller: Object.fromEntries(
        teamRoles(setup)
          .filter((r) => r !== "koordinator")
          .map((r) => [r, workerModelKey(setup.ekip, r)]),
      ),
      ekipDisiAdlar: Object.fromEntries(
        Object.entries(setup.ekip.adlar).filter(([r]) => !teamRoles(setup).includes(r)),
      ),
    },
    projeler: { kisayollar: setup.projeler.kisayollar },
    ozellikler: { sesliMod: setup.ozellikler.sesliMod },
  };
}

// ---------------------------------------------------------------------------------------------
// Etkin kurulum (eşzamanlı okuma)

type NodeFs = typeof NodeFsModule;
type NodePath = typeof NodePathModule;

/** node yerleşik modülü; tarayıcıda (ya da getBuiltinModule yoksa) null. Paketleyici fs'i görmez. */
function builtin<T>(name: string): T | null {
  const p = (globalThis as { process?: { getBuiltinModule?: (name: string) => unknown } }).process;
  return typeof p?.getBuiltinModule === "function" ? (p.getBuiltinModule(name) as T) : null;
}

export interface SetupLocation {
  /** Ortam; varsayılan `process.env`. */
  env?: Record<string, string | undefined>;
}

const processEnv = (): Record<string, string | undefined> =>
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Veri klasörü: `SETUP_DATA` > `WORKSPACE_ROOT\veri` > `DB_PATH` klasörü. Hiçbiri yoksa (ya da
 * tarayıcıdaysa) null: varsayılan kurulumla çalışılır, dosya yazılmaz.
 */
export function setupDataFolder({ env = processEnv() }: SetupLocation = {}): string | null {
  const path = builtin<NodePath>("node:path");
  if (!path) return null;
  const explicit = env.SETUP_DATA ?? env.KURULUM_VERI;
  if (explicit) return path.resolve(explicit);
  if (env.WORKSPACE_ROOT) return placeResolve(path.resolve(env.WORKSPACE_ROOT), "veri");
  if (env.DB_PATH) return path.dirname(path.resolve(env.DB_PATH));
  return null;
}

export function setupFile(location: SetupLocation = {}): string | null {
  const data = setupDataFolder(location);
  const path = builtin<NodePath>("node:path");
  // kurulum.json · setup.json (yeni ad): diskte hangisi varsa
  return data && path ? dataPlaceResolve(data, SETUP_FILE) : null;
}

/** Dosya durumu en sık bu aralıkta yeniden denetlenir (ekip adı döngülerde çok sorulur). */
const AUDIT_MS = 1000;
let cache: {
  yol: string;
  ortam: string;
  mtimeMs: number;
  denetlendi: number;
  kurulum: Setup;
} | null = null;

/** Yolu belirleyen ortam değerleri: değişmedikçe denetim aralığında yol yeniden çözülmez. */
const locationKey = ({ env = processEnv() }: SetupLocation): string =>
  [env.SETUP_DATA, env.KURULUM_VERI, env.WORKSPACE_ROOT, env.DB_PATH].join("|");
const warned = new Set<string>();

function warn(path: string, message: string): void {
  const key = `${path}|${message}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[kurulum] ${path}: ${message} — varsayılan ayarlarla devam ediliyor.`);
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * `<veri>\kurulum.json`'u okur (oluşturmaz). Dosya değişmedikçe önbellekten döner. Yoksa, okunamazsa
 * ya da geçersizse varsayılan kurulum (bozuk dosya için bir kez uyarı).
 */
export function setupRead(location: SetupLocation = {}): Setup {
  const fs = builtin<NodeFs>("node:fs");
  const now = Date.now();
  // Yol çözümü klasörleri yoklar (existsSync); ekip döngüleri bunu saniyede yüzlerce kez soruyordu.
  const key = locationKey(location);
  if (fs && cache?.ortam === key && now - cache.denetlendi < AUDIT_MS) return cache.kurulum;
  const path = setupFile(location);
  if (!fs || !path) return defaultSetup();

  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(path).mtimeMs;
  } catch {
    cache = null;
    return defaultSetup();
  }
  if (cache?.yol === path && cache.mtimeMs === mtimeMs) {
    cache.denetlendi = now;
    cache.ortam = key;
    return cache.kurulum;
  }

  let setup: Setup;
  try {
    const text = fs.readFileSync(path, "utf8");
    const result = setupResolve(JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text));
    if (!result.ok) warn(path, `geçersiz alan: ${result.hata}`);
    setup = result.kurulum;
  } catch (error) {
    warn(path, `okunamadı (${errorText(error)})`);
    setup = defaultSetup();
  }
  cache = { yol: path, ortam: key, mtimeMs, denetlendi: now, kurulum: setup };
  return setup;
}

/** Testler ve yazıcı için: önbelleği (ve istenirse uyarı kaydını) boşaltır. */
export function setupCacheReset(includeWarnings = true): void {
  cache = null;
  embeddedCache = null;
  if (includeWarnings) warned.clear();
}

/** Next'in derlemede gömdüğü kurulum metni (next.config `env`); yoksa undefined. */
function embeddedSetupText(): string | undefined {
  try {
    // Düz `process.env.X` yazımı şart: Next bu ifadeyi derlemede değerle değiştirir.
    return process.env.WORKSPACE_SETUP ?? process.env.WORKSPACE_KURULUM;
  } catch {
    return undefined;
  }
}

let embeddedCache: { metin: string; kurulum: Setup } | null = null;

/**
 * Etkin kurulum: gömülü değer (web) > `<veri>\kurulum.json` (node) > varsayılan. Ad, unvan ve
 * ekip adı soran her kod bunu kullanır; dosya değişince node süreçleri bir saniye içinde görür.
 */
export function activeSetup(): Setup {
  const text = embeddedSetupText();
  if (text) {
    if (embeddedCache?.metin === text) return embeddedCache.kurulum;
    let raw: unknown = {};
    try {
      raw = JSON.parse(text);
    } catch {
      // Bozuk gömülü değer: varsayılan.
    }
    embeddedCache = { metin: text, kurulum: setupResolve(raw).kurulum };
    return embeddedCache.kurulum;
  }
  return setupRead();
}

/**
 * Etkin kurulumdaki hitap (ekibe/istemlere giden ad); `ek` verilirse hâl ekiyle:
 * `hitap()` → "Deniz", `hitap("in")` → "Deniz'in", `hitap("e")` → "Deniz'e".
 */
export function address(suffix?: CaseSuffix): string {
  const name = userAddress(activeSetup());
  return suffix ? caseSuffix(name, suffix) : name;
}

/** Hitap + varsa unvan parantezde: "Deniz (kullanıcının unvanı)" ya da yalnız "Deniz". */
export function addressTitled(): string {
  const k = activeSetup();
  const name = userAddress(k);
  return k.kullanici.unvan ? `${name} (${k.kullanici.unvan})` : name;
}

/** Rolün etkin kurulumdaki görünen adı. */
export function teamName(role: string): string {
  return activeSetup().ekip.adlar[role] ?? defaultRoleName(role);
}
