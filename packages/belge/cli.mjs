#!/usr/bin/env node
// belge: ajanların dosya çıktısı üretip görsel olarak doğrulaması için komutlar.
// Kullanım:
//   belge pdf <girdi.html> <cikti.pdf> [--yatay] [--tema acik]   HTML → PDF (Edge, A4; rapor teması varsayılan koyu)
//   belge ekran <girdi.html> <cikti.png> [--genislik 1280] [--yukseklik 800]   HTML ekran görüntüsü
//   belge office-pdf <girdi.pptx|docx|xlsx> <cikti.pdf>   Office ile PDF'e çevir (PowerPoint/Word/Excel)
//   belge onizleme <girdi.pdf> <klasor> [--dpi 70]    PDF sayfalarını PNG'ye çevir (Read ile bakmak için)
//   belge bilgi <dosya>                               Boyut ve (PDF ise) sayfa sayısı
//   belge kontrast <girdi.html> [--tema acik]         Metin/zemin kontrastını ölç (en düşük oranlar)
//   belge metin denetle <dosya> [--json]              Yapay dil ve iç ayrıntı işaretlerini say (pdf/html/md/txt/docx)
//   belge metin karsilastir <eski> <yeni>             İki belgenin işaret sayılarını yan yana ver
//   Rapor yapı taşları (koyu tema, grafikler): rapor/rapor.py · kullanım: rapor/KULLANIM.md
import { commandArgv } from "../shared/src/komut-adlari.mjs";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { audit, htmlPages, comparison, mdPages, report } from "./text-check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [command, ...rest] = commandArgv("belge", process.argv.slice(2));
const flags = new Map();
const args = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a.startsWith("--")) {
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(a.slice(2), next);
      i++;
    } else flags.set(a.slice(2), true);
  } else args.push(a);
}

function fail(message) {
  console.error(`belge: ${message}`);
  process.exit(1);
}

function need(n, usage) {
  if (args.length < n) fail(`eksik argüman. Kullanım: belge ${usage}`);
  return args.slice(0, n).map((p) => resolve(p));
}

async function withPage(viewport, fn) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "tr-TR" });
    const page = await context.newPage();
    return await fn(page);
  } finally {
    await browser.close();
  }
}

// --tema acik|koyu: rapor temasını (tema.css, <html data-tema>) baskı öncesi değiştirir.
async function applyTheme(page) {
  const theme = flags.get("tema");
  if (typeof theme !== "string") return;
  if (!["acik", "koyu"].includes(theme)) fail("--tema acik ya da koyu olmalı");
  await page.evaluate(
    (t) => globalThis.document.documentElement.setAttribute("data-tema", t),
    theme,
  );
}

function readPages(file) {
  if (!existsSync(file)) fail(`dosya yok: ${file}`);
  const uz = extname(file).toLowerCase();
  if (uz === ".pdf" || uz === ".docx") {
    const r = spawnSync("python", [resolve(here, "metin_cikar.py"), file], {
      windowsHide: true,
      encoding: "utf8",
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0) fail(`metin çıkarılamadı: ${(r.stderr || "").trim().slice(0, 400)}`);
    return JSON.parse(r.stdout);
  }
  const text = readFileSync(file, "utf8");
  if (uz === ".html" || uz === ".htm") return htmlPages(text);
  if (uz === ".md") return mdPages(text);
  return text.split(String.fromCharCode(12)); // form feed = sayfa sonu
}

function pdfPages(file) {
  // Basit sayım: /Type /Page nesneleri (sıkıştırılmış nesne akışlarında eksik sayabilir).
  const text = readFileSync(file).toString("latin1");
  return (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

switch (command) {
  case "pdf": {
    const [input, output] = need(2, "pdf <girdi.html> <cikti.pdf> [--yatay]");
    if (!existsSync(input)) fail(`girdi yok: ${input}`);
    mkdirSync(dirname(output), { recursive: true });
    await withPage({ width: 1240, height: 1754 }, async (page) => {
      await page.goto(pathToFileURL(input).href, { waitUntil: "networkidle" });
      await applyTheme(page);
      await page.pdf({
        path: output,
        format: "A4",
        landscape: flags.has("yatay"),
        printBackground: true,
        preferCSSPageSize: true,
      });
    });
    console.log(`PDF yazıldı: ${output} (${pdfPages(output)} sayfa)`);
    break;
  }
  case "ekran": {
    const [input, output] = need(2, "ekran <girdi.html> <cikti.png>");
    const width = Number(flags.get("genislik") ?? 1280);
    const height = Number(flags.get("yukseklik") ?? 800);
    mkdirSync(dirname(output), { recursive: true });
    await withPage({ width, height }, async (page) => {
      await page.goto(pathToFileURL(input).href, { waitUntil: "networkidle" });
      await page.screenshot({ path: output, fullPage: !flags.has("tek-ekran") });
    });
    console.log(`Ekran görüntüsü: ${output}`);
    break;
  }
  case "office-pdf": {
    const [input, output] = need(2, "office-pdf <girdi.pptx|docx|xlsx> <cikti.pdf>");
    if (!existsSync(input)) fail(`girdi yok: ${input}`);
    if (
      ![".pptx", ".ppt", ".docx", ".doc", ".xlsx", ".xls"].includes(extname(input).toLowerCase())
    ) {
      fail("yalnızca pptx/docx/xlsx (ve eski biçimleri) desteklenir");
    }
    mkdirSync(dirname(output), { recursive: true });
    const r = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        resolve(here, "office-pdf.ps1"),
        input,
        output,
      ],
      { windowsHide: true, encoding: "utf8", timeout: 180_000 },
    );
    if (r.status !== 0 || !existsSync(output)) {
      fail(`Office dönüştürmesi başarısız: ${(r.stderr || r.stdout || "").trim().slice(0, 600)}`);
    }
    console.log(`PDF yazıldı: ${output} (${pdfPages(output)} sayfa)`);
    break;
  }
  case "onizleme": {
    const [input, outDir] = need(2, "onizleme <girdi.pdf> <klasor> [--dpi 70]");
    if (!existsSync(input)) fail(`girdi yok: ${input}`);
    mkdirSync(outDir, { recursive: true });
    const dpi = String(flags.get("dpi") ?? 70);
    const r = spawnSync("python", [resolve(here, "onizleme.py"), input, outDir, dpi], {
      windowsHide: true,
      encoding: "utf8",
      timeout: 180_000,
    });
    if (r.status !== 0)
      fail(`önizleme başarısız: ${(r.stderr || r.stdout || "").trim().slice(0, 600)}`);
    process.stdout.write(r.stdout);
    break;
  }
  case "bilgi": {
    const [file] = need(1, "bilgi <dosya>");
    if (!existsSync(file)) fail(`dosya yok: ${file}`);
    const size = statSync(file).size;
    const pages = extname(file).toLowerCase() === ".pdf" ? ` · ${pdfPages(file)} sayfa` : "";
    console.log(`${file}: ${(size / 1024).toFixed(1)} KB${pages}`);
    break;
  }
  case "kontrast": {
    const [input] = need(1, "kontrast <girdi.html> [--tema acik]");
    if (!existsSync(input)) fail(`girdi yok: ${input}`);
    const { measureContrast } = await import("./contrast.mjs");
    const result = await withPage({ width: 794, height: 1123 }, async (page) => {
      await page.goto(pathToFileURL(input).href, { waitUntil: "networkidle" });
      await applyTheme(page);
      return page.evaluate(measureContrast);
    });
    for (const g of result) {
      console.log(
        `${g.rol.padEnd(9)} en düşük ${g.min.toFixed(2)}:1  (${g.renk} / ${g.zemin}, ${g.ornek})  · ${g.adet} öğe · eşik ${g.esik}:1 → ${g.min >= g.esik ? "geçti" : "KALDI"}`,
      );
    }
    if (result.some((g) => g.min < g.esik)) process.exit(1);
    break;
  }
  case "metin": {
    const sub = args.shift();
    if (sub === "denetle") {
      const [file] = need(1, "metin denetle <dosya> [--json]");
      const result = audit(readPages(file));
      console.log(flags.has("json") ? JSON.stringify(result, null, 2) : report(result, file));
      process.exit(result.gecti ? 0 : 1);
    } else if (sub === "karsilastir") {
      const [old, fresh] = need(2, "metin karsilastir <eski> <yeni>");
      console.log(
        comparison(audit(readPages(old)), audit(readPages(fresh)), old, fresh),
      );
    } else fail("kullanım: belge metin denetle <dosya> | belge metin karsilastir <eski> <yeni>");
    break;
  }
  default:
    console.log(
      readFileSync(fileURLToPath(import.meta.url), "utf8")
        .split("\n")
        .slice(1, 13)
        .join("\n"),
    );
    process.exit(command ? 1 : 0);
}
