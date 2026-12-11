// Kurulumun dosya adımı (scripts/setup.ps1 çağırır, Node hazır olduktan sonra): klasörler, .env,
// setup.json, sahip profili ve referans dizini. Tekrar çalıştırmak güvenli: var olan dosyaya dokunmaz,
// yalnız eksikleri yazar. Yeni kurulum İngilizce düzenle başlar (<kök>\system, data, projects); kökte
// eski düzen (sistem\, veri\) varsa onu sürdürür (yerlesim.mjs iki düzeni de okur).
//
// Kullanım:
//   node scripts/setup-files.mjs files --root <kök> --system <sistem> --templates <şablonlar>
//        [--name <ad>] [--port <port>] [--lang tr|en] [--kind tam|buro]
//   node scripts/setup-files.mjs port [--prefer 4100]      → boş web portu (port ve port+1 boş)
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { dataPlaceResolve, envFileFor, placeResolve } from "../packages/shared/src/yerlesim.mjs";
import { ensureExtensions } from "./layer-setup.mjs";

/** Profil dosyasının adı (kod `setup.json yollar.profil`'den okur). */
export const PROFILE_FILE = "owner-profile.md";
/** `.env.example`'daki örnek kök: kurulum kökle değiştirir. */
export const EXAMPLE_ROOT = "C:\\Workspace";

/**
 * Kökteki düzen: eski Türkçe düzen (sistem\ ya da veri\) varsa o, yoksa yeni düzen.
 * @param {string} root
 * @param {(p: string) => boolean} [exists]
 */
export function layout(root, exists = existsSync) {
  const r = root.replace(/[\\/]+$/, "");
  const legacy = !exists(join(r, "data")) && (exists(join(r, "veri")) || exists(join(r, "sistem")));
  return {
    legacy,
    system: join(r, legacy ? "sistem" : "system"),
    data: join(r, legacy ? "veri" : "data"),
    projects: join(r, legacy ? "projeler" : "projects"),
  };
}

/**
 * `.env.example` → kuruluma özel `.env`: örnek kök ve veri klasörü gerçek yollarla, port verilene.
 * @param {string} example
 * @param {{ root: string, data: string, port?: number }} o
 */
export function envFromExample(example, { root, data, port }) {
  const r = root.replace(/[\\/]+$/, "");
  // Tek geçiş: kök "C:\Workspace\…" altındaysa ikinci değiştirme yeni yolu yeniden büyütmesin.
  let text = example.replace(/C:\\Workspace(\\(?:data|veri)(?![\w-]))?/g, (_m, sub) =>
    sub ? data : r,
  );
  if (port) text = text.replace(/^WEB_PORT=.*$/m, `WEB_PORT=${port}`);
  return text;
}

/**
 * İlk `setup.json`: `durum: kurulmadi`, ilk açılışta karşılama ekranı açılır; ad verildiyse yazılır (karşılama adı yeniden sormaz, doğrulatır).
 * @param {{ root: string, name?: string, lang?: string }} o
 */
export function initialSetup({ root, name, lang }) {
  const setup = {
    surum: 1,
    durum: "kurulmadi",
    dil: lang === "en" ? "en" : "tr",
    yollar: { kok: root.replace(/[\\/]+$/, ""), profil: PROFILE_FILE },
    // Yeni kurulum kullanıcı modunda: çekirdek ana depodan gelir, ekip extensions\ katmanına yazar.
    mode: "user",
  };
  const n = String(name ?? "").trim();
  if (n) setup.kullanici = { ad: n };
  return setup;
}

/** Profil şablonu: `{{AD}}` yerine ad (yoksa boş bırakılacağı belli olur). */
export function profileFromTemplate(template, name) {
  return template.replaceAll("{{AD}}", String(name ?? "").trim() || "(henüz yazılmadı)");
}

/** UTF-8 (BOM'suz), atomik; dosya varsa dokunmaz. @returns {boolean} yazıldı mı */
function writeIfMissing(path, text) {
  if (existsSync(path)) return false;
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, text, "utf8");
  renameSync(temporary, path);
  return true;
}

/**
 * Kurulum dosyalarını yazar. Var olanlar korunur (`kept`), eksikler yazılır (`written`).
 * @param {{ root: string, system: string, templates: string, name?: string, port?: number,
 *   lang?: string, kind?: string }} o
 */
export function ensureFiles({
  root,
  system,
  templates,
  name,
  port,
  lang,
  kind = "tam",
  gitLayer = true,
}) {
  const r = resolve(root);
  const { data, projects } = layout(r);
  const written = [];
  const kept = [];
  const note = (path, ok) => (ok ? written : kept).push(path);

  // Önce veri klasörü: çözümleyici (yerlesim.mjs) düzeni buna bakarak seçer.
  for (const dir of [data, projects]) mkdirSync(dir, { recursive: true });
  for (const parts of [
    ["gecici"],
    ["referanslar"],
    ["ciktilar"],
    ["logs"],
    ["yedek"],
    ["worktrees"],
  ])
    mkdirSync(placeResolve(r, "veri", ...parts), { recursive: true });

  // Yeni yer <veri>\config\.env; eski kurulumda system\.env varsa o korunur (envFileFor).
  const envPath = envFileFor(resolve(system));
  mkdirSync(dirname(envPath), { recursive: true });
  const example = readFileSync(join(system, ".env.example"), "utf8");
  note(envPath, writeIfMissing(envPath, envFromExample(example, { root: r, data, port })));

  const setupPath = dataPlaceResolve(data, "kurulum.json");
  note(
    setupPath,
    writeIfMissing(
      setupPath,
      `${JSON.stringify(initialSetup({ root: r, name, lang }), null, 2)}\n`,
    ),
  );

  const profilePath = join(data, PROFILE_FILE);
  const profileTemplate = readFileSync(join(templates, "owner-profile.md"), "utf8");
  note(profilePath, writeIfMissing(profilePath, profileFromTemplate(profileTemplate, name)));

  const indexPath = join(placeResolve(r, "veri", "referanslar"), "INDEX.md");
  note(
    indexPath,
    writeIfMissing(indexPath, readFileSync(join(templates, "referanslar", "INDEX.md"), "utf8")),
  );

  // Kullanıcı katmanı: <kök>\extensions (ayrı git deposu; güncelleme dokunmaz).
  for (const p of ensureExtensions(r, { git: gitLayer }).yazilan) written.push(p);

  if (kind === "buro") {
    // Rapor şablonları dizini (boş başlar) ve son çıktıların klasörü.
    const reportTemplates = placeResolve(r, "veri", "referanslar", "sablonlar");
    mkdirSync(reportTemplates, { recursive: true });
    const source = join(templates, "referanslar", "sablonlar", "INDEX.md");
    if (existsSync(source))
      note(
        join(reportTemplates, "INDEX.md"),
        writeIfMissing(join(reportTemplates, "INDEX.md"), readFileSync(source, "utf8")),
      );
    mkdirSync(join(r, "Raporlar"), { recursive: true });
  }
  return { data, projects, written, kept };
}

/** 127.0.0.1'de port boş mu. */
export function portFree(port) {
  return new Promise((done) => {
    const srv = createServer();
    srv.once("error", () => done(false));
    srv.listen(port, "127.0.0.1", () => srv.close(() => done(true)));
  });
}

/**
 * Web portu: tercih edilen ve bir fazlası (terminal WS) boşsa o, değilse 10'ar artarak ilk boş çift.
 * @param {number} prefer @param {(p: number) => Promise<boolean>} [free]
 */
export async function pickPort(prefer = 4100, free = portFree) {
  for (let p = prefer; p < prefer + 200; p += 10)
    if ((await free(p)) && (await free(p + 1))) return p;
  throw new Error(`${prefer}–${prefer + 199} arasında boş port yok.`);
}

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")
    ? argv[i + 1]
    : undefined;
}

async function main(argv) {
  const [command] = argv;
  if (command === "port") {
    console.log(await pickPort(Number(arg(argv, "prefer") ?? 4100)));
    return;
  }
  if (command === "files") {
    const root = arg(argv, "root");
    const system = arg(argv, "system");
    const templates = arg(argv, "templates");
    if (!root || !system || !templates) throw new Error("--root, --system ve --templates gerekli.");
    const port = arg(argv, "port");
    const result = ensureFiles({
      root,
      system,
      templates,
      name: arg(argv, "name"),
      port: port ? Number(port) : undefined,
      lang: arg(argv, "lang"),
      kind: arg(argv, "kind"),
    });
    for (const p of result.written) console.log(`yazildi: ${p}`);
    for (const p of result.kept) console.log(`korundu: ${p}`);
    return;
  }
  throw new Error("Kullanım: setup-files.mjs files … | port [--prefer N]");
}

if (isMainModule(import.meta.url))
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
