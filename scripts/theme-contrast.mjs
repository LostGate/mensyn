// Tema kontrast ölçümü: globals.css (ve chat.css kod bloğu) belirteçlerini her tema için çözer,
// WCAG 2.2 kontrast oranlarını hesaplar. Hedef: normal temalarda AA (yazı 4,5:1, kenar/ikon 3:1),
// Yüksek Kontrast'ta AAA (yazı 7:1, büyük yazı/ikon/kenar 4,5:1 ya da 3:1).
// Kullanım: node scripts/theme-contrast.mjs [--md çıktı.md]
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

/** Seçicisi `test` ile eşleşen ilk bloğun `--ad: değer;` bildirimleri. */
function block(css, test) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    // Seçiciden önce kalan tek satırlık at-kuralları (@custom-variant …;) atılır.
    if (!test(m[1].split(";").pop().trim())) continue;
    const out = {};
    for (const d of m[2].replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
      out[d[1]] = d[2].trim().replace(/\s+/g, " ");
    return out;
  }
  throw new Error(`blok yok: ${test}`);
}

export const THEMES = ["acik", "koyu", "oled", "gece", "kagit", "kontrast"];
const BASE = {
  acik: "acik",
  koyu: "koyu",
  oled: "koyu",
  gece: "koyu",
  kagit: "acik",
  kontrast: "koyu",
};

/** Tema → çözülmüş belirteçler (taban + palet + sohbet kod bloğu). */
export function tokens(theme) {
  const css = read("apps/web/src/app/globals.css");
  const chat = read("apps/web/src/components/chat/chat.css");
  const light = block(css, (s) => s.startsWith(":root,") && s.includes('[data-onizleme="acik"]'));
  const dark = block(css, (s) => s.startsWith(':root[data-tema="koyu"]'));
  const t = { ...light, ...(BASE[theme] === "koyu" ? dark : {}) };
  if (theme !== BASE[theme])
    Object.assign(
      t,
      block(css, (s) => s.startsWith(`:root[data-palet="${theme}"]`)),
    );
  const sohbet = block(chat, (s) => s === ".sohbet-kok");
  for (const k of [
    "--s-kod-anahtar",
    "--s-kod-islev",
    "--s-kod-sayi",
    "--s-kod-dize",
    "--s-kod-yorum",
  ])
    t[k] = sohbet[k];
  if (theme === "kontrast")
    Object.assign(
      t,
      block(chat, (s) => s === ':root[data-palet="kontrast"] .sohbet-kok'),
    );
  const resolve = (v, depth = 0) =>
    depth > 8 ? v : v.replace(/var\((--[\w-]+)\)/g, (_, n) => resolve(t[n] ?? "", depth + 1));
  for (const k of Object.keys(t)) t[k] = resolve(t[k]);
  return t;
}

/** "#rrggbb" | "#rgb" | "rgb(r g b / a)" → [r, g, b, a]. */
function parse(c) {
  c = c.trim();
  if (c.startsWith("#")) {
    let h = c.slice(1);
    if (h.length === 3) h = [...h].map((x) => x + x).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (!m) throw new Error(`renk çözülemedi: ${c}`);
  const [rgb, a] = m[1].split("/");
  const p = rgb
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return [...p, a === undefined ? 1 : Number(a)];
}

const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

/** Yarı saydam ön rengi zeminin üstüne bindirerek oran. */
export function ratio(fg, bg) {
  const b = parse(bg);
  const f = parse(fg);
  const mix = f.slice(0, 3).map((v, i) => v * f[3] + b[i] * (1 - f[3]));
  const [l1, l2] = [lum(mix), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// [grup, ön, zemin, tür] — tür: "yazi" (AA 4,5 / AAA 7), "ikon" (3 / 4,5), "kenar" (3 / 3), "bilgi" (eşiksiz)
const W = "#ffffff";
export const PAIRS = [
  ["Metin", "--foreground", "--background", "yazi"],
  ["Metin", "--foreground", "--sidebar", "yazi"],
  ["Metin", "--foreground", "--card", "yazi"],
  ["Metin", "--foreground", "--bubble", "yazi"],
  ["Metin", "--foreground", "--input", "yazi"],
  ["Metin", "--foreground", "--popover", "yazi"],
  ["Metin", "--foreground-soft", "--sidebar", "yazi"],
  ["Metin", "--foreground", "--sidebar-active", "yazi"],
  ["Metin", "--primary-foreground", "--primary", "yazi"],
  ["İkincil", "--muted-foreground", "--background", "yazi"],
  ["İkincil", "--muted-foreground", "--sidebar", "yazi"],
  ["İkincil", "--muted-foreground", "--card", "yazi"],
  ["İkincil", "--muted-foreground", "--muted", "yazi"],
  ["İkincil", "--muted-foreground", "--popover", "yazi"],
  ["İkincil", "--subtle-foreground", "--background", "yazi"],
  ["İkincil", "--subtle-foreground", "--sidebar", "yazi"],
  ["Vurgu", "--link", "--background", "yazi"],
  ["Vurgu", "--danger", "--background", "yazi"],
  ["Vurgu", "--brand-yazi", "--background", "yazi"],
  ["Vurgu", W, "--brand-strong", "yazi"],
  ["Vurgu", "--ring", "--background", "ikon"],
  ["Durum", "--status-running", "--background", "yazi"],
  ["Durum", "--status-waiting", "--background", "yazi"],
  ["Durum", "--status-error", "--background", "yazi"],
  ["Durum", "--status-done", "--background", "yazi"],
  ["Durum", "--status-idle", "--background", "yazi"],
  ["Durum", "--status-idle", "--muted", "yazi"],
  ["Proje", "--accent-blue", "--background", "ikon"],
  ["Proje", "--accent-amber", "--background", "ikon"],
  ["Proje", "--accent-green", "--background", "ikon"],
  ["Proje", "--accent-purple", "--background", "ikon"],
  ["Proje", "--accent-pink", "--background", "ikon"],
  ["Proje", "--accent-teal", "--background", "ikon"],
  ["Kenar", "--border-input", "--input", "giris"],
  ["Kenar", "--border-input", "--background", "giris"],
  ["Kenar", "--border-strong", "--background", "bilgi"],
  ["Kenar", "--border", "--background", "bilgi"],
  ["Terminal", "--terminal-fg", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-soft", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-muted", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-muted", "--terminal-raised", "yazi"],
  ["Terminal", "--terminal-bosta", "--terminal-bg-bosta", "yazi"],
  ["Terminal", "--terminal-calisiyor", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-onay", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-dusunuyor", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-bekliyor", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-arastiriyor", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-hata", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-bitti", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-gorsel", "--terminal-bg", "yazi"],
  ["Terminal", "--terminal-halka", "--terminal-bg", "bilgi"],
  ["Kod", "--kod-blok-yazi", "--kod-blok", "yazi"],
  ["Kod", "--kod-blok-soluk", "--kod-blok", "yazi"],
  ["Kod", "--s-kod-anahtar", "--kod-blok", "yazi"],
  ["Kod", "--s-kod-islev", "--kod-blok", "yazi"],
  ["Kod", "--s-kod-sayi", "--kod-blok", "yazi"],
  ["Kod", "--s-kod-dize", "--kod-blok", "yazi"],
  ["Kod", "--s-kod-yorum", "--kod-blok", "yazi"],
  ["Kod", "--foreground", "--code-bg", "yazi"],
  ["Kod", "--kod-anahtar", "--code-bg", "yazi"],
  ["Kod", "--kod-islev", "--code-bg", "yazi"],
  ["Kod", "--kod-dize", "--code-bg", "yazi"],
  ["Kod", "--kod-yorum", "--code-bg", "yazi"],
  ["Fark", "--diff-add", "--background", "yazi"],
  ["Fark", "--diff-del", "--background", "yazi"],
  ["Fark", "--foreground", "--diff-add-bg", "yazi"],
  ["Fark", "--foreground", "--diff-del-bg", "yazi"],
  ["Fark", "--foreground", "--diff-add-word", "yazi"],
];

// "giris": giriş kutusu kenarı. Uygulamanın dili (Claude/Linear gibi) kutuyu dolgu ve gölgeyle ayırır,
// kenar süs çizgisidir; 3:1 zorunluluğu yalnız Yüksek Kontrast'ta.
const TARGET = {
  normal: { yazi: 4.5, ikon: 3, kenar: 3, giris: 0, bilgi: 0 },
  kontrast: { yazi: 7, ikon: 4.5, kenar: 3, giris: 3, bilgi: 0 },
};
/** Bu iş öncesinden kalan taban tema değerleri (değiştirilmedi); yeni eşik altı eklenmesin diye liste. */
export const BASE_KNOWN = new Set([
  "acik:--status-waiting/--background",
  "acik:--status-done/--background",
  "acik:--status-idle/--muted",
  "acik:--terminal-muted/--terminal-raised",
  "acik:--kod-yorum/--code-bg",
  "koyu:--brand-yazi/--background",
]);

/** Her tema için ölçüm: { theme, rows: [{ group, fg, bg, kind, ratio, target, pass }] }. */
export function measure(themes = THEMES) {
  return themes.map((theme) => {
    const t = tokens(theme);
    const target = TARGET[theme === "kontrast" ? "kontrast" : "normal"];
    const rows = PAIRS.map(([group, fg, bg, kind]) => {
      const f = fg.startsWith("--") ? t[fg] : fg;
      const b = t[bg];
      if (!f || !b) throw new Error(`${theme}: ${fg} / ${bg} çözülemedi`);
      const r = ratio(f, b);
      return { group, fg, bg, kind, ratio: r, target: target[kind], pass: r >= target[kind] };
    });
    return { theme, rows };
  });
}

function markdown(results) {
  const names = {
    acik: "Açık",
    koyu: "Koyu",
    oled: "OLED",
    gece: "Gece",
    kagit: "Kâğıt",
    kontrast: "Y. Kontrast",
  };
  const head = `| Grup | Ön / zemin | Tür | ${results.map((r) => names[r.theme]).join(" | ")} |`;
  const sep = `|---|---|---|${results.map(() => "---:").join("|")}|`;
  const lines = PAIRS.map(([group, fg, bg, kind], i) => {
    const cells = results.map(({ rows }) => {
      const x = rows[i];
      const v = x.ratio.toFixed(2);
      return x.target === 0 ? v : x.pass ? v : `**${v} ✗**`;
    });
    return `| ${group} | \`${fg}\` / \`${bg}\` | ${kind} | ${cells.join(" | ")} |`;
  });
  const fails = results.flatMap(({ theme, rows }) =>
    rows
      .filter((x) => !x.pass)
      .map((x) => {
        const known = BASE_KNOWN.has(`${theme}:${x.fg}/${x.bg}`)
          ? " (mevcut taban tema, değiştirilmedi)"
          : "";
        return `${theme}: ${x.fg}/${x.bg} ${x.ratio.toFixed(2)} < ${x.target}${known}`;
      }),
  );
  return [
    'Eşik: yazı 4,5:1 · ikon/büyük 3:1 · giriş kenarı 3:1; Yüksek Kontrast\'ta yazı 7:1 · ikon 4,5:1. "bilgi" satırları eşiksiz (süs çizgisi).',
    "",
    head,
    sep,
    ...lines,
    "",
    fails.length ? `Eşik altı: ${fails.length}\n\n- ${fails.join("\n- ")}` : "Eşik altı: 0",
  ].join("\n");
}

if (isMainModule(import.meta.url)) {
  const md = markdown(measure());
  const i = process.argv.indexOf("--md");
  if (i > 0) writeFileSync(process.argv[i + 1], md + "\n");
  console.log(md);
}
