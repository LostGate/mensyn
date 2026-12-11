import { describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import * as remote from "./remote.cjs";

const { detectMode, isPage, insecureRemote, healthStatus, checkHealth, remoteErrorText } = remote;
const LAPTOP = "https://laptop-1.tail0000.ts.net";

describe("detectMode", () => {
  it("değişken yoksa ya da boşsa bugünkü yerel kip", () => {
    for (const value of [undefined, "", "   "])
      expect(detectMode({ value, port: 4100 })).toEqual({
        remote: false,
        base: "http://127.0.0.1:4100",
        error: null,
      });
  });

  it("adres varsa remote kip; sondaki eğik çizgi, yol ve sorgu atılır", () => {
    for (const value of [LAPTOP, `${LAPTOP}/`, ` ${LAPTOP}/sohbet?x=1 `])
      expect(detectMode({ value, port: 4100 })).toEqual({
        remote: true,
        base: LAPTOP,
        error: null,
      });
  });

  it("protokolsüz adres https sayılır, http ve port korunur", () => {
    expect(detectMode({ value: "laptop-1.tail0000.ts.net", port: 4100 }).base).toBe(LAPTOP);
    expect(detectMode({ value: "http://100.64.0.5:4100", port: 1 }).base).toBe(
      "http://100.64.0.5:4100",
    );
  });

  it("geçersiz adres yerel kipe düşmez: remote kipte hata (masaüstünde servis başlamasın)", () => {
    for (const value of ["ftp://laptop", "http://", "https://a b"]) {
      const k = detectMode({ value, port: 4100 });
      expect(k.remote).toBe(true);
      expect(k.base).toBe("");
      expect(k.error).toContain("WORKSPACE_SERVER geçersiz");
    }
  });
});

describe("isPage", () => {
  const isMine = isPage(LAPTOP);
  it("remote sunucunun kökü ve alt sayfaları kendi sayfası", () => {
    expect(isMine(LAPTOP)).toBe(true);
    expect(isMine(`${LAPTOP}/`)).toBe(true);
    expect(isMine(`${LAPTOP}/sohbet/robot-projesi`)).toBe(true);
  });
  it("benzer adlı başka alan adı, yerel adres ve data: sayfası değil", () => {
    expect(isMine(`${LAPTOP}.kotu.com/`)).toBe(false);
    expect(isMine("https://laptop-1.tail0000.ts.net:8443/")).toBe(false);
    expect(isMine("http://127.0.0.1:4100/")).toBe(false);
    expect(isMine("data:text/html,x")).toBe(false);
  });
  it("izin denetimindeki köken + '/' biçimi eşleşir (mikrofon, bildirim)", () => {
    expect(isMine(`${new URL(LAPTOP).origin}/`)).toBe(true);
  });
  it("adres yoksa (geçersiz ayar) hiçbir sayfa kendi sayfası değil", () => {
    expect(isPage("")(LAPTOP)).toBe(false);
  });
  it("yerel kipte bugünkü davranış", () => {
    const local = isPage("http://127.0.0.1:4100");
    expect(local("http://127.0.0.1:4100/ses")).toBe(true);
    expect(local("http://127.0.0.1:41000/")).toBe(false);
  });
});

describe("insecureRemote", () => {
  it("yalnız http üzerinden remote adres güvenli köken ister", () => {
    expect(insecureRemote({ remote: true, base: "http://100.64.0.5:4100" })).toBe(true);
    expect(insecureRemote({ remote: true, base: LAPTOP })).toBe(false);
    expect(insecureRemote({ remote: true, base: "http://127.0.0.1:4100" })).toBe(false);
    expect(insecureRemote({ remote: false, base: "http://127.0.0.1:4100" })).toBe(false);
    expect(insecureRemote({ remote: true, base: "" })).toBe(false);
  });
});

describe("saglik", () => {
  const reply = (status: number, body?: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  const ready = { ok: true, coordinator: { alive: true } };

  it("yanıt yorumu", () => {
    expect(healthStatus(null, null)).toBe("ulasilamiyor");
    expect(healthStatus(reply(502), null)).toBe("baslamadi");
    expect(healthStatus(reply(200), { ok: true, coordinator: { alive: false } })).toBe("baslamadi");
    expect(healthStatus(reply(200), ready)).toBe("hazir");
  });

  it("denetim remote adresin /api/saglik ucuna gider", async () => {
    const requested: string[] = [];
    const fetchFn = async (url: string) => {
      requested.push(url);
      return reply(200, ready);
    };
    expect(await checkHealth(LAPTOP, { fetchFn })).toBe("hazir");
    expect(requested).toEqual([`${LAPTOP}/api/saglik`]);
  });

  it("ağ hatası ulaşılamıyor, bozuk JSON başlamadı, adres yoksa istek atılmaz", async () => {
    expect(
      await checkHealth(LAPTOP, { fetchFn: async () => Promise.reject(new Error("ENOTFOUND")) }),
    ).toBe("ulasilamiyor");
    const broken = async () => ({ ok: true, status: 200, json: async () => JSON.parse("<html>") });
    expect(await checkHealth(LAPTOP, { fetchFn: broken })).toBe("baslamadi");
    let called = false;
    expect(
      await checkHealth("", {
        fetchFn: async () => {
          called = true;
          return reply(200, ready);
        },
      }),
    ).toBe("ulasilamiyor");
    expect(called).toBe(false);
  });
});

describe("remoteErrorText", () => {
  it("ulaşılamıyor: laptop adı ve yeniden deneme bilgisi", () => {
    const m = remoteErrorText({ base: LAPTOP, error: null, status: "ulasilamiyor" });
    expect(m.title).toBe("Laptopa ulaşılamıyor.");
    expect(m.detail).toContain("laptop-1.tail0000.ts.net");
    expect(m.detail).toContain("Tailscale");
  });
  it("sunucu açık ama Workspace hazır değil", () => {
    expect(remoteErrorText({ base: LAPTOP, error: null, status: "baslamadi" }).title).toContain(
      "hazır değil",
    );
  });
  it("geçersiz adres", () => {
    expect(
      remoteErrorText({ base: "", error: "WORKSPACE_SERVER geçersiz: x", status: "gecersiz" })
        .title,
    ).toBe("Sunucu adresi geçersiz.");
  });
});
