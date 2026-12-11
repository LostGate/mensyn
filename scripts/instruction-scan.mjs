// Talimat taraması (dil geçişi #142): çevrilmiş ajan talimatlarında eski Türkçe komut, klasör ve iş türü
// dosyası adı ya da çevrilmemiş Türkçe metin kalmadığını denetler. Komut ve klasör eşlemesi tek kaynaktan
// (komut-adlari.mjs, yerlesim.mjs) okunur: yeni bir eski ad eklenirse tarama kendiliğinden genişler.
//
//   node scripts/instruction-scan.mjs [<dosya|klasör> …]   bulgu varsa çıkış kodu 1
//   (argümansız: sistem deposunun istem tohumu + CLAUDE.md; geçişte bilgi tabanı kuralları da verilir)
//
// İzinli Türkçe: dil kuralının örneği ve koddan gelen ya da kodun ayrıştırdığı birebir dizgeler (İZİNLİ).
// Kod adları 5. adımda (koddaki adlar) çevrilince bu liste de kısalır.
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMANDS } from "../packages/shared/src/komut-adlari.mjs";
import { FOLDERS } from "../packages/shared/src/yerlesim.mjs";

const SYSTEM = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Talimatta kalabilen Türkçe dizgeler. Her biri ya dil kuralının örneği, ya koddan gelen/kodun aradığı
 * birebir metin (kodla birlikte değişir), ya da özel ad ya da Yöneticinin alıntılanan sözü.
 */
export const PERMITTED = [
  // Dil kuralının örneği
  '"şunu düzelt"',
  // Kodun ürettiği işaretler (koordinator-oturumu, onay-isleyici, kuyruk, ekip olayları)
  "[Sistem bildirimi · {{hitap}} yazmadı]",
  "[Onay #n · koordinatörde]",
  "[Sistem · son ekip olayları]",
  "[Sistem · …]",
  "[Ekip · değişmedi]",
  "## Retler (Onaylar sayfası)",
  // Kodun yazdığı çıktı ya da değerler (sw.py hatası, video kontrol sonuçları, beyin durum çıktısı)
  "SolidWorks şu an açık",
  '"kaldı"',
  '"ölçülemedi"',
  '"dinlenmedi"',
  "istem kuralları:",
  // Kodun okuduğu tercih başlıkları (shared/preferences.ts) ve hafıza yazımındaki etiket (memory-write.ts)
  '"Yanıt üslubu"',
  '"Hatırlanacaklar"',
  '"Koordinatör"',
  // Referans INDEX etiketleri (referans bul ayrıştırır)
  "#çıta",
  "#örnek",
  // Türkçe metin denetiminin aradığı kalıplar ve Türkçe karakter listesi (rapor kuralı)
  "-mektedir",
  '"karşımıza çıkıyor"',
  '"dikkat çekiyor"',
  "(ç, ğ, ı, İ, ö, ş, ü)",
  "(e.g. ğ, ş, ı)",
  // Türkçe kalması istenen içerik örnekleri (sürüm notu, kart başlığı) ve alıntılanan sözler
  "`Surum-notu: Yüz kartları sesli modda donmuyor`",
  '"Koyu tema bir ton koyulaştı"',
  '"beyaz çok parlıyor"',
  '"referanslar iyi olmuş"',
  // Özel adlar
  '"Inside Look"',
  "MCBÜ",
];

/** Kayıt bölümleri: talimat değil, eski kayıt (Türkçe kalır). Başlıktan dosya sonuna kadar atlanır. */
const RECORD_TITLES = ["## Retler (Onaylar sayfası)"];

const TURKISH_LETTER = /[çğıöşüÇĞİÖŞÜ]/u;
/** Yalnız ASCII harfli Türkçe cümleyi de yakalamak için sık bağlaçlar (kod aralıkları dışında). */
const TURKISH_WORD =
  /(?<![\p{L}\d_-])(?:ve|ile|veya|olarak|gibi|yoksa|sonra|yalniz|degil)(?![\p{L}\d_-])/iu;

const kac = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Eski komut kullanımları: `calisma ac`, `is teslim`, `` `nazik ``, eski bayraklar, eski işaret yorumu. */
export function oldCommandPatterns() {
  const out = [];
  const newFlags = new Set();
  for (const t of Object.values(COMMANDS))
    for (const y of Object.keys(t.bayrak ?? {})) newFlags.add(y);
  for (const [old, t] of Object.entries(COMMANDS)) {
    const subs = Object.values(t.alt ?? {}).filter((a) => !Object.hasOwn(t.alt ?? {}, a));
    if (old !== t.yeni) {
      // Komut adı tek başına, kod aralığının ya da satırın başında (`nazik`, `calisma …`).
      out.push({
        ad: `komut ${old}`,
        kalip: new RegExp(`(?:^|[\`"'(])${kac(old)}(?=[\\s\`])`, "mu"),
      });
    }
    if (subs.length)
      out.push({
        ad: `alt komut ${old} ${subs.join("|")}`,
        kalip: new RegExp(
          `(?<![\\p{L}\\d_-])${kac(old)}\\s+(?:${subs.map(kac).join("|")})(?![\\p{L}\\d_-])`,
          "u",
        ),
      });
    for (const b of Object.values(t.bayrak ?? {}))
      if (!newFlags.has(b))
        out.push({
          ad: `bayrak ${b}`,
          kalip: new RegExp(`(?<![\\p{L}\\d_-])${kac(b)}(?![\\p{L}\\d_-])`, "u"),
        });
  }
  out.push({ ad: "işaret # nazik-hafif", kalip: /#\s*nazik-hafif/ });
  return out;
}

/** Eski iş türü dosya adları ve koordinatör anahtar sözcüğü. */
export const OLD_TASK_TYPES = [
  "kod.md",
  "tasarim.md",
  "elektronik.md",
  "arastirma.md",
  "belge.md",
  "onay-karti.md",
  "gorsel-kalite.md",
  "koordinasyon.md",
  "referans-kayit.md",
];

/** Eski klasör adları (taşınanlar; ertelenenler hariç) yol parçası olarak. */
export function oldFolderPatterns() {
  const out = [];
  const S = "[\\\\/]";
  const before = "(?<![\\p{L}\\d_.-])";
  const later = "(?![\\p{L}\\d_.-])";
  for (const [key, t] of Object.entries(FOLDERS)) {
    if (t.ertelendi) continue;
    // Bilgi deposundaki adlar kendi dalıyla değişir (kural metinleri o dala kadar eski adı anar).
    if (t.wave && key.startsWith("veri/beyin/")) continue;
    const project = key.startsWith("proje:");
    const parts = key.replace(/^proje:/, "").split("/");
    const name = parts.at(-1);
    if (!name || name === t.yeni) continue;
    const k = kac(name);
    let pattern;
    if (parts.length > 1) {
      // Alt klasör: yalnız üst klasörünün (eski ya da yeni adıyla) altında geçerse eski addır;
      // `rules\ekip` (taşınmayan) ile `veri\ekip` (→ data\team) ayrılsın.
      const parent = parts.slice(0, -1).join("/");
      const parentName = parts.at(-2);
      const parentNew = FOLDERS[parent]?.yeni ?? parentName;
      pattern = new RegExp(`(?:${kac(parentName)}|${kac(parentNew)})${S}${k}${later}`, "u");
    } else if (/\.\w+$/.test(name)) {
      pattern = new RegExp(`${before}${k}${later}`, "u");
    } else {
      // Kök ya da proje klasörü: ardında ya da önünde ayraç (\ /) olan yol parçası.
      pattern = new RegExp(`(?:${S}${k}${later})|(?:${before}${k}${S})`, "u");
    }
    out.push({ ad: `klasör ${project ? "<depo>/" : ""}${parts.join("/")}`, kalip: pattern });
  }
  for (const f of OLD_TASK_TYPES)
    out.push({ ad: `iş türü ${f}`, kalip: new RegExp(`(?<![\\p{L}\\d_-])${kac(f)}`, "u") });
  out.push({ ad: "anahtar görsel-kalite", kalip: /görsel-kalite/u });
  return out;
}

/** Bir metnin talimat bölümü: kayıt bölümleri atılır. */
function instructionPart(text) {
  let m = text;
  for (const b of RECORD_TITLES) {
    const i = m.indexOf(b);
    if (i >= 0) m = m.slice(0, i);
  }
  return m;
}

/**
 * Metni tarar. Döner: `[{ satir, tur, ad, metin }]` (boş: temiz).
 * tur: "komut" | "klasör" | "türkçe".
 */
export function scanText(text) {
  const findings = [];
  const commands = oldCommandPatterns();
  const folders = oldFolderPatterns();
  const lines = instructionPart(text).split(/\r?\n/);
  lines.forEach((raw, i) => {
    let s = raw;
    for (const trace of PERMITTED) s = s.split(trace).join(" ");
    // Bilgi tabanı bağlantıları ([[ders-adi]]) ders dosyalarının adıdır; veri, çevrilmez.
    const disconnected = s.replace(/\[\[[^\]]*\]\]/g, " ");
    for (const k of commands)
      if (k.kalip.test(disconnected))
        findings.push({ satir: i + 1, tur: "komut", ad: k.ad, metin: raw.trim() });
    for (const k of folders)
      if (k.kalip.test(disconnected))
        findings.push({ satir: i + 1, tur: "klasör", ad: k.ad, metin: raw.trim() });
    const plain = disconnected.replace(/`[^`]*`/g, " ");
    if (TURKISH_LETTER.test(disconnected) || TURKISH_WORD.test(plain))
      findings.push({ satir: i + 1, tur: "türkçe", ad: "çevrilmemiş metin", metin: raw.trim() });
  });
  return findings;
}

/** Klasörü ya da dosyayı .md dosyalarına açar. */
export function mdFiles(path) {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  const out = [];
  for (const e of readdirSync(path, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const t = join(path, e.name);
    if (e.isDirectory()) out.push(...mdFiles(t));
    else if (e.name.endsWith(".md")) out.push(t);
  }
  return out.sort();
}

/** Varsayılan tarama: sistem deposunun istem tohumu ve CLAUDE.md. */
export function defaultTargets(system = SYSTEM) {
  return [join(system, "packages", "prompts"), join(system, "CLAUDE.md")];
}

/**
 * Bilgi tabanındaki talimat dosyaları: kurallar (değişiklik günlüğü hariç), kimlik (profil geçmişi
 * hariç), rehber ve dizin. Eski ya da yeni düzenle çalışır.
 */
export function knowledgeBaseTargets(kb) {
  const first = (...names) =>
    names.map((a) => join(kb, a)).find((p) => existsSync(p)) ?? join(kb, names[0]);
  const rules = first("rules", "kurallar");
  const identity = first("identity", "kimlik");
  return [
    ...mdFiles(rules).filter((f) => !/DEGISIKLIK\.md$|CHANGELOG\.md$/i.test(f)),
    ...mdFiles(identity).filter((f) => !/(profil-gecmis|profile-history)\.md$/i.test(f)),
    first("README.md", "BEYIN-NASIL.md"),
    join(kb, "INDEX.md"),
  ].filter((f) => existsSync(f));
}

/** Dosyaları tarar: `{ dosya, bulgular }[]` yalnız bulgusu olanlar. */
export function scanFiles(targets) {
  const out = [];
  for (const h of targets)
    for (const f of mdFiles(h)) {
      const b = scanText(readFileSync(f, "utf8"));
      if (b.length) out.push({ dosya: f, bulgular: b });
    }
  return out;
}

export function report(result, root = SYSTEM) {
  if (!result.length) return "Talimat taraması temiz.";
  const lines = [];
  for (const { dosya: file, bulgular: findings } of result)
    for (const b of findings)
      lines.push(
        `${relative(root, file)}:${b.satir}  [${b.tur}] ${b.ad}  ${b.metin.slice(0, 120)}`,
      );
  return `${lines.length} bulgu:\n${lines.join("\n")}`;
}

if (isMainModule(import.meta.url)) {
  const arg = process.argv.slice(2);
  const targets = arg.length ? arg.map((a) => resolve(a)) : defaultTargets();
  const result = scanFiles(targets);
  console.log(report(result, process.cwd()));
  process.exit(result.length ? 1 : 0);
}
