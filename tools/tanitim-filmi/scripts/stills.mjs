// Kare paftası için seçili kareleri PNG olarak çıkarır (tek paketleme, tek tarayıcı).
// Kullanım: node scripts/stills.mjs <Mensyn169|Mensyn916> <çıktı klasörü> <kare1,kare2,...> [ölçek]
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition, openBrowser } from "@remotion/renderer";
import path from "node:path";
import fs from "node:fs";

const [, , id, outDir, framesArg, scaleArg] = process.argv;
const frames = framesArg.split(",").map(Number);
const scale = Number(scaleArg ?? 0.5);
fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({
  entryPoint: path.resolve("src/index.ts"),
  publicDir: path.resolve("public"),
});
const browser = await openBrowser("chrome");
const composition = await selectComposition({
  serveUrl,
  id,
  puppeteerInstance: browser,
  inputProps: { githubUrl: "" },
});
for (const frame of frames) {
  const output = path.join(outDir, `${id}-${String(frame).padStart(4, "0")}.png`);
  await renderStill({
    serveUrl,
    composition,
    frame,
    output,
    scale,
    puppeteerInstance: browser,
    inputProps: { githubUrl: "" },
  });
  console.log(output);
}
await browser.close({ silent: true });
