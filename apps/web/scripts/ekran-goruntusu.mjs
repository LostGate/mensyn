// Arayüzün açık ve koyu temada tam sayfa ekran görüntülerini alır (PLAN M5: görsel kontrol).
// Sistemdeki Edge kullanılır, ayrı tarayıcı indirilmez.
// Kullanım: node apps/web/scripts/ekran-goruntusu.mjs [çıktı-klasörü] [yol...]
// Varsayılan klasör: <kök>\veri\ekran (Git dışında).
import { yerCoz } from "../../../packages/shared/src/yerlesim.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { workspaceRoot } from "../../../packages/nazik/root.mjs";

const base = process.env.WS_URL ?? "http://127.0.0.1:4100";
const outDir = process.argv[2] ?? yerCoz(workspaceRoot(), "veri", "ekran");
const paths = process.argv.slice(3);
if (paths.length === 0) paths.push("/", "/toplanti");
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      colorScheme: scheme,
      locale: "tr-TR",
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    for (const path of paths) {
      await page.goto(base + path, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
      // İçerik kabuk içindeki <main>'de kayar; tam sayfa için görünüm yüksekliği içeriğe açılır.
      const height = await page.evaluate(() => {
        const main = document.querySelector("main");
        const inner = main?.querySelector("[data-scroll]") ?? main;
        return Math.min(6000, Math.max(860, (inner?.scrollHeight ?? 0) + 60));
      });
      await page.setViewportSize({ width: 1280, height });
      await page.waitForTimeout(150);
      const name = (
        path === "/" ? "ana" : path.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-")
      ).slice(0, 40);
      const file = join(outDir, `${name}-${scheme}.png`);
      await page.screenshot({ path: file, fullPage: true });
      console.log(file);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
