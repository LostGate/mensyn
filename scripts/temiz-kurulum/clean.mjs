// Temiz kurulum paketi ve açık kaynak dışa aktarımı: sistem kodundaki kişisel izleri genel karşılıklarla
// değiştirir ve kalanları tarar. Kişiye özel terimler (ad, makine, proje adları) depoda değil, sahibin
// makinesindeki git dışı dosyada durur (`<kök>\data\private\publish-terms.json`); burada yalnız genel kurallar var.
import { existsSync, readFileSync } from "node:fs";

/**
 * Paketten tamamen çıkarılan yollar (kişisel plan, araştırma, hafıza, teslim dosyaları, yalnız sahibin
 * makinelerine ait taşıma betikleri). Teslim klasörü dil geçişinde `teslim` → `deliverables` oldu.
 */
export const EXCLUDED = [
  /^\.(?:memory|hafiza)\//,
  /^PLAN\.md$/,
  /^BACKLOG\.md$/,
  /^(?:teslim|deliverables)\//,
  /^scripts\/laptop\//,
  /^scripts\/(?:desktop-client|masaustu-istemci)\.ps1$/,
  // README'nin bağlandığı genel belgeler ve demo ekran görüntüleri kalır.
  /^docs\/(?!usage\.md$|architecture\.md$|ci\.md$|install\.md$|release-notes-[^/]+\.md$|images\/)/,
];

/** Yalnız kurulum/güncelleme zip'inden çıkarılanlar: bu paketleme aracı (açık kaynak deposunda kalır). */
export const PACK_EXCLUDED = [/^scripts\/temiz-kurulum\//];

/**
 * Kişiye özel terimler: `degisimler` sırayla uygulanır (önce e-posta ve makine, sonra ad, en son proje
 * adları), `tarama` genel kurallara eklenir. `useTerms` ile verilir; verilmezse yalnız genel kurallar.
 */
let changes = [];
let personalRules = [];

/** `publish-terms.json` biçimi: { degisimler: [[desen, bayrak, yerine]], tarama: [[kural, desen, bayrak]] }. */
export function parseTerms(json) {
  const t = typeof json === "string" ? JSON.parse(json) : json;
  return {
    changes: (t.degisimler ?? []).map(([p, f, to]) => [new RegExp(p, f), to]),
    rules: (t.tarama ?? []).map(([rule, p, f]) => [
      rule,
      new RegExp(p, (f ?? "").replace("g", "")),
    ]),
  };
}

/** Terim dosyasını okur ve etkinleştirir; dosya yoksa false döner (genel kurallar kalır). */
export function loadTerms(file) {
  if (!file || !existsSync(file)) return false;
  useTerms(parseTerms(readFileSync(file, "utf8")));
  return true;
}

export function useTerms(terms) {
  changes = terms?.changes ?? [];
  personalRules = terms?.rules ?? [];
}

/**
 * Açık kaynak dışa aktarımında (export.mjs) ayrıca çıkarılanlar: sahibe özel CLAUDE.md (yerine genel
 * şablon girer) ve yalnız sahibin dil geçişinde kullanılan tek seferlik yeniden adlandırma eşlemeleri.
 */
export const OPEN_EXCLUDED = [
  /^CLAUDE\.md$/,
  /^scripts\/rename-maps\//,
  // 3B ajan karakteri Claude ajan simgesinden türetilmiş (yazılı izin yok): model, ondan pişirilmiş dokular,
  // üretim betikleri ve ondan kırpılmış tanıtım filmi yüzleri açık depoya girmez. Arayüz dosya yoksa 2B yüze düşer.
  /^apps\/web\/public\/yuz3b\//,
  /^tools\/yuz3b\//,
  /^tools\/tanitim-filmi\//,
  // Kenar çubuğundaki sahibe özel dış uygulamalar (ör. video uygulaması): açık pakette liste boş, grup çıkmaz.
  /^apps\/web\/external-apps\.json$/,
];

/**
 * Drizzle göçünden tohum satırlarını (INSERT) çıkarır; tablo ve dizinler kalır. Eski göçlerdeki kişisel
 * yapılacaklar ve yol haritası yeni kuruluma girmesin (sahibin DB'si etkilenmez: uygulanmış göç yeniden
 * çalışmaz).
 */
export function stripSeedInserts(sql) {
  const kept = sql.split("--> statement-breakpoint").filter((part) => !/^\s*INSERT\s/i.test(part));
  return kept
    .join("--> statement-breakpoint")
    .replace(/(?:\s*--> statement-breakpoint)*\s*$/, "\n");
}

/** Kurulum zip'i için (pack.mjs): kişisel dosyalar ve paketleme aracı. */
export function isExcluded(path) {
  return EXCLUDED.some((r) => r.test(path)) || PACK_EXCLUDED.some((r) => r.test(path));
}

/** Açık kaynak dışa aktarımı için (export.mjs): kişisel dosyalar, sahibe özel CLAUDE.md, geçiş eşlemeleri. */
export function isOpenExcluded(path) {
  return EXCLUDED.some((r) => r.test(path)) || OPEN_EXCLUDED.some((r) => r.test(path));
}

/**
 * Rapor için çıkarılan dosyaların özeti: klasör başına sayı, kökteki dosyalar adıyla
 * (ör. "`deliverables/` (2), `docs/` (40), `PLAN.md`"). Metin elle tutulmaz, listeden üretilir.
 */
export function excludedSummary(paths) {
  const groups = new Map();
  for (const path of paths) {
    const parts = path.split("/");
    // scripts/ altındaki çıkarılanlar ayrı araçlar: bir alt düzey daha göster
    let key = parts.length === 1 ? path : `${parts[0]}/`;
    if (parts[0] === "scripts") key = parts.length > 2 ? `scripts/${parts[1]}/` : path;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, n]) => (key.endsWith("/") ? `\`${key}\` (${n})` : `\`${key}\``))
    .join(", ");
}

export function cleanText(text) {
  let s = text;
  for (const [r, instead] of changes) s = s.replace(r, instead);
  return s;
}

/**
 * İzin verilen örnek e-postalar: testlerdeki sahte adresler (RFC 2606 ayrılmış alan adları
 * example.*, .test, .invalid; testlerde kullanılan birkaç sahte adres), commit imzası ve GitHub SSH adresi (git@github.com).
 */
const PERMITTED_EMAIL =
  /^(?:[a-z0-9._-]+@(?:example\.(?:com|org|net)|[a-z0-9.-]+\.(?:test|invalid|example))|[a-z0-9._-]+@ornek\.com|a@b\.com|baska@x\.com|noreply@anthropic\.com|workspace@localhost|git@github\.com)$/i;

/** Genel kurallar (kimseye özel değil); kişiye özel olanlar terim dosyasından eklenir. */
const RULES = [
  ["eposta", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g],
  [
    "kullanici-yolu",
    /C:[\\/]+Users[\\/]+(?!kullanici\b|user\b|[a-z]\b|<|\$|%|Public\b)[A-Za-z0-9._-]+/i,
  ],
  [
    "anahtar",
    /sk-ant-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{20,}|github_pat[_]|AKIA[0-9A-Z]{16}|xox[bp]-|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY/,
  ],
  // Tailscale ağ adı (tail + 6 onaltılık; örnek tail0000 geçer) ve adresleri (100.64.0.0/10; örnek 100.64.0.x geçer).
  ["makine", /\btail[0-9a-f]{6}\b(?<!tail0000)/i],
  [
    "tailnet-ip",
    /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b(?<!100\.64\.0\.\d{1,3})/,
  ],
  ["telefon", /\+90[\s-]?5\d{2}|\b05\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/],
];

/** Satır satır kişisel iz arar; [{ kural, satir, metin }] döner. */
export function scan(text, path = "") {
  // Kilit dosyalarındaki e-postalar açık kaynak paket yazarlarına ait (npm kayıt bilgisi).
  const lock = /(?:package-lock\.json|pnpm-lock\.yaml)$/.test(path);
  const findings = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [rule, r] of [...RULES, ...personalRules]) {
      if (rule === "eposta") {
        if (lock) continue;
        for (const m of line.matchAll(r)) {
          // npm paket adları (@scope/ad@sürüm) ve kod içi "a@b.c" olmayan kalıplar e-posta değildir.
          if (PERMITTED_EMAIL.test(m[0]) || /\.(?:js|ts|mjs|json|css|png|svg|md)$/i.test(m[0]))
            continue;
          findings.push({ kural: rule, satir: i + 1, metin: m[0] });
        }
      } else if (r.test(line)) {
        findings.push({ kural: rule, satir: i + 1, metin: line.trim().slice(0, 160) });
      }
    }
  });
  return findings;
}
