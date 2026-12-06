#!/usr/bin/env node
// eda: Elektronik Tasarım rolünün KiCad araçları (resmî kicad-cli + KiCad Python'u).
// Kullanım:
//   eda bilgi <proje.kicad_pro|.kicad_sch|.kicad_pcb>   kart/şematik özeti (JSON)
//   eda erc <sematik.kicad_sch> [--json rapor.json]      ERC; türe göre özet
//   eda drc <kart.kicad_pcb> [--json rapor.json]         DRC + bağlanmamış + şematik uyumu; özet
//   eda bom <sematik.kicad_sch> <cikti.csv>              BOM (değer+kılıfa göre gruplu; LCSC alanı dahil)
//   eda uretim <kart.kicad_pcb> <klasor>                 Gerber + delik + yerleşim (JLCPCB), gerber.zip
//   eda gorsel <kart.kicad_pcb|sematik.kicad_sch> <klasor>   PCB üst/alt 3B render; şematik PDF + sayfa PNG
//   eda calistir <betik.py> [-- argümanlar]              KiCad Python'u (import pcbnew) ile betik
// Çıktılar yalnızca çalışma dizinine yazılır. KiCad yolu: KICAD_BIN ya da varsayılan kurulum.
import { commandArgv } from "../shared/src/komut-adlari.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { kicadBinPath } from "../shared/src/makine.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [command, ...rest] = commandArgv("eda", process.argv.slice(2));

function fail(message) {
  console.error(`eda: ${message}`);
  process.exit(1);
}

function kicadBin() {
  // KICAD_BIN ya da en yeni kurulu sürüm (makineye ya da kullanıcıya kurulum; dizüstünde %LOCALAPPDATA%).
  const dir = kicadBinPath();
  if (!dir) fail("KiCad bulunamadı (KICAD_BIN ayarlayın).");
  return dir;
}

function inCwd(p) {
  const full = resolve(p);
  const rel = relative(process.cwd(), full);
  if (rel.startsWith("..") || isAbsolute(rel)) fail(`Çıktı çalışma dizini dışında olamaz: ${p}`);
  return full;
}

function run(exe, args, { quiet = false } = {}) {
  const r = spawnSync(exe, args, {
    windowsHide: true,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
  });
  if (!quiet && r.stdout?.trim()) console.log(r.stdout.trim());
  if (r.status !== 0) {
    if (r.stderr?.trim()) console.error(r.stderr.trim());
    process.exit(r.status ?? 1);
  }
  return r.stdout ?? "";
}

const cli = (...args) => run(join(kicadBin(), "kicad-cli.exe"), args, { quiet: true });
const py = (...args) => run(join(kicadBin(), "python.exe"), [join(here, "eda.py"), ...args]);

function flag(name) {
  const i = rest.indexOf(name);
  if (i < 0) return null;
  const v = rest[i + 1];
  rest.splice(i, 2);
  return v;
}

switch (command) {
  case "bilgi": {
    if (!rest[0]) fail("Kullanım: eda bilgi <dosya>");
    py("bilgi", resolve(rest[0]));
    break;
  }
  case "erc":
  case "drc": {
    const json = flag("--json");
    if (!rest[0]) fail(`Kullanım: eda ${command} <dosya> [--json rapor.json]`);
    const tmp = mkdtempSync(join(tmpdir(), "eda-"));
    const out = json ? inCwd(json) : join(tmp, `${command}.json`);
    mkdirSync(dirname(out), { recursive: true });
    const args =
      command === "erc"
        ? ["sch", "erc", "--format", "json", "--severity-all", "--output", out, resolve(rest[0])]
        : [
            "pcb",
            "drc",
            "--format",
            "json",
            "--severity-all",
            "--schematic-parity",
            "--output",
            out,
            resolve(rest[0]),
          ];
    cli(...args);
    py(`ozet-${command}`, out);
    rmSync(tmp, { recursive: true, force: true });
    break;
  }
  case "bom": {
    if (rest.length < 2) fail("Kullanım: eda bom <sematik> <cikti.csv>");
    const out = inCwd(rest[1]);
    mkdirSync(dirname(out), { recursive: true });
    cli(
      "sch",
      "export",
      "bom",
      "--fields",
      "Reference,Value,Footprint,${QUANTITY},LCSC,${DNP}",
      "--labels",
      "Referans,Değer,Kılıf,Adet,LCSC,Takılmaz",
      "--group-by",
      "Value,Footprint",
      "--exclude-dnp",
      "--output",
      out,
      resolve(rest[0]),
    );
    console.log(`EDA_SONUC ${JSON.stringify({ bom: out })}`);
    break;
  }
  case "uretim": {
    if (rest.length < 2) fail("Kullanım: eda uretim <kart> <klasor>");
    const pcb = resolve(rest[0]);
    const dir = inCwd(rest[1]);
    const gerber = join(dir, "gerber");
    mkdirSync(gerber, { recursive: true });
    cli("pcb", "export", "gerbers", "--output", `${gerber}/`, pcb);
    cli("pcb", "export", "drill", "--format", "excellon", "--output", `${gerber}/`, pcb);
    const name = basename(pcb, ".kicad_pcb");
    cli(
      "pcb",
      "export",
      "pos",
      "--format",
      "csv",
      "--units",
      "mm",
      "--side",
      "both",
      "--output",
      join(dir, `${name}-yerlesim.csv`),
      pcb,
    );
    py("zip", gerber, join(dir, `${name}-gerber.zip`));
    break;
  }
  case "gorsel": {
    if (rest.length < 2) fail("Kullanım: eda gorsel <dosya> <klasor>");
    const src = resolve(rest[0]);
    const dir = inCwd(rest[1]);
    mkdirSync(dir, { recursive: true });
    const name = basename(src).replace(/\.kicad_(pcb|sch)$/, "");
    const files = [];
    if (src.endsWith(".kicad_pcb")) {
      for (const side of ["top", "bottom"]) {
        const out = join(dir, `${name}-${side === "top" ? "ust" : "alt"}.png`);
        cli(
          "pcb",
          "render",
          "--side",
          side,
          "--width",
          "1600",
          "--height",
          "1200",
          "--quality",
          "basic",
          "--output",
          out,
          src,
        );
        files.push(out);
      }
    } else if (src.endsWith(".kicad_sch")) {
      const pdf = join(dir, `${name}-sematik.pdf`);
      cli("sch", "export", "pdf", "--output", pdf, src);
      files.push(pdf);
      // Sayfa PNG'leri (Read ile bakmak için) belge aracıyla.
      const doc = join(here, "..", "belge", "cli.mjs");
      // A3 şematikte küçük yazılar okunabilsin diye yüksek çözünürlük.
      run(process.execPath, [
        doc,
        "onizleme",
        pdf,
        join(dir, `${name}-sayfalar`),
        "--dpi",
        "160",
      ]);
    } else fail("Yalnızca .kicad_pcb veya .kicad_sch");
    console.log(`EDA_SONUC ${JSON.stringify({ goruntuler: files })}`);
    break;
  }
  case "calistir": {
    // KiCad Python'uyla betik (pcbnew): kartta toplu düzenleme için.
    const [script, ...others] = rest;
    if (!script) fail("Kullanım: eda calistir <betik.py> [-- argümanlar]");
    const i = others.indexOf("--");
    run(join(kicadBin(), "python.exe"), [
      resolve(script),
      ...(i >= 0 ? others.slice(i + 1) : others),
    ]);
    break;
  }
  default:
    fail("Komutlar: bilgi, erc, drc, bom, uretim, gorsel, calistir");
}
