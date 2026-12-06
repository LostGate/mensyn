// Telefon kabuğunun vazgeçilmezleri: yakınlaştırma engellenmez, çentik alanı açık, iOS odak
// yakınlaştırmasını önleyen 16 px kuralı ve dokunma hedefi kuralı yerinde.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");

describe("mobil kabuk", () => {
  it("viewport cihaz genişliğinde, viewport-fit=cover, yakınlaştırma kısıtı yok", () => {
    const l = read("layout.tsx");
    expect(l).toMatch(/width: "device-width"/);
    expect(l).toMatch(/viewportFit: "cover"/);
    expect(l).not.toMatch(/(maximumScale|userScalable|minimumScale):/);
    expect(l).toMatch(/<MobileView \/>/);
  });

  it("dokunmatikte girişler ≥16 px, düğmeler ≥44 px, dokunuş gecikmesi yok", () => {
    const c = read("globals.css");
    expect(c).toMatch(/@media \(pointer: coarse\)[\s\S]*font-size: max\(16px, 1em\)/);
    expect(c).toMatch(/min-height: 44px;\s*min-width: 44px;/);
    expect(c).toMatch(/touch-action: manipulation/);
    // Virgüllü medya listesi Tailwind varyantında seçiciye dönüşür; blok biçimi şart.
    expect(c).toMatch(/@custom-variant mobil \{/);
    expect(c).not.toMatch(/@custom-variant \w+ \(@media [^)]*\),/);
  });

  it("soru kartı seçenekleri dokunmatikte ezilmez (44 px kuralı flex korumasını kaldırır)", () => {
    const css = read("../components/chat/chat.css");
    expect(css).toMatch(/\.s-secenek \{[^}]*flex: none;/);
    // Alçak sohbet alanında kart alana sığdırılmaz (uzun soruda liste sıfıra inmesin).
    expect(read("../components/coordinator/question-card.tsx")).toMatch(
      /h < MIN_CLAMP_FIELD\) card\.style\.removeProperty\("--kart-en-cok"\)/,
    );
  });

  it("sayfanın kendisi kaymaz, denetimlerde yazı seçilmez, basış tepkisi var", () => {
    const c = read("globals.css");
    expect(c).toMatch(/html,\s*body \{\s*overscroll-behavior: none;/);
    expect(c).toMatch(/-webkit-touch-callout: none/);
    expect(c).toMatch(/:active:not\(:disabled\) \{\s*opacity: 0\.55/);
    // Gövde yüksekliği 100vh değil (tarayıcı çubuğu açıkken taşar).
    expect(read("layout.tsx")).not.toMatch(/(?<![\w-])(min-h-screen|h-screen)(?![\w-])/);
  });

  it("ana ekran uygulaması: servis çalışanı her sayfada kaydedilir, açılış ekranı ve iOS etiketi var", () => {
    const l = read("layout.tsx");
    expect(l).toMatch(/<PwaRecord \/>/);
    expect(l).toMatch(/startupImage: openingConnections\(/);
    expect(l).toMatch(/name="apple-mobile-web-app-capable" content="yes"/);
    expect(l).toMatch(/statusBarStyle: "default"/);
  });

  it("bağlantı yok kabuğu: servis çalışanı gezinmede sunucuya ulaşamazsa kendi kendine yeten sayfayı verir", () => {
    const sw = read("../../public/sw.js");
    expect(sw).toMatch(/addEventListener\("fetch"/);
    expect(sw).toMatch(/istek\.mode !== "navigate"/);
    expect(sw).toMatch(/c\.addAll\(\[CEVRIMDISI, IKON\]\)/);
    const html = read("../../public/cevrimdisi.html");
    // Dış dosya yok: sunucu kapalıyken yüklenemez.
    expect(html).not.toMatch(/<link|<script[^>]*src=|<img|@import|url\(/);
    expect(html).toMatch(/fetch\("\/api\/saglik"/);
    expect(html).toMatch(/env\(safe-area-inset-bottom/);
    // Yakınlaştırma burada da kısıtlanmaz.
    expect(html).not.toMatch(/user-scalable|maximum-scale/);
  });

  it("Safari her push için bildirim gösterir; abonelik yenilenince sunucuya bildirilir", () => {
    const sw = read("../../public/sw.js");
    expect(sw).toMatch(/if \(!SAFARI && wins\.some/);
    expect(sw).toMatch(/addEventListener\("pushsubscriptionchange"/);
    expect(sw).toMatch(/postMessage\(\{ tip: "git", url \}\)/);
  });

  it("telefon yazı ölçeği: ara boylar toplanır, giriş alanları 16 px kuralında kalır", () => {
    const c = read("globals.css");
    const block = c.slice(c.indexOf("Telefon yazı ölçeği"), c.indexOf("Hareket azaltma"));
    expect(block).toMatch(/\.text-xs:not\(input, select, textarea\)/);
    // Her seçici giriş alanlarını dışarıda bırakır (yoksa iOS odakta sayfayı büyütür).
    for (const line of block.split(/\r?\n/).filter((s) => /^\s*\.text-/.test(s))) {
      expect(line).toContain(":not(input, select, textarea)");
    }
  });
});
