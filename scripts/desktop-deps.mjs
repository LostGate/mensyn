// deps-install.ps1 yardımcıları (PowerShell 5.1'den `node -e` ile tırnaklı kod geçirmek güvenilmez).
//   node desktop-deps.mjs versions <kök>          → "<kurulu>|<kilit dosyasının istediği>" (bilinmeyen boş)
//   node desktop-deps.mjs fetch <kök> <sürüm>     → electron ikilisini önbelleğe indirir (kuruluma dokunmaz)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const [command, root, version] = process.argv.slice(2);

function readJson(path) {
  try {
    return JSON.parse(readFileSync(join(root, path), "utf8"));
  } catch {
    return null;
  }
}

if (command === "versions") {
  const wanted = readJson("package-lock.json")?.packages?.["node_modules/electron"]?.version ?? "";
  const installed = readJson("node_modules/electron/package.json")?.version ?? "";
  process.stdout.write(`${installed}|${wanted}`);
} else if (command === "fetch") {
  // install.js ile aynı çağrı: indirilen dosya electron önbelleğine düşer, install.js oradan açar.
  const { downloadArtifact } = createRequire(join(root, "package.json"))("@electron/get");
  await downloadArtifact({
    version,
    artifactName: "electron",
    platform: process.platform,
    arch: process.arch,
  });
} else {
  console.error("kullanım: desktop-deps.mjs versions <kök> | fetch <kök> <sürüm>");
  process.exit(2);
}
