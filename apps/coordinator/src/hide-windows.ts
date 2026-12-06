// Bu süreçteki tüm child_process çağrılarına varsayılan windowsHide: true verir (açıkça false
// yazılan hariç). Kendi kodumuz zaten windowsHide yazar (windows-hide.test.ts); bu yama bizim
// kontrolümüzde olmayan üçüncü parti kod içindir.
// 2026-10-19: node-pty terminal kapatırken `conpty_console_list_agent`ı windowsHide'sız fork ediyor;
// konsolsuz süreçten (koordinatör, terminal sunucusu) çağrılınca kullanıcının ekranında node.exe
// başlıklı Windows Terminal penceresi açıldı (terminal yenileme/açma anında).
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { fixPtyClosing } from "./pty-close";

type Fn = (...args: unknown[]) => unknown;
const PATCHED = Symbol.for("workspace.pencereGizle");

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Seçenek nesnesine windowsHide: true ekler; `argsVar`: ikinci parametre dizi olabilir mi. */
export function hiddenArguments(args: unknown[], argsVar: boolean): unknown[] {
  const out = [...args];
  // Seçenek konumu: (komut, [dizi], seçenek, geri çağrı) ya da (komut, seçenek, geri çağrı).
  const i = argsVar && (Array.isArray(out[1]) || (out[1] == null && out.length > 2)) ? 2 : 1;
  const current = out[i];
  if (object(current)) {
    if (current.windowsHide === undefined) out[i] = { ...current, windowsHide: true };
  } else if (current == null && i < out.length) {
    out[i] = { windowsHide: true };
  } else {
    // Seçenek yok: geri çağrıdan (ya da sondan) önce eklenir.
    out.splice(i, 0, { windowsHide: true });
  }
  return out;
}

export function hideWindows(): void {
  if (process.platform !== "win32") return;
  // Aynı ajanın çökmesinde node-pty eski (yeniden kullanılmış olabilecek) PID'i öldürüyor.
  fixPtyClosing();
  const mod = cp as unknown as Record<string | symbol, unknown>;
  if (mod[PATCHED]) return;
  mod[PATCHED] = true;
  const argsVar = ["spawn", "spawnSync", "execFile", "execFileSync", "fork"];
  for (const name of [...argsVar, "exec", "execSync"]) {
    const actual = mod[name] as Fn;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      return actual.apply(this, hiddenArguments(args, argsVar.includes(name)));
    };
    // promisify(exec/execFile) { stdout, stderr } döndürebilsin.
    for (const s of Object.getOwnPropertySymbols(actual))
      (wrapped as unknown as Record<symbol, unknown>)[s] = (
        actual as unknown as Record<symbol, unknown>
      )[s];
    mod[name] = wrapped;
  }
  // ESM adlı içe aktarmalar (import { spawn } from "node:child_process") da yeni işlevi görsün.
  syncBuiltinESMExports();
}
