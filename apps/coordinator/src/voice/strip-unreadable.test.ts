import { describe, expect, it } from "vitest";
import { isSectionStart, isUnreadable } from "./strip-unreadable";
import { SentenceSplitter, voiceText } from "./sentence";

/** Akan metni küçük parçalarla bölücüden geçirir (gerçek akış gibi). */
const akit = (text: string, step = 7) => {
  const b = new SentenceSplitter();
  const out: string[] = [];
  for (let i = 0; i < text.length; i += step) out.push(...b.ekle(text.slice(i, i + step)));
  return [...out, ...b.bitir()];
};

describe("sesliMetin okunmazları ayıklar (gerçek örnekler)", () => {
  const table: [string, string, string][] = [
    // ad, girdi, beklenen seslendirme
    [
      "Windows yolu",
      "Rapor hazır, C:\\Workspace\\projeler\\magaza\\teslim\\rapor.pdf klasöründe.",
      "Rapor hazır, klasöründe.",
    ],
    [
      "Windows yolu sonda iki nokta ile",
      "Dosyayı şuraya kaydettim: C:\\Workspace\\veri\\gecici\\ses\\cikti.log",
      "Dosyayı şuraya kaydettim.",
    ],
    [
      "boşluklu Windows yolu",
      "Program C:\\Program Files\\KiCad\\bin altında duruyor.",
      "Program altında duruyor.",
    ],
    [
      "Unix yolu",
      "Değişiklik apps/coordinator/src/ses/cumle.ts dosyasında.",
      "Değişiklik dosyasında.",
    ],
    ["ev dizini yolu", "Ayar ~/.claude/settings.json içinde.", "Ayar içinde."],
    ["tek dosya adı", "PLAN.md ve kararlar.md güncellendi.", "ve güncellendi."],
    [
      "URL",
      "Sayfa https://claude.ai/code/artifact/abc123 adresinde yayında.",
      "Sayfa adresinde yayında.",
    ],
    ["www adresi", "Fiyat www.robotistan.com sitesinde 450 lira.", "Fiyat sitesinde 450 lira."],
    ["commit SHA", "Değişiklik 3f9c2ab commitiyle birleşti.", "Değişiklik commitiyle birleşti."],
    ["yalnız SHA etiketi", "Commit: 3f9c2ab1d4e5", ""],
    ["parça kodu", "Kingston KF3600C18D4/32GX belleği stokta.", "Kingston belleği stokta."],
    ["parça kodu ekli", "KF3600C18D4/32GX'i sepete ekledim.", "sepete ekledim."],
    [
      "satır içi kod",
      "Testi `npm run test -- cumle` ile çalıştırdım, hepsi geçti.",
      "Testi ile çalıştırdım, hepsi geçti.",
    ],
    [
      "kod bloğu",
      "Şunu ekledim:\n```ts\nconst x = 1;\n```\nÇalışıyor.",
      "Şunu ekledim. Çalışıyor.",
    ],
    ["işaret", "İş bitti [[sesli-bildir: x]] efendim [[yorum-katmadan-yap]].", "İş bitti efendim."],
    ["emoji ve ok", "✅ Testler geçti → birleştirildi 🚀", "Testler geçti, birleştirildi"],
    ["ayraç", "Bitti · Dosyalar · Kanıt hazır", "Bitti, Dosyalar, Kanıt hazır"],
    [
      "markdown",
      "## Durum\n- **Kart** hazır, _önemli_ kısım bitti",
      "Durum Kart hazır, önemli kısım bitti",
    ],
    [
      "tanımlayıcılar",
      "sesliMetin ve BILDIRIM_EN_FAZLA değişti, --alan bayrağı eklendi.",
      "ve değişti, bayrağı eklendi.",
    ],
    ["e-posta ve rol", "Mesajı @koordinator adresine yolladım.", "Mesajı adresine yolladım."],
    ["boş parantez", "Dosya (C:\\x\\y.txt) hazır.", "Dosya hazır."],
    ["etiketten ibaret", "Dosya yolu: C:\\Workspace\\x.md", ""],
    [
      "karışık cümle",
      "Rapor (rapor.pdf) hazır; commit a1b2c3d, dal calisan1/ses-ayiklama.",
      "Rapor hazır.",
    ],
    // okunmaya devam edenler
    [
      "sayılar",
      "Toplam 23.279 lira, yüzde 10 indirimle.",
      "Toplam 23.279 lira, yüzde 10 indirimle.",
    ],
    [
      "kısaltmalar",
      "RTX 4090 ve PDF raporu hazır, ESP32 de geldi.",
      "RTX 4090 ve PDF raporu hazır, ESP32 de geldi.",
    ],
    [
      "kesir ve eğik çizgi",
      "Haftada 7/24 açık, ve/veya seçeneği var.",
      "Haftada 7/24 açık, ve/veya seçeneği var.",
    ],
    ["ürün adı", "Node.js sürümü yeterli.", "Node.js sürümü yeterli."],
    ["iş numarası", "#88 işi bitti.", "88 işi bitti."],
    [
      "tarih ve saat",
      "2026-11-24 saat 15:30'da toplantı var.",
      "2026-11-24 saat 15:30'da toplantı var.",
    ],
    ["düz cümle", "Tamamdır efendim, oldu.", "Tamamdır efendim, oldu."],
    ["kısaltma e.g.", "Durum: e.g. bu kısım hazır.", "Durum: e.g. bu kısım hazır."],
    [
      "teslim satırları",
      "Bitti: ses ayıklama · Dosyalar: apps/coordinator/src/ses/ayikla.ts\nKanıt: testler 159/159 geçti",
      "Bitti: ses ayıklama. Kanıt: testler 159/159 geçti",
    ],
    [
      "iki noktadan sonra yeni cümle",
      "Dosyayı kaydettim: C:\\x\\y.pdf Sonra bakarız.",
      "Dosyayı kaydettim. Sonra bakarız.",
    ],
  ];
  it.each(table)("%s", (_name, input, expected) => {
    expect(voiceText(input)).toBe(expected);
  });
});

describe("ekran bölümleri seslendirilmez", () => {
  it("Kaynaklar listesi okunmaz", () => {
    const md =
      "Fiyatlar güncel, en ucuzu 450 lira.\n\n**Kaynaklar:**\n- [Robotistan](https://www.robotistan.com/x)\n- Direnc.net ürün sayfası";
    expect(voiceText(md)).toBe("Fiyatlar güncel, en ucuzu 450 lira.");
    expect(akit(md)).toEqual(["Fiyatlar güncel,", "en ucuzu 450 lira."]);
  });

  it("Sources ve Ekran notu bölümleri de okunmaz; sonraki cevap yine okunur", () => {
    expect(voiceText("Hazır.\n## Sources\n1. Anthropic docs")).toBe("Hazır.");
    const b = new SentenceSplitter();
    const first = [
      ...b.ekle(
        "Bitti efendim.\nEkran notu: ayrıntılar C:\\x\\y.md dosyasında.\nBunlar da ekranda.",
      ),
      ...b.bitir(),
    ];
    expect(first).toEqual(["Bitti efendim."]);
    expect([...b.ekle("Yeni cevap geldi."), ...b.bitir()]).toEqual(["Yeni cevap geldi."]);
  });

  it("başlık tanıma: cümle içindeki 'kaynaklar' sözcüğü bölüm sayılmaz", () => {
    expect(isSectionStart("Kaynaklar:")).toBe(true);
    expect(isSectionStart("**Ekran notu:** dosya yolu")).toBe(true);
    expect(isSectionStart("### Sources")).toBe(true);
    expect(isSectionStart("Kaynaklar")).toBe(true);
    expect(isSectionStart("Kaynaklar yeterli görünüyor.")).toBe(false);
    expect(isSectionStart("Ekranda not var.")).toBe(false);
  });
});

describe("akışta ayıklama", () => {
  it("parça parça gelen yol, SHA ve parça kodu okunmaz; cümle toparlanır", () => {
    const md =
      "Kodu yazdım, testler geçti. Değişiklik apps/coordinator/src/ses/ayikla.ts dosyasında. " +
      "Commit: 3f9c2ab. Parça kodu: KF3600C18D4/32GX, fiyatı 2.500 lira.";
    expect(akit(md, 5)).toEqual([
      "Kodu yazdım, testler geçti.",
      "Değişiklik dosyasında.",
      "fiyatı 2.500 lira.",
    ]);
  });
});

describe("okunmazMi", () => {
  it.each([
    ["C:\\Workspace", true],
    ["/usr/bin", true],
    ["a1b2c3d", true],
    ["KF3600C18D4/32GX", true],
    ["ATmega328P", true],
    ["snake_case", true],
    ["fooBarBaz", true],
    ["onCevapSeslendir", true],
    ["macOS", false],
    ["MG996R", false],
    ["RTX", false],
    ["RTX4090", false],
    ["23.279", false],
    ["1/2", false],
    ["PDF", false],
    ["2026", false],
    ["$20", false],
  ])("%s → %s", (t, expected) => {
    expect(isUnreadable(t)).toBe(expected);
  });
});
