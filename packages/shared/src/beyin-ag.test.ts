import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { connectionsExtract, brainNetwork, frontmatterSeparate } from "./beyin-ag";

const root = mkdtempSync(join(tmpdir(), "ws-beyin-"));
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("baglantilariCikar", () => {
  it("[[ad]], [[ad|metin]], [[ad#bölüm]] okur; kod içindekini atlar; tekrarı tek sayar", () => {
    const md = "[[a]] [[b|B notu]] [[c#x]] `[[d]]`\n```\n[[e]]\n```\n[[a]]";
    expect(connectionsExtract(md)).toEqual(["a", "b", "c"]);
  });
});

describe("frontmatterAyir", () => {
  it("name ve description'ı tırnaksız alır, gövdeyi ayırır", () => {
    const f = frontmatterSeparate(
      '---\nname: x\ndescription: "Bir not"\nmetadata:\n  name: y\n---\nGövde',
    );
    expect(f).toEqual({ name: "x", description: "Bir not", govde: "Gövde" });
  });
});

describe("beyinAgi", () => {
  write("kimlik/ali-profili.md", "# Profil\n[[rapor-pdf]]\n");
  write("kurallar/is-turleri/kod.md", "# Kod\n[[uc-ajan]] [[yok-boyle]]\n");
  write(
    "dersler/en-fazla-3-ajan.md",
    "---\nname: uc-ajan\ndescription: En fazla ajan\n---\n# Ajan\n",
  );
  write("dersler/rapor-pdf.md", "Rapor [[ali-profili]] [[robot-projesi/kararlar]] [[rapor-pdf]]\n");
  write("dersler/MEMORY.md", "[[rapor-pdf]]\n");
  write("projeler/robot-projesi/kararlar.md", "# Kararlar\n[[render/x]]\n");
  write("projeler/robot-projesi/teknik.md", "[[rapor-pdf]]\n");
  write("referanslar/render/x/NEDEN.md", "# X\n[[arayuz/x]] [[ikiz]]\n");
  write("referanslar/arayuz/x/NEDEN.md", "# X2\n");
  write("referanslar/INDEX.md", "dizin\n");
  write("dersler/yalniz.md", "bağlantısız\n");
  write("kurallar/ekip/ikiz.md", "---\nname: ikiz\n---\n");
  write("dersler/ikiz-2.md", "---\nname: ikiz\n---\n");
  const network = brainNetwork(root, new Date("2026-10-20T00:00:00Z"));
  const node = (id: string) => network.dugumler.find((d) => d.id === id);

  it("düğümleri türüyle toplar; dizin dosyalarını ve diğer proje notlarını almaz", () => {
    expect(network.dugumler.map((d) => `${d.tur}:${d.id}`).sort()).toEqual([
      "ders:dersler/en-fazla-3-ajan",
      "ders:dersler/ikiz-2",
      "ders:dersler/rapor-pdf",
      "ders:dersler/yalniz",
      "karar:projeler/robot-projesi/kararlar",
      "kimlik:kimlik/ali-profili",
      "kural:kurallar/ekip/ikiz",
      "kural:kurallar/is-turleri/kod",
      "referans:referanslar/arayuz/x/NEDEN",
      "referans:referanslar/render/x/NEDEN",
    ]);
    expect(node("dersler/en-fazla-3-ajan")).toMatchObject({
      ad: "en-fazla-3-ajan",
      baslik: "Ajan",
      aciklama: "En fazla ajan",
      yol: "dersler/en-fazla-3-ajan.md",
      icerik: "# Ajan\n",
    });
    expect(node("referanslar/render/x/NEDEN")?.ad).toBe("render/x");
    expect(node("dersler/rapor-pdf")?.baslik).toBe("rapor-pdf");
  });

  it("dosya adı, frontmatter name, kimlik ve özel adlarla çözer; kendine bağlantıyı saymaz", () => {
    expect(network.kenarlar).toEqual([
      { kaynak: "kimlik/ali-profili", hedef: "dersler/rapor-pdf" },
      { kaynak: "kurallar/is-turleri/kod", hedef: "dersler/en-fazla-3-ajan" },
      { kaynak: "dersler/rapor-pdf", hedef: "kimlik/ali-profili" },
      { kaynak: "dersler/rapor-pdf", hedef: "projeler/robot-projesi/kararlar" },
      { kaynak: "projeler/robot-projesi/kararlar", hedef: "referanslar/render/x/NEDEN" },
      { kaynak: "referanslar/render/x/NEDEN", hedef: "referanslar/arayuz/x/NEDEN" },
    ]);
    expect(node("dersler/rapor-pdf")).toMatchObject({ giden: 2, gelen: 1 });
  });

  it("bulunamayan ve belirsiz adları kopuk, ilişkisiz notu bağlantısız sayar", () => {
    expect(network.kopuk).toEqual([
      { kaynak: "kurallar/is-turleri/kod", yazilan: "yok-boyle" },
      { kaynak: "referanslar/render/x/NEDEN", yazilan: "ikiz" },
    ]);
    expect(network.baglantisiz.sort()).toEqual([
      "dersler/ikiz-2",
      "dersler/yalniz",
      "kurallar/ekip/ikiz",
    ]);
    expect(network.uretildi).toBe("2026-10-20T00:00:00.000Z");
  });

  it("beyin yoksa boş ağ döner", () => {
    expect(brainNetwork(join(root, "yok")).dugumler).toEqual([]);
  });
});
