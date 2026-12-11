import { describe, expect, it } from "vitest";
import type { ChatItem } from "@workspace/shared";
import { stepText, stepOngoing, workSummary, resultSites } from "./step-summary";
import { firstSentence, isTeamOpen, teamMessage } from "./team-message";
import { separateToBlocks, lineInner, numberColumn } from "./markdown-parse";
import { sameItems, block, type StepItem } from "./timeline";

const z = "2026-12-01T00:00:00.000Z";
const tool = (
  id: string,
  name: string,
  summary: string,
  input: object,
  result?: string,
): StepItem => ({
  id,
  at: z,
  kind: "arac",
  name: name,
  summary: summary,
  text: "",
  detail: JSON.stringify(input) + (result === undefined ? "" : `\n\n— sonuç —\n${result}`),
});

describe("markdown blokları", () => {
  it("başlık seviyelerini, alıntıyı ve çizgiyi ayırır", () => {
    const b = separateToBlocks("# Bir\n## İki\n#### Dört\n\n> alıntı\n> devam\n\n---\n\nmetin");
    expect(b.map((x) => x.tur)).toEqual(["h", "h", "h", "alinti", "cizgi", "p"]);
    expect(b.slice(0, 3).map((x) => (x.tur === "h" ? x.seviye : 0))).toEqual([1, 2, 3]);
    expect(b[3]).toMatchObject({ metin: "alıntı\ndevam" });
  });

  it("iç içe listeyi ve yazılan numarayı korur; boş satır listeyi bölmez", () => {
    const b = separateToBlocks("1. a\n\n2. b\n10. on\n   - iç\n     - daha iç\n   devam");
    expect(b).toHaveLength(1);
    const l = b[0]!.tur === "liste" ? b[0]!.liste : null;
    expect(l?.ordered).toBe(true);
    expect(l?.maddeler.map((m) => m.no)).toEqual([1, 2, 10]);
    const inner = l!.maddeler[2]!.alt[0]!;
    expect(inner.ordered).toBe(false);
    expect(inner.maddeler[0]!.alt[0]!.maddeler[0]!.metin).toBe("daha iç devam");
  });

  it("madde ve numaralı liste art arda gelirse ayrı listeler olur", () => {
    const b = separateToBlocks("- a\n- b\n1. bir\n2. iki");
    expect(b.map((x) => (x.tur === "liste" ? x.liste.ordered : null))).toEqual([false, true]);
  });

  it("tablo hizasını çizgi satırından okur, sayı sütununu bulur", () => {
    const b = separateToBlocks(
      "| Ad | Akım | Not |\n|:---|---:|:---:|\n| A | 2,0 A | iyi |\n| B | ₺180 | — |",
    );
    expect(b[0]).toMatchObject({ tur: "tablo", alignment: [null, "sag", "orta"] });
    const body = b[0]!.tur === "tablo" ? b[0]!.satirlar.slice(1) : [];
    expect(numberColumn(body, 1)).toBe(true);
    expect(numberColumn(body, 0)).toBe(false);
    expect(numberColumn([], 0)).toBe(false);
  });

  it("çizgi satırı olmayan tabloda da başlık ilk satırdır", () => {
    const b = separateToBlocks("| a | b |\n| 1 | 2 |");
    expect(b[0]).toMatchObject({
      tur: "tablo",
      satirlar: [
        ["a", "b"],
        ["1", "2"],
      ],
    });
  });
});

describe("satır içi biçimler", () => {
  it("kalın, eğik, çizili, kod ve bağlantıyı ayırır", () => {
    const p = lineInner("**kalın** *eğik* ~~çizili~~ `kod` [belge](https://ornek.com/a)");
    expect(p.filter((x) => x.tur !== "metin").map((x) => x.tur)).toEqual([
      "kalin",
      "egik",
      "cizili",
      "kod",
      "bag",
    ]);
    expect(p.at(-1)).toMatchObject({ metin: "belge", chip: false });
  });

  it("çıplak adres kaynak çipi olur; sondaki noktalama adrese girmez", () => {
    const p = lineInner("Stokta https://www.robotistan.com/tmc2209.");
    expect(p[1]).toEqual({
      tur: "bag",
      metin: "robotistan.com",
      url: "https://www.robotistan.com/tmc2209",
      chip: true,
    });
    expect(p[2]).toEqual({ tur: "metin", metin: "." });
  });

  it("[kaynak](adres) ve [1](adres) çip olur, site adıyla yazılır", () => {
    expect(lineInner("[kaynak](https://github.com/x)")[0]).toMatchObject({
      chip: true,
      metin: "github.com",
    });
    expect(lineInner("[1](https://github.com/x)")[0]).toMatchObject({
      chip: true,
      metin: "github.com",
    });
  });

  it("çarpma işareti ve alt çizgili ad eğik sayılmaz", () => {
    expect(lineInner("2 * 3 * 4 ve dosya_adi_uzun.py").every((x) => x.tur === "metin")).toBe(true);
  });
});

describe("ekip mesajı", () => {
  it("ara sonucu etiketlerinden ayırır", () => {
    const m = teamMessage("[robot-projesi] [#141] Ara sonuç: tork tablosu hazır, sırada test var.");
    expect(m).toMatchObject({
      tur: "ara",
      proje: "robot-projesi",
      no: 141,
      ozet: "tork tablosu hazır, sırada test var.",
    });
    expect(isTeamOpen(m)).toBe(false);
  });

  it("teslim bloğunda özet Bitti satırıdır, kalanlar ayrıntıdır", () => {
    const m = teamMessage(
      "[workspace] [#7]\nBitti: sürücüler karşılaştırıldı · Dosyalar: teslim/a.pdf\nKanıt: 3/3 stokta\nÖz puan: 4/5",
    );
    expect(m.tur).toBe("teslim");
    expect(m.ozet).toBe("sürücüler karşılaştırıldı");
    expect(m.ayrinti).toEqual(["Kanıt: 3/3 stokta", "Öz puan: 4/5"]);
    expect(isTeamOpen(m)).toBe(true);
  });

  it("soru açık kalır; etiketsiz mesaj nottur", () => {
    expect(isTeamOpen(teamMessage("[x] [#1] Soru: 1,5 mi 2 mi?"))).toBe(true);
    expect(teamMessage("Not: sıra boş")).toMatchObject({ tur: "diger", ozet: "sıra boş" });
    expect(teamMessage("")).toMatchObject({ tur: "diger", ozet: "" });
  });
});

describe("teslimin ilk cümlesi", () => {
  it("ilk cümlede durur, iç noktalarda bölünmez", () => {
    expect(firstSentence("Kart küçüldü (v2.1). Sonra testler geçti.")).toBe("Kart küçüldü (v2.1).");
    expect(firstSentence("örn. iki satır\nbirleşir")).toBe("örn. iki satır birleşir");
    expect(firstSentence("Tek cümle")).toBe("Tek cümle");
  });
});

describe("sohbet blokları", () => {
  const items: ChatItem[] = [
    { id: "k", at: z, kind: "kullanici", text: "soru" },
    { id: "d", at: z, kind: "dusunme", text: "düşünce", done: true, seconds: 4 },
    tool("a1", "Read", "x/durum.md", { file_path: "durum.md" }, "42 satır"),
    tool("a2", "Bash", "npm test", { command: "npm test" }),
    { id: "c", at: z, kind: "asistan", text: "cevap", done: true },
    { id: "s", at: z, kind: "sistem", text: "@calisan4 işi aldı" },
    { id: "e1", at: z, kind: "ekip", from: "calisan4", text: "[p] [#1] Ara sonuç: taslak" },
    { id: "e2", at: z, kind: "ekip", from: "calisan4", text: "[p] [#1]\nBitti: iş tamam" },
    { id: "bos", at: z, kind: "asistan", text: " ", done: true },
  ];

  it("adımları ve küçük ekip mesajlarını gruplar; biten iş tek başına kalır", () => {
    const b = block(items);
    expect(b.map((x) => x.tur)).toEqual(["oge", "calisma", "oge", "ekip", "oge"]);
    expect(b[1]).toMatchObject({ adimlar: [{ id: "d" }, { id: "a1" }, { id: "a2" }] });
    expect(b[3]).toMatchObject({ ogeler: [{ id: "s" }, { id: "e1" }] });
    expect(b[4]).toMatchObject({ oge: { id: "e2" } });
  });

  it("aynı öğeleri taşıyan grup yeniden çizilmez (memo karşılaştırması)", () => {
    const a = block(items)[1]!;
    const b = block([...items, { id: "yeni", at: z, kind: "asistan", text: "x" }])[1]!;
    expect(a.tur === "calisma" && b.tur === "calisma" && sameItems(a.adimlar, b.adimlar)).toBe(
      true,
    );
    expect(sameItems([1, 2], [1, 3])).toBe(false);
    expect(sameItems([1], [1, 2])).toBe(false);
  });

  it("süren adım şimdiki, biten adım geçmiş zamanla yazılır", () => {
    const finished = items[2] as StepItem;
    const ongoing = items[3] as StepItem;
    expect(stepOngoing(finished, true)).toBe(false);
    expect(stepOngoing(ongoing, true)).toBe(true);
    expect(stepOngoing(ongoing, false)).toBe(false);
    expect(stepText(finished, false)).toEqual({ verb: "Okudu", hedef: "durum.md" });
    expect(stepText(ongoing, true)).toEqual({ verb: "Çalıştırıyor", hedef: "npm test" });
    expect(stepText(items[1] as StepItem, false)).toEqual({ verb: "Düşündü", hedef: "4 sn" });
  });

  it("grup özeti geçmiş zamanlı tek satırdır", () => {
    const steps = items.slice(1, 4) as StepItem[];
    expect(workSummary(steps).metin).toBe("1 dosya okudu, 1 komut çalıştırdı");
    expect(workSummary([items[1] as StepItem]).metin).toBe("Düşündü");
    const edit = tool("e", "Edit", "a.ts", { old_string: "a", new_string: "a\nb" }, "ok");
    expect(workSummary([edit])).toMatchObject({ metin: "1 dosya düzenledi", add: 1, del: 0 });
  });

  it("reddedilen ya da hata veren araç yapılmış sayılmaz, özet sonunda ayrı görünür", () => {
    const ok = tool("e1", "Write", "a.txt", { file_path: "a.txt", content: "a" }, "ok");
    const denied = {
      ...tool(
        "e2",
        "Write",
        "b.txt",
        { file_path: "b.txt", content: "b" + String.fromCharCode(10) + "c" },
        "denied",
      ),
      error: true,
    } as StepItem;
    expect(workSummary([denied])).toEqual({ metin: "1 başarısız", add: 0, del: 0 });
    expect(workSummary([ok, denied])).toEqual({
      metin: "1 dosya düzenledi, 1 başarısız",
      add: 1,
      del: 0,
    });
  });

  it("arama sonucundaki siteleri tekilleştirir", () => {
    const a = tool(
      "w",
      "WebSearch",
      "tmc2209",
      { query: "tmc2209" },
      "https://www.a.com/x https://a.com/y https://b.org/z",
    );
    expect(resultSites(a as Extract<StepItem, { kind: "arac" }>)).toEqual({
      sites: ["a.com", "b.org"],
      toplam: 2,
    });
  });
});
