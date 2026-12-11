// Arayüz dili (2026-12-03): İngilizce seçiliyken ekranda Türkçe metin kalmasın.
// 1) Kaynak taraması: web (app, components, lib) ve Electron kabuğundaki her metin parçası (dize, şablon,
//    JSX metni) Türkçeyse yalnız sözlükte durabilir: Türkçe sözlük dosyaları (metinler*.ts, -en hariç),
//    bir nesnenin `tr` alanı (masaüstü texts.cjs, mini.html) ya da `select("tr", "en")`in ilk argümanı.
//    Kalan bilinçli istisnalar (ajanlara giden mesajlar, Türkçe veriyi ayrıştıran kalıplar) aşağıda gerekçeli.
// 2) Sözlük taraması: İngilizce seçiliyken bütün sözlük nesneleri dolaşılır; hiçbir değer ya da işlev
//    sonucu Türkçe karakter ya da Türkçe sözcük taşımaz.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { activeLanguage, setLanguage } from "./language";

const ROOT = join(__dirname, "..", "..", "..", "..");
const WEB = join(ROOT, "apps", "web", "src");
const DESKTOP = join(ROOT, "apps", "desktop");

const TURKISH_LETTER = /[çğıöşüÇĞİÖŞÜ]/;
/**
 * Kaynakta Türkçe karakter taşımayan görünür metinler: büyük harfle başlayan sık arayüz sözcükleri
 * (küçük harfliler kodda anahtar/slug olarak da geçtiği için yalnız sözlük taramasında aranır).
 */
const TURKISH_LARGE =
  /(?<![\w'’/.-])(Genel|Kapat|Sohbet|Proje|Projeler|Dosya|Dosyalar|Ekip|Gorev|Yeni|Ekle|Evet|Tamam|Kaydet|Sil|Geri|Durum|Karar|Onay|Onayla|Teslim|Teslimler|Tekrar|Yeniden|Hata|Ayarlar|Mesaj|Soru|Cevap|Bekliyor|Bilinmeyen|Toplam|Kalan|Saat|Dakika|Hafta|Yapilacaklar|Kullanim|Kapali|Acik|Bitti|Sonuc|Ozet|Ara|Vazgec|Yukleniyor)(?![\w'’/.-])/;
/** Türkçe karakter taşımayan sık arayüz sözcükleri (İngilizcede bu biçimde geçmez). */
const TURKISH_WORD =
  /(?<![\w'’])(ve|ile|bir|icin|yok|daha|kapat|sohbet|proje|projeler|dosya|dosyalar|ekip|gorev|bugun|yeni|ekle|evet|hayir|tamam|kaydet|sil|bekliyor|geri|durum|karar|onay|onayla|teslim|kart|tekrar|yeniden|sayfa|hata|ayar|ayarlar|bilgi|mesaj|soru|cevap|gonder|kalan|toplam|saat|dakika|hafta|kaydedilemedi|yapilacak|kullanim|gecmis)(?![\w'’])/i;

/** Bilinçli Türkçe kalan metinler: dosya (köke göre, / ile) → metnin bir parçası ve gerekçesi. */
const EXCEPTION: Record<string, { parca: string; neden: string }[]> = {
  "apps/desktop/main.cjs": [
    { parca: "uzak kipte yerel servis başlatılmaz", neden: "iç denetim hatası, arayüze çıkmaz" },
  ],
  "apps/web/src/lib/language.ts": [{ parca: "Türkçe", neden: "dil adı kendi dilinde yazılır" }],
  "apps/web/src/app/api/projects/prepare.ts": [
    { parca: "Masaüstü", neden: "yasak klasör adı kalıbı (Windows klasör adı)" },
    { parca: "ç", neden: "Türkçe harfi slug'a çeviren tablo" },
    { parca: "ğ", neden: "Türkçe harfi slug'a çeviren tablo" },
    { parca: "ı", neden: "Türkçe harfi slug'a çeviren tablo" },
    { parca: "ö", neden: "Türkçe harfi slug'a çeviren tablo" },
    { parca: "ş", neden: "Türkçe harfi slug'a çeviren tablo" },
    { parca: "ü", neden: "Türkçe harfi slug'a çeviren tablo" },
  ],
  "apps/web/src/lib/tool-steps.ts": [
    { parca: "sonuç", neden: "eski araç kayıtlarındaki ayırıcı (veri biçimi); yenisi İngilizce" },
  ],
  "apps/web/src/components/voice/speech-end.ts": [
    "ı",
    "şey",
    "çünkü",
    "eğer",
    "örneğin",
    "şöyle",
  ].map((part) => ({
    parca: part,
    neden: "Türkçe konuşmadaki dolgu sözcükleri (konuşma sonu tahmini)",
  })),
  "apps/web/src/components/face/face-3d.ts": [
    { parca: "yuz3b: eksik", neden: "model dosyası bozuksa iç hata; arayüze çıkmaz" },
  ],
};

function files(folder: string, extension: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(folder)) {
    if (name === "node_modules" || name === ".next" || name === "ikon") continue;
    const path = join(folder, name);
    if (statSync(path).isDirectory()) out.push(...files(path, extension));
    else if (extension.test(name) && !/\.test\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

/** Türkçe sözlük dosyası mı (İngilizce eşleri taranır). */
const turkishDictionary = (path: string) =>
  /[\\/]lib[\\/]strings(-[a-z]+)?\.ts$/.test(path) && !/-en\.ts$/.test(path);

/** Düğüm Türkçe olmasına izin verilen bir yerde mi: `tr` alanı ya da select()'in ilk argümanı. */
function inDictionary(node: ts.Node): boolean {
  for (let d: ts.Node | undefined = node; d; d = d.parent) {
    const upper: ts.Node | undefined = d.parent;
    if (!upper) break;
    if (ts.isPropertyAssignment(upper) && upper.initializer === d) {
      const name = upper.name.getText();
      if (name === "tr" || name === '"tr"') return true;
    }
    // Geliştirici günlüğü (console.*, log.*) arayüzde görünmez.
    if (
      ts.isCallExpression(upper) &&
      ts.isPropertyAccessExpression(upper.expression) &&
      ts.isIdentifier(upper.expression.expression) &&
      ["console", "log"].includes(upper.expression.expression.text)
    )
      return true;
    if (
      ts.isCallExpression(upper) &&
      upper.arguments[0] === d &&
      ts.isIdentifier(upper.expression) &&
      upper.expression.text === "select"
    )
      return true;
  }
  return false;
}

/** Kaynaktaki metin parçaları: dize, şablon parçası, JSX metni (yorumlar ve düzenli ifadeler hariç). */
function textParts(source: string, name: string): { metin: string; dugum: ts.Node }[] {
  const type = name.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : name.endsWith(".ts")
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, type);
  const out: { metin: string; dugum: ts.Node }[] = [];
  const browse = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    if (
      ts.isStringLiteral(n) ||
      ts.isNoSubstitutionTemplateLiteral(n) ||
      ts.isTemplateHead(n) ||
      ts.isTemplateMiddle(n) ||
      ts.isTemplateTail(n)
    )
      out.push({ metin: n.text, dugum: n });
    else if (ts.isJsxText(n) && n.text.trim()) out.push({ metin: n.text.trim(), dugum: n });
    ts.forEachChild(n, browse);
  };
  browse(sf);
  return out;
}

function turkishRemaining(path: string, source: string): string[] {
  const key = relative(ROOT, path).split(sep).join("/");
  const permitted = EXCEPTION[key] ?? [];
  return (
    textParts(source, path)
      // HTML/CSS şablonlarındaki /* yorumlar */ metin değildir.
      .filter(({ metin: text }) =>
        [TURKISH_LETTER, TURKISH_LARGE].some((r) =>
          r.test(text.replace(/\/\*[\s\S]*?(\*\/|$)/g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1")),
        ),
      )
      .filter(({ dugum: node }) => !inDictionary(node))
      .filter(({ metin: text }) => !permitted.some((i) => text.includes(i.parca)))
      .map(({ metin: text }) => `${key}: ${JSON.stringify(text.slice(0, 80))}`)
  );
}

describe("arayüz dili: kaynakta sözlük dışında Türkçe metin yok", () => {
  it("web: app, components, lib", () => {
    const remaining = ["app", "components", "lib"]
      .flatMap((k) => files(join(WEB, k), /\.(ts|tsx)$/))
      .filter((y) => !turkishDictionary(y))
      .filter((y) => !/[\\/]lib[\\/](chat|team)-fake\.ts$/.test(y)) // tarayıcı denemesi için sahte veri
      .flatMap((y) => turkishRemaining(y, readFileSync(y, "utf8")));
    expect(remaining).toEqual([]);
  });

  it("Electron kabuğu: yalnız texts.cjs ve mini.html'in tr alanları", () => {
    const remaining = files(DESKTOP, /\.(cjs|js|html)$/).flatMap((y) => {
      const raw = readFileSync(y, "utf8");
      if (!y.endsWith(".html")) return turkishRemaining(y, raw);
      // HTML: betikler taranır, işaretlemede (betik dışı) Türkçe metin olmamalı.
      const scripts = [...raw.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
      const marking = raw
        .replace(/<script>[\s\S]*?<\/script>/g, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const html = TURKISH_LETTER.test(marking)
        ? [`${relative(ROOT, y)}: işaretlemede Türkçe`]
        : [];
      return [...html, ...scripts.flatMap((b) => turkishRemaining(`${y}.js`, b))];
    });
    expect(remaining).toEqual([]);
  });

  it("istisna listesi güncel: her istisna hâlâ kaynakta geçiyor", () => {
    for (const [file, list] of Object.entries(EXCEPTION)) {
      const source = readFileSync(join(ROOT, file), "utf8");
      for (const i of list) expect(source, `${file}: ${i.parca}`).toContain(i.parca);
    }
  });
});

/** Nesneyi dolaşıp bütün metinleri toplar; işlevler örnek argümanlarla çağrılır. */
function texts(value: unknown, path: string, out: { yol: string; metin: string }[], depth = 0) {
  if (depth > 8) return;
  if (typeof value === "string") out.push({ yol: path, metin: value });
  else if (typeof value === "function") {
    for (const example of [
      [2, 3, 4, 5],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      ["x", "y", "z", "w"],
      ["x", 2, 3, 4],
      [2, "x", "y", "z"],
      [["Ada", "Deniz"], 2, 3],
    ]) {
      try {
        const r = (value as (...a: unknown[]) => unknown)(...example);
        texts(r, `${path}(${example.join(",")})`, out, depth + 1);
      } catch {
        // bu örnek argümanlar bu işleve uymuyor
      }
    }
  } else if (Array.isArray(value))
    value.forEach((d, i) => texts(d, `${path}[${i}]`, out, depth + 1));
  else if (value && typeof value === "object")
    for (const [k, d] of Object.entries(value)) texts(d, `${path}.${k}`, out, depth + 1);
}

describe("arayüz dili: İngilizce sözlükler", () => {
  const previous = activeLanguage();
  afterEach(() => setLanguage(previous));

  it("İngilizce seçiliyken hiçbir sözlük değeri Türkçe değil", async () => {
    setLanguage("en");
    const modules = [
      await import("./strings"),
      await import("./strings-api"),
      await import("./strings-lib"),
      await import("./strings-extra"),
      await import("./strings-settings"),
      await import("./strings-checklist"),
    ];
    const collected: { yol: string; metin: string }[] = [];
    for (const m of modules)
      for (const [name, value] of Object.entries(m)) texts(value, name, collected);
    expect(collected.length).toBeGreaterThan(1500);
    const turkish = collected
      .filter(
        ({ metin: text }) =>
          TURKISH_LETTER.test(text.replace(/°C/g, "")) || TURKISH_WORD.test(text),
      )
      .map(({ yol: path, metin: text }) => `${path}: ${JSON.stringify(text.slice(0, 80))}`);
    expect(turkish).toEqual([]);
  });

  it("Türkçe seçiliyken sözlük Türkçe kalır (aynı nesne, aynı metin)", async () => {
    const { texts: m } = await import("./strings");
    setLanguage("tr");
    expect(m.upper.toplanti).toBe("Gündem");
    setLanguage("en");
    expect(m.upper.toplanti).toBe("Home");
    expect(Object.keys(m.upper)).toContain("toplanti");
  });

  it("Electron metinleri: İngilizce eksiksiz ve Türkçe değil, Türkçe ile aynı anahtarlar", () => {
    const require = createRequire(import.meta.url);
    const { TEXTS } = require(join(DESKTOP, "texts.cjs")) as {
      TEXTS: Record<"en" | "tr", Record<string, unknown>>;
    };
    expect(Object.keys(TEXTS.en).sort()).toEqual(Object.keys(TEXTS.tr).sort());
    const collected: { yol: string; metin: string }[] = [];
    texts(TEXTS.en, "en", collected);
    expect(
      collected.filter(({ metin: text }) => TURKISH_LETTER.test(text) || TURKISH_WORD.test(text)),
    ).toEqual([]);
  });
});
