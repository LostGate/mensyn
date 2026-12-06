import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  PROGRESS_STALE_MS,
  SHUTDOWN_PROGRESS_FILE,
  SHUTDOWN_CANCEL_FILE,
  type ShutdownProgress,
  startShutdown,
  shutdownProgress,
  cancelShutdown,
} from "./team-shutdown";

const root = mkdtempSync(join(tmpdir(), "ws-kapanis-web-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function environment() {
  const data = mkdtempSync(join(root, "veri-"));
  const folder = join(data, "ekip");
  mkdirSync(folder);
  const write = (k: Partial<ShutdownProgress>) =>
    writeFileSync(
      join(folder, SHUTDOWN_PROGRESS_FILE),
      JSON.stringify({
        surum: 1,
        pid: 1,
        basladi: Date.now(),
        guncellendi: Date.now(),
        asama: "suruyor",
        bekleMs: 600_000,
        uyeler: [],
        ...k,
      }),
    );
  return {
    klasor: folder,
    yaz: write,
    env: { DB_PATH: join(data, "workspace.db") } as unknown as NodeJS.ProcessEnv,
  };
}

describe("kapanış hazırlığı (web)", () => {
  it("ilerleme yoksa null; yazmayı bırakmış 'sürüyor' kaydı hata sayılır", () => {
    const o = environment();
    expect(shutdownProgress(o.klasor)).toBeNull();
    o.yaz({ guncellendi: Date.now() - PROGRESS_STALE_MS - 1 });
    expect(shutdownProgress(o.klasor)).toMatchObject({ asama: "hata" });
    o.yaz({});
    expect(shutdownProgress(o.klasor)?.asama).toBe("suruyor");
  });

  it("başlat: ayrık süreçle ekip kapanis --json; sürüyorsa ikinci süreç açılmaz", () => {
    const o = environment();
    const unref = vi.fn();
    const start = vi.fn(() => ({ unref })) as unknown as typeof import("node:child_process").spawn;
    expect(startShutdown("K", o.env, start)).toEqual({ ok: true });
    const [, args, option] = (start as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(args.slice(-2)).toEqual(["kapanis", "--json"]);
    expect(option).toMatchObject({ detached: true, stdio: "ignore", windowsHide: true });
    expect(unref).toHaveBeenCalled();
    // arayüz komut ayağa kalkmadan "sürüyor" görür
    expect(shutdownProgress(o.klasor)).toMatchObject({ asama: "suruyor", pid: 0 });
    o.yaz({});
    expect(startShutdown("K", o.env, start)).toEqual({ ok: true });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("vazgeç yalnız süren hazırlıkta iptal dosyasını yazar", () => {
    const o = environment();
    expect(cancelShutdown(o.klasor).ok).toBe(false);
    o.yaz({});
    expect(cancelShutdown(o.klasor)).toEqual({ ok: true });
    expect(existsSync(join(o.klasor, SHUTDOWN_CANCEL_FILE))).toBe(true);
  });
});
