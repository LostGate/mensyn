// Süreci koordinatörün süreç ağacı DIŞINDA ve hiçbir pencere açmadan başlatır.
//
// Windows'ta `cmd /c start` ara süreci konsolsuz (detached) açıldığında, `start` ile başlayan konsol
// uygulamasına Windows yeni bir konsol verir; varsayılan terminal Windows Terminal ise bu görünür bir
// pencere olur (2026-10-08: terminal sunucusu masaüstünde "\\" başlıklı pencere bıraktı). Bunun yerine
// kısa ömürlü bir node ara süreci hedefi doğrudan başlatıp çıkar:
//   - konsolsuz: DETACHED_PROCESS (hiç konsol yok; node süreçleri için) — çıktı dosyaya,
//   - aksi hâlde: CREATE_NO_WINDOW (gizli konsol; [Console] kullanan powershell betikleri için).
// Ara süreç çıktığında hedefin üst süreci kalmaz; koordinatörü ağacıyla kapatan durdurma ona dokunmaz.
//
// Gizli konsolda dikkat: libuv detached olmayan her çocuğu, sahibi çıkınca çocuğu öldüren bir job
// nesnesine koyar. Hedef ara sürecin çocuğu olursa ara süreç çıkar çıkmaz ölür (2026-10-08: canlı
// güncelleme betiği hiç başlamadı). Bu yüzden ara süreç, detached bir "bekçi" node süreci açıp çıkar;
// bekçi hedefi gizli konsolla başlatır ve hedef bitene kadar yaşar. Bekçi de konsolsuz ve üstsüzdür.
import { spawn, type StdioOptions } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";

export interface SeparateProcessOption {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** stdout + stderr bu dosyaya eklenir (yoksa atılır). */
  cikti?: string;
  /** Hiç konsol verme (yalnız konsol API'si kullanmayan süreçler; node). */
  konsolsuz?: boolean;
}

// Ara sürecin kodu: konsolsuz hedefi doğrudan başlatıp çıkar; gizli konsollu hedef için kendini
// detached "bekçi" olarak yeniden açıp çıkar (bkz. üstteki not). Ortam ara sürecin kendisinden gelir.
const INTERMEDIATE_PROCESS = `
const { spawn } = require("node:child_process");
const { openSync } = require("node:fs");
const s = JSON.parse(process.argv[1]);
// argv: [node, spec, ara-kod] (ara süreç) ya da [node, spec, "bekci"] (bekçi)
const bekci = process.argv[2] === "bekci";
let stdio = "ignore";
if (s.cikti) { const fd = openSync(s.cikti, "a"); stdio = ["ignore", fd, fd]; }
if (s.konsolsuz) {
  spawn(s.komut, s.args, { cwd: s.cwd, env: process.env, detached: true, windowsHide: true, stdio }).unref();
} else if (!bekci) {
  spawn(process.execPath, ["-e", process.argv[2], process.argv[1], "bekci"],
    { cwd: s.cwd, env: process.env, detached: true, windowsHide: true, stdio: "ignore" }).unref();
} else {
  const c = spawn(s.komut, s.args, { cwd: s.cwd, env: process.env, windowsHide: true, stdio });
  c.on("exit", (code) => process.exit(code ?? 0));
  c.on("error", () => process.exit(1));
}
`;

export function startSeparate(command: string, args: string[], s: SeparateProcessOption): void {
  if (s.cikti) mkdirSync(dirname(s.cikti), { recursive: true });
  if (process.platform !== "win32") {
    const fd = s.cikti ? openSync(s.cikti, "a") : null;
    const stdio: StdioOptions = fd === null ? "ignore" : ["ignore", fd, fd];
    spawn(command, args, {
      windowsHide: true,
      cwd: s.cwd,
      env: s.env,
      detached: true,
      stdio,
    }).unref();
    return;
  }
  const spec = JSON.stringify({
    komut: command,
    args,
    cwd: s.cwd,
    cikti: s.cikti,
    konsolsuz: s.konsolsuz,
  });
  // Ara süreç detached (DETACHED_PROCESS, konsolsuz node): başlatan hemen çıksa da libuv job'u
  // onu öldürmez; hedefi ya da bekçiyi açmadan ölme yarışı olmaz.
  spawn(process.execPath, ["-e", INTERMEDIATE_PROCESS, spec, INTERMEDIATE_PROCESS], {
    cwd: s.cwd,
    env: s.env,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();
}
