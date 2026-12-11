import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cb = (err: Error | null, stdout: string) => void;
const exec = vi.hoisted(() => vi.fn());
const execSync = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFile: exec, execFileSync: execSync }));

import { remoteAccess } from "@workspace/shared";
import { permittedAccounts, resetTailnetCache, tailnetInfo, tailnetInfoSettled } from "./tailnet";

const status = JSON.stringify({
  Self: { DNSName: "pc.tail1.ts.net.", UserID: 1 },
  User: { "1": { LoginName: "sahip@ornek.com" } },
});
const bilgi = { host: "pc.tail1.ts.net", sahip: "sahip@ornek.com" };

/** execFile çağrısını yanıtla (son çağrının callback'i). */
const yanitla = (err: Error | null, out = "") => {
  const cb = exec.mock.calls.at(-1)?.at(-1) as Cb;
  cb(err, out);
};
const basarili = () => exec.mockImplementation((...a: unknown[]) => (a.at(-1) as Cb)(null, status));
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  resetTailnetCache();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  delete process.env.WORKSPACE_REMOTE_ACCESS;
  delete process.env.TAILSCALE_ALLOWED;
  exec.mockReset();
  execSync.mockReset();
  vi.useRealTimers();
});

describe("web: uzak erişim anahtarı", () => {
  it("kapalıyken (yeni kurulum) tailnet yok sayılır, tailscale çağrılmaz", async () => {
    expect(tailnetInfo(1)).toBeNull();
    process.env.WORKSPACE_REMOTE_ACCESS = "off";
    expect(tailnetInfo(2)).toBeNull();
    expect(await tailnetInfoSettled(3)).toBeNull();
    expect(exec).not.toHaveBeenCalled();
  });

  it("açıkça açılınca bu bilgisayarın tailnet bilgisi okunur", async () => {
    process.env.WORKSPACE_REMOTE_ACCESS = "on";
    basarili();
    expect(await tailnetInfoSettled()).toEqual(bilgi);
    expect(tailnetInfo()).toEqual(bilgi);
  });

  it("kapalıyken TAILSCALE_ALLOWED'daki hesap da kabul edilmez (proxy kararı red)", () => {
    process.env.TAILSCALE_ALLOWED = "izinli@ornek.com";
    const istek = () =>
      remoteAccess({
        host: "pc.tail1.ts.net",
        origin: "https://pc.tail1.ts.net",
        login: "izinli@ornek.com",
        tailnet: tailnetInfo(),
        izinli: permittedAccounts(),
      });
    process.env.WORKSPACE_REMOTE_ACCESS = "off";
    expect(permittedAccounts()).toEqual([]);
    expect(istek()).toBe("red");
    process.env.WORKSPACE_REMOTE_ACCESS = "on";
    basarili();
    expect(permittedAccounts()).toEqual(["izinli@ornek.com"]);
    expect(istek()).toBe("izinli");
  });
});

describe("web: tailnet önbelleği (geçici tailscale hatası)", () => {
  beforeEach(() => {
    process.env.WORKSPACE_REMOTE_ACCESS = "on";
  });

  it("istek yolu senkron tailscale çağrısı yapmaz; yavaş tailscale çağrıyı bloklamaz", () => {
    exec.mockImplementation(() => undefined); // hiç yanıt vermeyen tailscale
    const t0 = performance.now();
    expect(tailnetInfo()).toBeNull();
    expect(tailnetInfo()).toBeNull();
    expect(performance.now() - t0).toBeLessThan(50);
    expect(execSync).not.toHaveBeenCalled();
    // süren okuma varken yenisi açılmaz
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("tazeleme başarısız olursa son başarılı sonuç korunur", async () => {
    basarili();
    await tailnetInfoSettled();
    expect(tailnetInfo()).toEqual(bilgi);

    // 5 dk sonra tazeleme: tailscale hata verir / zaman aşımı
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000, toFake: ["Date"] });
    exec.mockImplementation((...a: unknown[]) => (a.at(-1) as Cb)(new Error("timeout"), ""));
    expect(tailnetInfo()).toEqual(bilgi); // eski bilgi hemen döner
    await flush();
    expect(exec).toHaveBeenCalledTimes(2);
    expect(tailnetInfo()).toEqual(bilgi); // hata sonrası da korunur
    expect(await tailnetInfoSettled()).toEqual(bilgi);

    // bozuk çıktı da son başarılıyı silmez
    vi.setSystemTime(Date.now() + 20_000);
    exec.mockImplementation((...a: unknown[]) => (a.at(-1) as Cb)(null, "{}"));
    tailnetInfo();
    await flush();
    expect(exec).toHaveBeenCalledTimes(3);
    expect(tailnetInfo()).toEqual(bilgi);
  });

  it("hiç başarılı sonuç yokken null; başarısızlıktan sonra 15 sn içinde yeniden denenmez", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    exec.mockImplementation((...a: unknown[]) => (a.at(-1) as Cb)(new Error("yok"), ""));
    expect(await tailnetInfoSettled()).toBeNull();
    expect(await tailnetInfoSettled()).toBeNull();
    expect(exec).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_000_000 + 16_000);
    basarili();
    expect(await tailnetInfoSettled()).toEqual(bilgi);
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it("ilk okuma sürerken bekleyen çağrı onun sonucunu alır (tek tailscale çağrısı)", async () => {
    exec.mockImplementation(() => undefined);
    const a = tailnetInfoSettled();
    const b = tailnetInfoSettled();
    yanitla(null, status);
    expect(await a).toEqual(bilgi);
    expect(await b).toEqual(bilgi);
    expect(exec).toHaveBeenCalledTimes(1);
  });
});
