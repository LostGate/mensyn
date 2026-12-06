import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { thumbnail, videoDuration } from "./thumbnail-server";

let root: string;
let onb: string;
const oldRoot = process.env.LAND_CACHE_ROOT;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "kucuk-test-"));
  onb = join(root, "onbellek");
  process.env.LAND_CACHE_ROOT = onb;
});
afterAll(() => {
  if (oldRoot === undefined) delete process.env.LAND_CACHE_ROOT;
  else process.env.LAND_CACHE_ROOT = oldRoot;
  rmSync(root, { recursive: true, force: true });
});

const png = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#3366cc" } })
    .png()
    .toBuffer();

// Elle yazılmış minimal PDF (tek sayfa, dolu dikdörtgen).
function minimalPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>",
  ];
  const flow = "1 0 0 rg 50 50 200 300 re f";
  objects.push(`<< /Length ${flow.length} >>\nstream\n${flow}\nendstream`);
  let s = "%PDF-1.4\n";
  const ofs: number[] = [];
  objects.forEach((n, i) => {
    ofs.push(s.length);
    s += `${i + 1} 0 obj\n${n}\nendobj\n`;
  });
  const xref = s.length;
  s += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of ofs) s += `${String(o).padStart(10, "0")} 00000 n \n`;
  s += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
}

describe("kucukResim", () => {
  it("görseli genişliğe küçültür, büyütmez ve önbellekler", async () => {
    const f = join(root, "a.png");
    writeFileSync(f, await png(1200, 800));
    const r = await thumbnail(f, 480);
    expect(r?.tur).toBe("image/webp");
    const m = await sharp(r!.veri).metadata();
    expect(m.format).toBe("webp");
    expect(m.width).toBe(480);
    expect(m.height).toBe(320);
    const files = readdirSync(join(onb, "teslim-kucuk"));
    expect(files.filter((d) => d.endsWith(".webp"))).toHaveLength(1);
    const second = await thumbnail(f, 480);
    expect(second?.veri.equals(r!.veri)).toBe(true);

    const small = join(root, "k.png");
    writeFileSync(small, await png(100, 60));
    const k = await thumbnail(small, 480);
    expect((await sharp(k!.veri).metadata()).width).toBe(100);
  });

  it("içerik değişince yeni anahtar üretir", async () => {
    const f = join(root, "d.png");
    writeFileSync(f, await png(800, 400));
    await thumbnail(f, 240);
    const before = readdirSync(join(onb, "teslim-kucuk")).filter((d) => d.endsWith(".webp")).length;
    writeFileSync(f, await png(900, 400));
    utimesSync(f, new Date(), new Date(Date.now() + 5000));
    await thumbnail(f, 240);
    const later = readdirSync(join(onb, "teslim-kucuk")).filter((d) => d.endsWith(".webp")).length;
    expect(later).toBe(before + 1);
  });

  it("eşzamanlı aynı istek tek üretimi paylaşır", async () => {
    const f = join(root, "e.png");
    writeFileSync(f, await png(1000, 1000));
    const [a, b] = await Promise.all([thumbnail(f, 960), thumbnail(f, 960)]);
    expect(a).not.toBeNull();
    expect(a?.veri.equals(b!.veri)).toBe(true);
  });

  it("PDF'in ilk sayfasını çizer", async () => {
    const f = join(root, "t.pdf");
    writeFileSync(f, minimalPdf());
    const r = await thumbnail(f, 240);
    expect(r).not.toBeNull();
    const m = await sharp(r!.veri).metadata();
    expect(m.width).toBe(240);
    expect(m.height).toBe(320);
    // Ortadaki piksel kırmızı olmalı
    const { data, info } = await sharp(r!.veri).raw().toBuffer({ resolveWithObject: true });
    const i = (160 * info.width + 120) * info.channels;
    expect(data[i]).toBeGreaterThan(200);
    expect(data[i + 1]).toBeLessThan(80);
  });

  it("docx gömülü küçük resmi webp'ye çevirir, yoksa null", async () => {
    const z = new JSZip();
    z.file("word/document.xml", "<w:document/>");
    z.file("docProps/thumbnail.png", await png(300, 200));
    const f = join(root, "x.docx");
    writeFileSync(f, await z.generateAsync({ type: "nodebuffer" }));
    const r = await thumbnail(f, 240);
    expect((await sharp(r!.veri).metadata()).width).toBe(240);

    const z2 = new JSZip();
    z2.file("word/document.xml", "<w:document/>");
    const g = join(root, "y.docx");
    writeFileSync(g, await z2.generateAsync({ type: "nodebuffer" }));
    expect(await thumbnail(g, 240)).toBeNull();
  });

  it("desteklenmeyen ya da bozuk dosyada null döner", async () => {
    const t = join(root, "n.txt");
    writeFileSync(t, "merhaba");
    expect(await thumbnail(t)).toBeNull();
    const b = join(root, "bozuk.png");
    writeFileSync(b, "png degil");
    expect(await thumbnail(b)).toBeNull();
    expect(await thumbnail(join(root, "yok.png"))).toBeNull();
  });

  const hasFfmpeg = (() => {
    try {
      execFileSync("ffmpeg", ["-version"], { stdio: "ignore", windowsHide: true });
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!hasFfmpeg)("videodan kare ve süre çıkarır", async () => {
    const f = join(root, "v.mp4");
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc=duration=2:size=320x240:rate=10",
        "-pix_fmt",
        "yuv420p",
        "-y",
        f,
      ],
      { windowsHide: true },
    );
    expect(existsSync(f)).toBe(true);
    const duration = await videoDuration(f);
    expect(duration).toBeGreaterThan(1.5);
    expect(duration).toBeLessThan(2.5);
    const r = await thumbnail(f, 240);
    expect(r).not.toBeNull();
    expect((await sharp(r!.veri).metadata()).width).toBe(240);
    expect(r!.sure).toBeCloseTo(duration!, 1);
    // Önbellekten süre de gelir
    const second = await thumbnail(f, 240);
    expect(second?.sure).toBeCloseTo(duration!, 1);
  });
});
