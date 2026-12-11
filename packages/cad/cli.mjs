#!/usr/bin/env node
// cad: Mekanik Tasarım rolünün Blender araçları (arka planda, pencere açmadan).
// Kullanım:
//   cad calistir <betik.py> [-- argümanlar]    Blender Python betiği; içinde `import cad_yardimci as cy`
//   cad onizleme <model.(blend|stl|obj|glb)> <klasor>   Ölçü raporu + 4 açıdan PNG (Read ile bakılır)
//   cad bilgi <model>                         Yalnızca ölçü raporu (JSON)
//   cad sw <bilgi|disa|gorunum|degistir|girisim> ...   SolidWorks (COM); ayrıntı sw.py
// Blender yolu: BLENDER_PATH ya da en yeni kurulu sürüm.
// Blender düşük öncelikte ve makinenin iş parçacığı sınırıyla (shared/src/makine.mjs, en çok 6)
// çalışır (CAD_THREADS ile değişir);
// `cad calistir` render sırasına kendisi girer (nazik calistir ile sarılır: makine genelinde tek render,
// oyun açıkken %50 kapasite). Zaten bir nazik slotunun altındaysa (THROTTLE_SLOT) ya da THROTTLE_DISABLED=1 ise
// doğrudan çalışır. onizleme/bilgi kısa sürdüğü için sıraya girmez.
import { commandArgv } from "../shared/src/komut-adlari.mjs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerOwnPriority, olcekle, isUnderSlotOwner } from "../nazik/throttle.mjs";
import { blenderPath as sharedBlenderPath, workerThreadLimit } from "../shared/src/makine.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [command, ...rest] = commandArgv("cad", process.argv.slice(2));

function fail(message) {
  console.error(`cad: ${message}`);
  process.exit(1);
}

function blenderPath() {
  // BLENDER_PATH ya da en yeni kurulu sürüm (masaüstünde 5.1, dizüstünde 5.3: sabit sürüm yolu tutmaz).
  const found = sharedBlenderPath();
  if (!found) fail("Blender bulunamadı (BLENDER_PATH ayarlayın).");
  return found;
}

function blenderThreads(env = process.env) {
  const n = Number(env.CAD_THREADS);
  // nazik meşgulken başlattıysa (THROTTLE_CAPACITY) thread sayısı da o oranda düşer
  return olcekle(Number.isInteger(n) && n > 0 ? n : workerThreadLimit(env), env);
}

function runBlender(script, scriptArgs) {
  const setup = `import sys; sys.path.insert(0, r"${here}")`;
  lowerOwnPriority(); // Blender BelowNormal önceliği devralır
  const result = spawnSync(
    blenderPath(),
    [
      "-b",
      "--factory-startup",
      "--threads",
      String(blenderThreads()),
      "--python-exit-code",
      "1",
      "--python-expr",
      setup,
      "-P",
      script,
      "--",
      ...scriptArgs,
    ],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  // Blender'ın açılış gürültüsünü ayıkla: betiğin çıktısı ve hatalar kalsın.
  const noise =
    /^(Blender \d|Read prefs|Read blend|Fra:|Saved: |Time: |Blender quit|found bundled python|\s*$)/;
  const out = (result.stdout ?? "").split(/\r?\n/).filter((l) => !noise.test(l));
  if (out.length) console.log(out.join("\n"));
  if (result.stderr?.trim()) console.error(result.stderr.trim());
  process.exit(result.status ?? 1);
}

/** Render sırasına girmeli mi: nazik slotunun altında değil ve nazik kapalı değil. */
function shouldQueue(env = process.env) {
  return (env.THROTTLE_DISABLED ?? env.NAZIK_KAPALI) !== "1" && !isUnderSlotOwner(env);
}

/** Aynı `cad calistir` komutunu nazik calistir içinden yeniden başlatır; nazik'in çıkış koduyla çıkar. */
function runWithThrottle(args) {
  const throttleCli = join(here, "..", "nazik", "cli.mjs");
  const child = spawn(
    process.execPath,
    [throttleCli, "calistir", "--", process.execPath, fileURLToPath(import.meta.url), ...args],
    {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        THROTTLE_LABEL: `cad ${args.join(" ")}`,
        NAZIK_ETIKET: `cad ${args.join(" ")}`,
      },
    },
  );
  child.on("error", (e) => fail(`nazik başlatılamadı: ${e.message}`));
  child.on("exit", (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
}

switch (command) {
  case "calistir": {
    const [script, ...others] = rest;
    if (!script) fail("Kullanım: cad calistir <betik.py> [-- argümanlar]");
    if (shouldQueue()) {
      runWithThrottle([command, resolve(script), ...others]);
      break;
    }
    const i = others.indexOf("--");
    runBlender(resolve(script), i >= 0 ? others.slice(i + 1) : others);
    break;
  }
  case "onizleme": {
    if (rest.length < 2) fail("Kullanım: cad onizleme <model> <klasor>");
    runBlender(join(here, "onizleme.py"), [resolve(rest[0]), resolve(rest[1])]);
    break;
  }
  case "bilgi": {
    if (rest.length < 1) fail("Kullanım: cad bilgi <model>");
    runBlender(join(here, "onizleme.py"), [resolve(rest[0])]);
    break;
  }
  case "sw": {
    // SolidWorks köprüsü (Python + pywin32). Ayrıntı: sw.py başı.
    const result = spawnSync("python", [join(here, "sw.py"), ...rest], {
      windowsHide: true,
      stdio: "inherit",
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      timeout: 10 * 60_000,
    });
    process.exit(result.status ?? 1);
    break;
  }
  default:
    fail("Komutlar: calistir, onizleme, bilgi, sw");
}
