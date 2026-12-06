"use strict";
// Uzak istemci kipi (2026-12-02): `.env`'de (ya da ortamda) WORKSPACE_SERVER=<adres> varsa pencere o
// sunucuyu açar (ör. tailnet'teki laptop), bu bilgisayarda hiçbir servis başlatılmaz ve durdurulmaz.
// Değişken yoksa yerel kip: http://127.0.0.1:<WEB_PORT> ve servis gerekirse start.ps1 ile başlar.

const { m } = require("./texts.cjs");

/**
 * Kip ve sunucu adresi (saf). `deger` WORKSPACE_SERVER'nun ham hâli; boşsa yerel kip.
 * Geçersiz adres yerel kipe düşmez: masaüstünde servis başlamasın diye uzak kipte hata gösterilir.
 * @returns {{ remote: boolean, base: string, error: string | null }}
 */
function detectMode({ value, port }) {
  const raw = String(value ?? "").trim();
  if (!raw) return { remote: false, base: `http://127.0.0.1:${port}`, error: null };
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protokol");
    // Arayüz kökte yayınlanır (tailscale serve: / → web); yol ve sorgu atılır.
    return { remote: true, base: url.origin, error: null };
  } catch {
    return { remote: true, base: "", error: m().serverInvalid(raw) };
  }
}

/** Adres bu Workspace sunucusunun sayfası mı (aynı köken; başka siteler dış tarayıcıda açılır). */
function isPage(base) {
  return (url) => !!base && (url === base || String(url).startsWith(`${base}/`));
}

/** http üzerinden uzak adres: mikrofon ve bildirim güvenli köken ister (yerel 127.0.0.1 zaten güvenli). */
function insecureRemote({ remote, base }) {
  if (!remote || !base.startsWith("http:")) return false;
  const host = new URL(base).hostname;
  return host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]";
}

/**
 * /api/saglik yanıtını yorumlar (saf): "hazir" | "baslamadi" (sunucu yanıt veriyor ama Workspace ya da
 * koordinatör ayakta değil) | "ulasilamiyor" (ağ hatası, zaman aşımı).
 */
function healthStatus(res, body) {
  if (!res) return "ulasilamiyor";
  // Yanıt geldiyse laptop ağda: 502/503 = tailscale serve açık ama Workspace servisi kapalı.
  if (!res.ok) return "baslamadi";
  return body?.ok === true && body.coordinator?.alive === true ? "hazir" : "baslamadi";
}

/** Sağlık denetimi; ağ hatası yutulur. */
async function checkHealth(base, { fetchFn = fetch, timeoutMs = 4000 } = {}) {
  if (!base) return "ulasilamiyor";
  let res = null;
  let body = null;
  try {
    res = await fetchFn(`${base}/api/saglik`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) body = await res.json();
  } catch {
    if (!res) return "ulasilamiyor";
  }
  return healthStatus(res, body);
}

/** Uzak kipte bağlanamayınca gösterilecek metin (saf). */
function remoteErrorText({ base, error, status }) {
  if (error)
    return {
      title: m().invalidAddress,
      detail: m().invalidAddressDetail(error),
    };
  const host = base.replace(/^https?:\/\//, "");
  if (status === "baslamadi")
    return {
      title: m().laptopNotReady,
      detail: m().laptopNotReadyDetail(host),
    };
  return {
    title: m().laptopUnreachable,
    detail: m().laptopUnreachableDetail(host),
  };
}

module.exports = { detectMode, isPage, insecureRemote, healthStatus, checkHealth, remoteErrorText };
