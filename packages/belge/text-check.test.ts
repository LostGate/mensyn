import { describe, expect, it } from "vitest";
// @ts-expect-error: düz JS modülü
import { audit, htmlPages, mdPages } from "./text-check.mjs";

const cleanFirst =
  "Sonuç\nHerdr güçlü bir rakip olabilir ama farkımız iş akışında.\nEn önemli bulgular\n1. Uzak makine yok.";

describe("metin denetle", () => {
  it("temiz metni geçirir", () => {
    const s = audit([cleanFirst.replace("güçlü bir", "ciddi"), "Ek sayfa. Ayrıntılar burada."]);
    expect(s.agirToplam).toBe(0);
    expect(s.ilkSayfa.gecti).toBe(true);
    expect(s.gecti).toBe(true);
  });

  it("yapay dil işaretlerini sayar", () => {
    const s = audit([
      cleanFirst,
      "Bu bir araç değil, bir yaşam biçimi — gerçekten. Sonuç olarak süreç sağlanmaktadır. Peki bu ne demek? Kod commit edildi.",
    ]);
    expect(s.isaretler.degilKalibi.sayi).toBe(1);
    expect(s.isaretler.uzunTire.sayi).toBe(1);
    expect(s.isaretler.kapanis.sayi).toBe(1);
    expect(s.isaretler.kalipSozcuk.sayi).toBeGreaterThanOrEqual(1); // "güçlü bir"
    expect(s.isaretler.trKalip.ornek.some((o: string) => o.includes("-mektedir"))).toBe(true);
    expect(s.isaretler.icAyrinti.sayi).toBe(1);
    expect(s.gecti).toBe(false);
  });

  it("ilk sayfa sınırını ve başlıklarını denetler", () => {
    const long = "Sonuç bulgu " + "kelime ".repeat(300);
    expect(audit([long]).ilkSayfa.gecti).toBe(false);
    expect(audit(["Merhaba dünya."]).ilkSayfa.sonucVar).toBe(false);
  });

  it("açıklamasız kısaltmayı bulur, açıklananı geçirir", () => {
    const s = audit([cleanFirst, "SSH (uzak bağlantı) ile bağlanır. VPS kullanılır."]);
    expect(s.isaretler.aciklamasizTerim.ornek).toEqual(["VPS"]);
  });

  it("HTML'i sayfalara böler, stil ve etiketleri atar", () => {
    const html =
      '<style>.a{}</style><section class="page"><h1>Bir</h1></section><section class="page x"><p>İki &amp; üç</p></section>';
    // Başlıklar \uE000 ile işaretlenir (retorik soru denetimi için).
    expect(htmlPages(html)).toEqual(["\uE000Bir", "İki & üç"]);
  });

  it("alıntı olarak işaretli metni saymaz", () => {
    const html =
      '<section class="page"><p>Sonuç ve bulgu.</p><table><tr><td class="metin alinti">Bu bir araç değil, bir devrim — gerçekten</td></tr></table></section>';
    const s = audit(htmlPages(html));
    expect(s.isaretler.degilKalibi.sayi).toBe(0);
    expect(s.isaretler.uzunTire.sayi).toBe(0);
  });

  it("başlıktaki soruyu sayar, karar listesindeki soruyu saymaz", () => {
    const html =
      '<section class="page"><h3>Sonuç</h3><p>Bulgu var.</p><h2>Peki bu ne demek?</h2><ol><li>Uzak makine genel sürüme girsin mi?</li></ol></section>';
    const s = audit(htmlPages(html));
    expect(s.isaretler.trKalip.ornek.filter((o: string) => o.startsWith("retorik")).length).toBe(1);
  });

  it("Markdown ilk sayfasını ikinci bölüm başlığına kadar alır", () => {
    const md = "# Başlık\n## Sonuç\nmetin\n## Ayrıntı\nuzun";
    expect(mdPages(md)[0]).toContain("Sonuç");
    expect(mdPages(md)[0]).not.toContain("Ayrıntı");
  });
});
