// node-pty (conpty) terminal kapatırken `conpty_console_list_agent`ı fork edip kabuğun konsolundaki
// süreçleri öğrenir ve öldürür. Ajan çökerse (kabuk zaten kapanmış ya da konsolu ölmüş:
// "AttachConsole failed") node-pty 5 sn bekleyip kabuğun ESKİ PID'ini öldürür; o PID bu arada başka
// bir sürece verilmiş olabilir. 2026-10-20: teslim testinde bu yüzden ilgisiz bir vitest işçisi
// öldü ("Worker exited unexpectedly"); canlıda terminal sunucusu rastgele bir süreci öldürebilirdi.
// Burada ajan mesajsız çıkınca beklemeden boş liste döner (öldürülecek bilinen süreç yok).
import cp from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";

const PATCHED = Symbol.for("workspace.ptyKapatma");

type Fork = (module: string, args: string[], option: cp.ForkOptions) => cp.ChildProcess;

/** Kabuğun konsolundaki süreç listesi; ajan çökerse ya da susarsa boş liste. */
export function consoleProcessList(
  agent: string,
  shellPid: number,
  fork: Fork = cp.fork,
  timeoutMs = 5_000,
): Promise<number[]> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (list: number[]) => {
      if (done) return;
      done = true;
      clearTimeout(time);
      resolve(list);
    };
    // silent: ajanın çökme yığını teslim/test günlüğüne dökülmesin.
    const c = fork(agent, [String(shellPid)], { silent: true, windowsHide: true });
    c.on("message", (m: { consoleProcessList?: number[] }) => finish(m.consoleProcessList ?? []));
    c.on("exit", () => finish([]));
    c.on("error", () => finish([]));
    const time = setTimeout(() => {
      c.kill();
      finish([]);
    }, timeoutMs);
    time.unref();
  });
}

export function fixPtyClosing(): void {
  if (process.platform !== "win32") return;
  const require = createRequire(import.meta.url);
  let mod: { WindowsPtyAgent?: { prototype: Record<string | symbol, unknown> } };
  try {
    mod = require("node-pty/lib/windowsPtyAgent");
  } catch {
    return;
  }
  const proto = mod.WindowsPtyAgent?.prototype;
  if (!proto || proto[PATCHED] || typeof proto._getConsoleProcessList !== "function") return;
  proto[PATCHED] = true;
  const agent = join(
    require.resolve("node-pty/lib/windowsPtyAgent"),
    "..",
    "conpty_console_list_agent",
  );
  proto._getConsoleProcessList = function (this: { _innerPid: number }) {
    return consoleProcessList(agent, this._innerPid);
  };
}
