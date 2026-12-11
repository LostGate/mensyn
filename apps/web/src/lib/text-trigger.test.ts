import { describe, expect, it } from "vitest";
import { filterCommand, findTrigger, applyTrigger, splitPath } from "./text-trigger";

describe("tetikBul", () => {
  it("mesajın başındaki / komut menüsünü açar", () => {
    expect(findTrigger("/", 1)).toEqual({ tur: "komut", sorgu: "", bas: 0, son: 1 });
    expect(findTrigger("/com", 4)).toEqual({ tur: "komut", sorgu: "com", bas: 0, son: 4 });
  });

  it("komut adından sonra boşluk gelince menü kapanır", () => {
    expect(findTrigger("/compact şimdi", 9)).toBeNull();
    expect(findTrigger("/compact şimdi", 14)).toBeNull();
  });

  it("ortadaki / komut sayılmaz (yol, bölü işareti)", () => {
    expect(findTrigger("a/b", 3)).toBeNull();
    expect(findTrigger("bak /x", 6)).toBeNull();
  });

  it("imleç komutun ortasındayken aralık komutun sonuna kadar uzar", () => {
    expect(findTrigger("/compact", 3)).toEqual({ tur: "komut", sorgu: "co", bas: 0, son: 8 });
  });

  it("başta ya da boşluktan sonraki @ dosya menüsünü açar", () => {
    expect(findTrigger("@", 1)).toEqual({ tur: "dosya", sorgu: "", bas: 0, son: 1 });
    expect(findTrigger("bak @src/a", 10)).toEqual({
      tur: "dosya",
      sorgu: "src/a",
      bas: 4,
      son: 10,
    });
    expect(findTrigger("satır\n@pa", 9)).toEqual({ tur: "dosya", sorgu: "pa", bas: 6, son: 9 });
  });

  it("e-posta gibi kelime içindeki @ sayılmaz", () => {
    expect(findTrigger("ali@ornek", 9)).toBeNull();
  });

  it("anmadan sonra boşluk yazılınca menü kapanır", () => {
    expect(findTrigger("@a.ts ", 6)).toBeNull();
  });
});

describe("tetikUygula", () => {
  it("komutu yazar ve sonuna boşluk koyar", () => {
    const t = findTrigger("/co", 3)!;
    expect(applyTrigger("/co", t, "compact")).toEqual({ metin: "/compact ", cursor: 9 });
  });

  it("dosyayı cümlenin ortasına yazar, kalan metni korur", () => {
    const text = "bak @ko sonra";
    const t = findTrigger(text, 7)!;
    expect(applyTrigger(text, t, "apps/web/a.ts")).toEqual({
      metin: "bak @apps/web/a.ts sonra",
      cursor: 19,
    });
  });
});

describe("komutSuz", () => {
  const list = [
    { name: "compact", description: "Konuşmayı özetle", hint: "" },
    { name: "context", description: "Bağlam kullanımı", hint: "" },
    { name: "review", description: "Kod incele, compact rapor", hint: "" },
  ];

  it("boş sorguda hepsini sırasıyla verir", () => {
    expect(filterCommand(list, "").map((k) => k.name)).toEqual(["compact", "context", "review"]);
  });

  it("adı sorguyla başlayan önce, açıklamada geçen sonda", () => {
    expect(filterCommand(list, "comp").map((k) => k.name)).toEqual(["compact", "review"]);
    expect(filterCommand(list, "CO").map((k) => k.name)).toEqual(["compact", "context", "review"]);
  });

  it("boş sorguda yerleşik komutlar skill'lerden önce gelir", () => {
    const mixed = [
      { name: "anatomy", description: "", hint: "" },
      { name: "compact", description: "", hint: "", builtin: true },
      { name: "ponytail", description: "", hint: "" },
      { name: "context", description: "", hint: "", builtin: true },
    ];
    expect(filterCommand(mixed, "").map((k) => k.name)).toEqual([
      "compact",
      "context",
      "anatomy",
      "ponytail",
    ]);
  });

  it("uymayan sorguda boş", () => {
    expect(filterCommand(list, "zzz")).toEqual([]);
  });
});

describe("yolParcala", () => {
  it("ad ve klasörü ayırır", () => {
    expect(splitPath("apps/web/a.ts")).toEqual({ ad: "a.ts", klasor: "apps/web" });
    expect(splitPath("a.ts")).toEqual({ ad: "a.ts", klasor: "" });
  });
});
