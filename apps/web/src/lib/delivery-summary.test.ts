import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliverySummary } from "./delivery-summary";

let root: string;
const oldRoot = process.env.LAND_CACHE_ROOT;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ozet-test-"));
  process.env.LAND_CACHE_ROOT = join(root, "onbellek");
});
afterAll(() => {
  if (oldRoot === undefined) delete process.env.LAND_CACHE_ROOT;
  else process.env.LAND_CACHE_ROOT = oldRoot;
  rmSync(root, { recursive: true, force: true });
});

async function write(name: string, z: JSZip) {
  const f = join(root, name);
  writeFileSync(f, await z.generateAsync({ type: "nodebuffer" }));
  return f;
}

describe("teslimOzeti", () => {
  it("docx: sayfa, kelime, başlık, ilk 3 paragraf", async () => {
    const z = new JSZip();
    z.file("docProps/app.xml", "<Properties><Pages>7</Pages><Words>1234</Words></Properties>");
    z.file(
      "docProps/core.xml",
      "<cp:coreProperties><dc:title>Rapor &amp; Plan</dc:title></cp:coreProperties>",
    );
    const long = "x".repeat(300);
    z.file(
      "word/document.xml",
      `<w:document><w:body>
        <w:p><w:r><w:t>Birinci</w:t></w:r><w:r><w:t xml:space="preserve"> paragraf</w:t></w:r></w:p>
        <w:p><w:r><w:tab/></w:r></w:p>
        <w:p><w:r><w:t>${long}</w:t></w:r></w:p>
        <w:p><w:r><w:t>Üçüncü</w:t></w:r></w:p>
        <w:p><w:r><w:t>Dördüncü</w:t></w:r></w:p>
      </w:body></w:document>`,
    );
    const o = await deliverySummary(await write("a.docx", z));
    expect(o).toMatchObject({ tur: "docx", sayfa: 7, kelime: 1234, baslik: "Rapor & Plan" });
    if (o?.tur !== "docx") throw new Error("docx değil");
    expect(o.paragraflar).toHaveLength(3);
    expect(o.paragraflar[0]).toBe("Birinci paragraf");
    expect(o.paragraflar[1]!.length).toBeLessThanOrEqual(200);
    expect(o.paragraflar[2]).toBe("Üçüncü");
  });

  it("pptx: slayt sayısı ve başlıklar sayısal sırayla", async () => {
    const z = new JSZip();
    const slide = (title: string) =>
      `<p:sld><p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>gövde</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld></p:sld>`;
    for (let i = 1; i <= 10; i++) z.file(`ppt/slides/slide${i}.xml`, slide(`Başlık ${i}`));
    z.file("ppt/slides/slide11.xml", "<p:sld><a:t>Yalnız metin</a:t></p:sld>");
    const o = await deliverySummary(await write("a.pptx", z));
    expect(o).toMatchObject({ tur: "pptx", slayt: 11 });
    if (o?.tur !== "pptx") throw new Error("pptx değil");
    expect(o.basliklar).toHaveLength(8);
    expect(o.basliklar[1]).toBe("Başlık 2");
    expect(o.basliklar[7]).toBe("Başlık 8");
  });

  it("xlsx: sayfa adları ve boyutları", async () => {
    const z = new JSZip();
    z.file(
      "xl/workbook.xml",
      `<workbook><sheets><sheet name="Veri" sheetId="1" r:id="rId1"/><sheet name="Özet" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    );
    z.file(
      "xl/_rels/workbook.xml.rels",
      `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`,
    );
    z.file(
      "xl/worksheets/sheet1.xml",
      `<worksheet><dimension ref="A1:D20"/><sheetData/></worksheet>`,
    );
    z.file("xl/worksheets/sheet2.xml", `<worksheet><sheetData/></worksheet>`);
    const o = await deliverySummary(await write("a.xlsx", z));
    expect(o).toEqual({
      tur: "xlsx",
      sayfalar: [{ ad: "Veri", boyut: "A1:D20" }, { ad: "Özet" }],
    });
  });

  it("zip: girdi sayısı, toplam boyut, ilk 20 girdi", async () => {
    const z = new JSZip();
    for (let i = 0; i < 25; i++) z.file(`d/${i}.txt`, "a".repeat(10));
    const o = await deliverySummary(await write("a.zip", z));
    if (o?.tur !== "zip") throw new Error("zip değil");
    expect(o.girdiSayisi).toBe(26); // 25 dosya + d/ klasörü
    expect(o.toplamBoyut).toBe(250);
    expect(o.girdiler).toHaveLength(20);
    expect(o.girdiler[0]).toMatchObject({ ad: "d/", klasor: true });
  });

  it("ipynb: hücre sayıları, dil, ilk 3 hücre", async () => {
    const nb = {
      cells: [
        { cell_type: "markdown", source: ["# Başlık\n", "açıklama"] },
        { cell_type: "code", source: "a=1\nb=2\nc=3\nd=4\ne=5\nf=6\ng=7\nh=8" },
        { cell_type: "code", source: [] },
        { cell_type: "code", source: "print(1)" },
      ],
      metadata: { kernelspec: { language: "python" } },
    };
    const f = join(root, "a.ipynb");
    writeFileSync(f, JSON.stringify(nb));
    const o = await deliverySummary(f);
    if (o?.tur !== "ipynb") throw new Error("ipynb değil");
    expect(o).toMatchObject({ hucre: 4, kod: 3, markdown: 1, dil: "python" });
    expect(o.ilkHucreler).toHaveLength(3);
    expect(o.ilkHucreler[0]!.satirlar).toEqual(["# Başlık", "açıklama"]);
    expect(o.ilkHucreler[1]!.satirlar).toHaveLength(6);
  });

  it("bozuk, desteklenmeyen ve eksik dosyada null; ikinci çağrı önbellekten", async () => {
    const b = join(root, "bozuk.docx");
    writeFileSync(b, "zip degil");
    expect(await deliverySummary(b)).toBeNull();
    const n = join(root, "x.txt");
    writeFileSync(n, "x");
    expect(await deliverySummary(n)).toBeNull();
    expect(await deliverySummary(join(root, "yok.zip"))).toBeNull();
    const f = join(root, "b.ipynb");
    writeFileSync(f, JSON.stringify({ cells: [] }));
    const one = await deliverySummary(f);
    expect(await deliverySummary(f)).toEqual(one);
  });
});
