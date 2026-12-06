import { describe, expect, it } from "vitest";
import { possessive, frameDuration, plainTaskName, duration } from "./background-summary";

describe("Arkada ne var metinleri", () => {
  it("iyelik eki ünlü uyumuna ve son harfe göre", () => {
    expect(possessive("Luna")).toBe("Luna'nın");
    expect(possessive("Byte")).toBe("Byte'nin");
    expect(possessive("Pixel")).toBe("Pixel'in");
    expect(possessive("Bolt")).toBe("Bolt'un");
    expect(possessive("Mochi")).toBe("Mochi'nin");
    expect(possessive("Sen")).toBe("Senin");
  });

  it("süre metni sn / dk / sa", () => {
    expect(duration(45_000)).toBe("45 sn");
    expect(duration(12 * 60_000)).toBe("12 dk");
    expect(duration(65 * 60_000)).toBe("1 sa 5 dk");
    expect(duration(120 * 60_000)).toBe("2 sa");
  });
  it("render kare başı süre: 10 sn altı tek ondalık, üstü tam saniye, dakikada dk+sn", () => {
    expect(frameDuration(5_400)).toBe("5,4 sn");
    expect(frameDuration(13_923)).toBe("14 sn");
    expect(frameDuration(80_000)).toBe("1 dk 20 sn");
    expect(frameDuration(120_000)).toBe("2 dk");
  });
});

describe("sade iş adı (ham komut yerine)", () => {
  it("komut kalıbından kullanıcı diline", () => {
    expect(plainTaskName({ etiket: "npx vitest run src/lib" })).toBe("Uygulamayı deniyor");
    expect(plainTaskName({ etiket: "blender -b sahne.blend", tur: "render" })).toBe(
      "Görüntü oluşturuyor",
    );
    expect(plainTaskName({ etiket: "node cek.mjs sahne2.json" })).toBe("Ekran görüntüsü alıyor");
    expect(plainTaskName({ etiket: "npm run build" })).toBe("Uygulamayı hazırlıyor");
    expect(plainTaskName({ etiket: "npm install sharp" })).toBe("Gerekli paketleri indiriyor");
    expect(plainTaskName({ etiket: "bash tur2.sh" })).toBe("Arka planda çalışıyor");
    expect(plainTaskName({ etiket: "node scripts/contest.mjs" })).toBe("Arka planda çalışıyor");
  });
});
