// Rol ve çağrı istemleri Markdown dosyalarında tutulur; çalışma zamanında okunur.
// Tohumda kişiye özel değer yazılmaz (genel sürüm Aşama 1): ad, unvan, kök yol ve çalışan adları
// `{{hitap}}`, `{{kok}}`, `{{calisanListesi}}` … yer tutucularıyla durur ve etkin kurulumdan dolar.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  activeSetup,
  workerNames,
  workerIds,
  teamName,
  teamModelSummary,
  caseSuffix,
  address,
  hardTaskWorkers,
} from "@workspace/shared";

export const PROMPT_NAMES = [
  "coordinator",
  "clarification",
  "planning",
  "software_engineer",
  "research_analyst",
  "qa_engineer",
  "chat",
  "document_guide",
  "fast_worker",
  "fast_qa",
  "mechanical_engineer",
  "electronics_engineer",
  "meeting",
] as const;
export type PromptName = (typeof PROMPT_NAMES)[number];

/** Kurulumdan dolan kişisel yer tutucular (kök hariç; o çağıranın köküne bağlı). */
export interface PersonalPromptValues {
  /** Ekibe giden hitap: "Deniz". */
  hitap: string;
  /** İlgi hâli: "Deniz'in". */
  hitapIn: string;
  /** Yönelme hâli: "Deniz'e". */
  hitapE: string;
  /** Unvan parantezde, başında boşlukla: " (Unvan)"; unvan yoksa boş. */
  unvanParantez: string;
  /** Çalışanların görünen adları sırayla: "Ada, Bora, …". */
  calisanListesi: string;
  /** Son çalışanın oturum adı (`calisan6`; liste `@calisan1` … `@{{sonCalisan}}` diye yazılır). */
  sonCalisan: string;
  /** Ekibin model özeti: "Ada, Bora: Opus 5.5 · Cem: Fable 5.2". */
  ekipModelleri: string;
  /** Fable'da çalışan (zor iş) çalışanların oturum adları (`calisan6`, virgülle); ayrım yoksa boş. */
  zorIsCalisani: string;
  /** Aynı çalışanların görünen adları; yoksa boş (`{{#zorIsCalisaniAdi}}…{{/zorIsCalisaniAdi}}` düşer). */
  zorIsCalisaniAdi: string;
  /** Tek zor iş çalışanının adı yönelme hâlinde ("Ada'ya"); birden çoksa adlar olduğu gibi. */
  zorIsCalisaniAdiE: string;
}

/** Etkin kurulumdan kişisel yer tutucu değerleri (her çağrıda taze: ayar değişince istem de değişir). */
export function personalPromptValues(): PersonalPromptValues {
  const title = activeSetup().kullanici.unvan;
  const hard = hardTaskWorkers();
  const hardNames = hard.map((id) => teamName(id));
  return {
    hitap: address(),
    hitapIn: address("in"),
    hitapE: address("e"),
    unvanParantez: title ? ` (${title})` : "",
    calisanListesi: workerNames().join(", "),
    sonCalisan: workerIds().at(-1) ?? "calisan1",
    ekipModelleri: teamModelSummary(),
    zorIsCalisani: hard.join(", "),
    zorIsCalisaniAdi: hardNames.join(", "),
    zorIsCalisaniAdiE:
      hardNames.length === 1 ? caseSuffix(hardNames[0]!, "e") : hardNames.join(", "),
  };
}

const PERSONAL_KEYS = new Set<string>([
  "hitap",
  "hitapIn",
  "hitapE",
  "unvanParantez",
  "calisanListesi",
  "sonCalisan",
  "ekipModelleri",
  "zorIsCalisani",
  "zorIsCalisaniAdi",
  "zorIsCalisaniAdiE",
] satisfies (keyof PersonalPromptValues)[]);

/**
 * `{{kok}}` için kök: açık `kok` > sohbet istemindeki `calisma_koku` > ekip yollarından
 * (`teamPromptValues`: `<kök>\data\temp`, eski düzende `<kök>\veri\gecici`) > `WORKSPACE_ROOT` >
 * kurulumdaki `yollar.kok`. Böylece kök, aynı istemdeki profil/geçici yollarıyla hep aynı kökten gelir.
 */
function rootValue(values: Record<string, string>): string | undefined {
  if (values.kok !== undefined) return values.kok;
  if (values.calisma_koku) return values.calisma_koku.replace(/[\\/]+$/, "");
  const temporary = values.gecici?.match(/^(.*)[\\/](?:veri[\\/]gecici|data[\\/]temp)$/);
  if (temporary) return temporary[1];
  return process.env.WORKSPACE_ROOT?.replace(/[\\/]+$/, "") || activeSetup().yollar.kok;
}

const BLOCK = /\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}(\r?\n)?/g;
const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/**
 * Şablonu doldurur. `{{#k}}…{{/k}}` bloğu k doluysa kalır, boşsa düşer (tam satırsa satırıyla).
 * `degeri` undefined dönen anahtar `eksik`e gider.
 */
function fill(
  template: string,
  valueOf: (key: string) => string | undefined,
  missing: (key: string, full: string) => string,
): string {
  return template
    .replace(
      BLOCK,
      (full, key: string, inner: string, nl: string | undefined, offset: number, s: string) => {
        const v = valueOf(key);
        if (v === undefined) return missing(key, full);
        if (v) return inner + (nl ?? "");
        const lineStart = offset === 0 || s[offset - 1] === "\n";
        return lineStart ? "" : (nl ?? "");
      },
    )
    .replace(PLACEHOLDER, (full, key: string) => valueOf(key) ?? missing(key, full));
}

const cache = new Map<PromptName, string>();

/**
 * İstem şablonu; kişisel yer tutucular (hitap, çalışan adları) etkin kurulumla doldurulmuş olarak.
 * Diğer yer tutucular (`{{kok}}` dahil) `renderPrompt`'a kalır.
 */
export function loadPrompt(name: PromptName): string {
  let text = cache.get(name);
  if (text === undefined) {
    text = readFileSync(resolve(import.meta.dirname, `../${name}.md`), "utf8");
    cache.set(name, text);
  }
  let personal: PersonalPromptValues | undefined;
  return fill(
    text,
    (key) =>
      PERSONAL_KEYS.has(key)
        ? (personal ??= personalPromptValues())[key as keyof PersonalPromptValues]
        : undefined,
    (_, full) => full,
  );
}

/**
 * `{{anahtar}}` yer tutucularını doldurur; eksik anahtar boş kalmaz, hata verir. Kişisel anahtarlar
 * (`hitap`, `calisanListesi` …) ve `kok` verilmezse etkin kurulumdan dolar; verilen değer önce gelir.
 */
export function renderPrompt(template: string, values: Record<string, string>): string {
  let personal: PersonalPromptValues | undefined;
  const valueOf = (key: string): string | undefined => {
    if (values[key] !== undefined) return values[key];
    if (key === "kok") return rootValue(values);
    if (PERSONAL_KEYS.has(key))
      return (personal ??= personalPromptValues())[key as keyof PersonalPromptValues];
    return undefined;
  };
  return fill(template, valueOf, (key) => {
    throw new Error(`İstem yer tutucusu eksik: ${key}`);
  });
}
