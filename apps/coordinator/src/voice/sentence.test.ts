import { describe, expect, it } from "vitest";
import {
  extractNotifications,
  SentenceSplitter,
  isStopCommand,
  isCloseCommand,
  isEarlyReplyRepeat,
  voiceText,
  isSilentAnswer,
  maySilent,
  voiceModeInstruction,
  findOrientation,
} from "./sentence";

describe("sesliMetin", () => {
  it("markdown işaretlerini temizler, tabloyu ve bağlantı adresini atar", () => {
    expect(voiceText("## Durum\n- **Kart** `v2` hazır")).toBe("Durum Kart hazır");
    expect(voiceText("[rapor](https://x.com/a) ve https://y.com burada")).toBe("rapor ve burada");
    expect(voiceText("| a | b |\n|---|---|\n| 1 | 2 |")).toBe("");
    expect(voiceText("1. ilk _önemli_ adım")).toBe("ilk önemli adım");
  });
});

describe("CumleBolucu", () => {
  it("parça parça gelen metni cümle sınırında verir; ondalık sayıyı bölmez", () => {
    const b = new SentenceSplitter();
    expect(b.ekle("Merhaba dün")).toEqual([]);
    expect(b.ekle("ya. Oran 3.")).toEqual(["Merhaba dünya."]);
    expect(b.ekle("5 oldu! Sonra")).toEqual(["Oran 3.5 oldu!"]);
    expect(b.bitir()).toEqual(["Sonra"]);
  });

  it("kod bloğunu okumaz; işaret parça sınırına düşse de", () => {
    const b = new SentenceSplitter();
    const out = [
      ...b.ekle("Şunu çalıştır:\n`"),
      ...b.ekle("``bash\nnpm test. ok\n``"),
      ...b.ekle("`\nBitti. "),
      ...b.bitir(),
    ];
    expect(out).toEqual(["Şunu çalıştır:", "Bitti."]);
  });

  it("satır sonu da sınırdır; boş parçalar atlanır", () => {
    const b = new SentenceSplitter();
    expect(b.ekle("- birinci madde\n\n- ikinci madde\n")).toEqual([
      "birinci madde",
      "ikinci madde",
    ]);
  });
});

describe("CumleBolucu erken bölme", () => {
  it("uzun parçayı noktalı virgül ve (eşiği geçince) virgülde böler", () => {
    const b = new SentenceSplitter();
    expect(b.ekle("Ben koordinatörüm; işleri dağıtırım")).toEqual(["Ben koordinatörüm;"]);
    const long = "küçük işleri kendim yapıyorum, büyüklerini doğru uzmana paslıyorum ve sonra";
    expect(b.ekle(` ${long}`)).toEqual(["işleri dağıtırım küçük işleri kendim yapıyorum,"]);
    expect(b.bitir()).toEqual(["büyüklerini doğru uzmana paslıyorum ve sonra"]);
  });
});

describe("ilk parça ve kapanış", () => {
  it("ilk parçayı ilk virgülde ya da ~40 karakterde verir, sonrakileri cümle sonunda", () => {
    const b = new SentenceSplitter();
    expect(b.ekle("Tamam Kullanıcı, raporu hemen")).toEqual(["Tamam Kullanıcı,"]);
    expect(b.ekle(" hazırlıyorum, birazdan")).toEqual([]);
    const c = new SentenceSplitter();
    expect(c.ekle("Bu kısa ama virgülsüz ve oldukça uzun bir açılış cümlesi")).toEqual([
      "Bu kısa ama virgülsüz ve oldukça uzun",
    ]);
  });

  it("kapanış işaretini seslendirmez", () => {
    const b = new SentenceSplitter();
    expect([...b.ekle("Görüşürüz Ali. [[sesli-"), ...b.ekle("kapat]]"), ...b.bitir()]).toEqual([
      "Görüşürüz Ali.",
    ]);
  });

  it("tek başına kapatma komutlarını tanır, cümle içindekileri tanımaz", () => {
    for (const k of ["Kapat.", "tamam kapat", "Kapatabilirsin lütfen", "Bu kadar!", "görüşürüz"]) {
      expect(isCloseCommand(k)).toBe(true);
    }
    for (const k of ["raporu kapat ve gönder", "kapatma", "kapak görselini değiştir"]) {
      expect(isCloseCommand(k)).toBe(false);
    }
  });

  it("tek başına durdurma komutlarını tanır; içinde 'dur' geçen sözleri tanımaz", () => {
    for (const k of [
      "Dur!",
      "dur dur",
      "İptal.",
      "iptal et lütfen",
      "Vazgeç",
      "tamam dur",
      "hepsini durdur",
    ]) {
      expect(isStopCommand(k)).toBe(true);
    }
    for (const k of [
      "dur başka bir şey soracağım",
      "durum ne",
      "rapor ne durumda",
      "logoyu iptal etme",
    ]) {
      expect(isStopCommand(k)).toBe(false);
    }
  });
});

describe("ön cevap tekrarı", () => {
  it("onay kalıbı ya da ön cevabı tekrar eden açılış tekrar sayılır", () => {
    expect(isEarlyReplyRepeat("Tamam,", "Tamam, anladım.")).toBe(true);
    expect(isEarlyReplyRepeat("Tamam, sorun yok.", "Hemen bakıyorum.")).toBe(true);
    expect(isEarlyReplyRepeat("Hemen bakıyorum,", "Hemen bakıyorum.")).toBe(true);
    expect(isEarlyReplyRepeat("Kart yarın geliyor.", "Tamam, anladım.")).toBe(false);
    expect(isEarlyReplyRepeat("Tamam, kart yarın geliyor.", "Tamam, anladım.")).toBe(false);
  });
});

describe("sessiz işareti ([[sesli-sessiz]])", () => {
  it("talimat sessiz cevap kuralını içerir", () => {
    for (const y of ["pencere", "disi"] as const)
      expect(voiceModeInstruction(y)).toContain("your reply must be only [[sesli-sessiz]]");
  });

  it("yalnız işaret olan cevap sessizdir; metinli cevap değildir", () => {
    expect(isSilentAnswer("[[sesli-sessiz]]")).toBe(true);
    expect(isSilentAnswer("  [[sesli-sessiz]]\n")).toBe(true);
    expect(isSilentAnswer("[[sesli-sessiz]] Tamamdır.")).toBe(false);
    expect(isSilentAnswer("")).toBe(false);
  });

  it("akan metin işarete dönüşebiliyorsa bekletilir", () => {
    for (const t of ["", " ", "[", "[[ses", "[[sesli-ses", "[[sesli-sessiz]]"])
      expect(maySilent(t)).toBe(true);
    for (const t of ["Tamam", "[[x", "[[sesli-kapat]]", "[[sesli-sessiz]] ok"])
      expect(maySilent(t)).toBe(false);
  });

  it("işaret hiçbir zaman seslendirilmez", () => {
    expect(voiceText("[[sesli-sessiz]]")).toBe("");
    const b = new SentenceSplitter();
    expect([...b.ekle("[[sesli-sessiz]]"), ...b.bitir()]).toEqual([]);
  });
});

describe("takip penceresi", () => {
  it("yönelim yalnız pencere bilgisinden gelir; söz içeriği hitap sayılmaz", () => {
    expect(findOrientation(true)).toBe("pencere");
    expect(findOrientation(false)).toBe("disi");
  });

  it("talimat pencere bilgisini taşır; dışındaki belirsiz söz için sessiz kalmayı söyler", () => {
    expect(voiceModeInstruction("pencere")).toContain('<sesli-mod yonelim="pencere">');
    expect(voiceModeInstruction("pencere")).toContain("Follow-up window: inside.");
    expect(voiceModeInstruction("pencere")).toContain(
      "If you are not sure and the speech looks like a continuation of the earlier conversation, answer",
    );
    const outside = voiceModeInstruction("disi");
    expect(outside).toContain("Follow-up window: outside.");
    expect(outside).toContain("If you are not sure, stay silent");
    expect(outside).not.toContain("devamı gibiyse cevapla");
    expect(outside).not.toContain("Jarvis");
  });
});

describe("sesli bildirim işareti", () => {
  it("işareti ayıklar: metin işaretsiz, cümle ayrı; boş işaret atılır", () => {
    expect(
      extractNotifications("Envanter tamam.\n\n[[sesli-bildir:  Envanter işi\n bitti efendim. ]]"),
    ).toEqual({ metin: "Envanter tamam.", notifications: ["Envanter işi bitti efendim."] });
    expect(extractNotifications("Tamam. [[sesli-bildir: ]]")).toEqual({
      metin: "Tamam.",
      notifications: [],
    });
    expect(extractNotifications("Düz metin.")).toEqual({ metin: "Düz metin.", notifications: [] });
  });

  it("seslendirilen metinde işaret okunmaz", () => {
    expect(voiceText("Rapor hazır. [[sesli-bildir: Rapor hazır efendim.]]")).toBe("Rapor hazır.");
  });
});
