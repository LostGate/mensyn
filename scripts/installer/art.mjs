// Yükleyici sihirbazının görselleri (Inno: 24 bit BMP). Uygulama simgesinden üretilir, depoya ikili
// dosya girmez. Sol panel "kâğıt" paletinin kenar çubuğu zemini (globals.css: --sidebar #f0ece4), üstte
// simge, altında serif "Mensyn"; başlık görseli beyaz başlık şeridinde yalnız simge.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

/** Inno'nun önerdiği boyutlar (100/150/200 % ölçek). */
export const WIZARD_SIZES = { 100: [164, 314], 150: [246, 471], 200: [328, 628] };
export const SMALL_SIZES = { 100: [55, 55], 150: [83, 83], 200: [110, 110] };
const PANEL = "#f0ece4";
const INK = "#24211c";

/**
 * Ham RGB (üstten alta) → 24 bit BMP (alttan üste, satırlar 4 bayta tamamlanır).
 * @param {number} width @param {number} height @param {Uint8Array} rgb
 */
export function bmp24(width, height, rgb) {
  if (rgb.length !== width * height * 3) throw new Error("rgb size mismatch");
  const row = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + row * height;
  const b = Buffer.alloc(size);
  b.write("BM", 0, "ascii");
  b.writeUInt32LE(size, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(width, 18);
  b.writeInt32LE(height, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeUInt32LE(row * height, 34);
  b.writeInt32LE(2835, 38);
  b.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const dst = 54 + (height - 1 - y) * row;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3;
      b[dst + x * 3] = rgb[s + 2];
      b[dst + x * 3 + 1] = rgb[s + 1];
      b[dst + x * 3 + 2] = rgb[s];
    }
  }
  return b;
}

/** @param {string} iconSvg @param {number} w @param {number} h */
function panelSvg(iconSvg, w, h) {
  const k = w / 164;
  const icon = 64 * k;
  const inner = iconSvg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${PANEL}"/>
  <svg x="${(w - icon) / 2}" y="${h * 0.3 - icon / 2}" width="${icon}" height="${icon}" viewBox="0 0 1024 1024">${inner}</svg>
  <text x="${w / 2}" y="${h * 0.3 + icon / 2 + 30 * k}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif"
    font-size="${21 * k}" fill="${INK}">Mensyn</text>
</svg>`;
}

/** @param {string} iconSvg @param {number} s */
function smallSvg(iconSvg, s) {
  const inner = iconSvg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  const icon = s * 0.78;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <rect width="${s}" height="${s}" fill="#ffffff"/>
  <svg x="${(s - icon) / 2}" y="${(s - icon) / 2}" width="${icon}" height="${icon}" viewBox="0 0 1024 1024">${inner}</svg>
</svg>`;
}

/**
 * @param {string} iconFile mensyn-ikon.svg @param {string} outDir
 * @param {{ repo: string }} o sharp'ın çözüleceği depo (Next'in bağımlılığı: apps/web)
 */
export async function makeArt(iconFile, outDir, o) {
  const sharp = createRequire(join(o.repo, "apps", "web", "package.json"))("sharp");
  const icon = readFileSync(iconFile, "utf8");
  mkdirSync(outDir, { recursive: true });
  /** @param {string} svg @param {string} name */
  const render = async (svg, name) => {
    const { data, info } = await sharp(Buffer.from(svg))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    writeFileSync(join(outDir, name), bmp24(info.width, info.height, data));
  };
  for (const [scale, [w, h]] of Object.entries(WIZARD_SIZES))
    await render(panelSvg(icon, w, h), `wizard-${scale}.bmp`);
  for (const [scale, [s]] of Object.entries(SMALL_SIZES))
    await render(smallSvg(icon, s), `small-${scale}.bmp`);
}
