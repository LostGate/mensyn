// Tailscale ile uzaktan erişim (telefon, dizüstü): tailnet adı, erişim kararı ve ws adresi. Saf; hem
// sunucu hem istemci kullanır. `tailscale serve` HTTPS ile gelen isteğe Tailscale-User-Login ekler.

export interface TailnetInfo {
  /** Bu bilgisayarın tailnet adı, ör. "ev-pc.tail1234.ts.net". */
  host: string;
  /** Bu bilgisayarda oturum açmış hesabın girişi (varsayılan izinli kullanıcı). */
  sahip: string | null;
}

/** `tailscale status --json` çıktısından. Tailscale yoksa ya da çıktı bozuksa null. */
export function tailnetResolve(json: string): TailnetInfo | null {
  try {
    const d = JSON.parse(json) as {
      Self?: { DNSName?: string; UserID?: number };
      User?: Record<string, { LoginName?: string }>;
    };
    const host = d.Self?.DNSName?.replace(/\.$/, "").toLowerCase();
    if (!host) return null;
    const uid = d.Self?.UserID;
    const owner = uid !== undefined ? (d.User?.[String(uid)]?.LoginName ?? null) : null;
    return { host, sahip: owner?.toLowerCase() ?? null };
  } catch {
    return null;
  }
}

const tailnetName = (h: string | null | undefined) =>
  !!h && /\.ts\.net$/i.test(h.replace(/:\d+$/, ""));

/**
 * İsteğin kabulü. Tailnet'ten gelen (Tailscale kimlik başlığı ya da *.ts.net adı/kökeni) istek yalnızca
 * izinli hesaptan kabul edilir; izinli liste verilmemişse bu bilgisayarın sahibi. Diğerleri yereldir.
 */
export function remoteAccess(g: {
  host?: string | null | undefined;
  origin?: string | null | undefined;
  login?: string | null | undefined;
  tailnet: TailnetInfo | null;
  izinli?: readonly string[] | undefined;
}): "yerel" | "izinli" | "red" {
  let originHost: string | null = null;
  try {
    originHost = g.origin ? new URL(g.origin).host : null;
  } catch {
    originHost = null;
  }
  const fromTailnet = !!g.login || tailnetName(g.host) || tailnetName(originHost);
  if (!fromTailnet) return "yerel";
  const permitted = (g.izinli?.length ? g.izinli : [g.tailnet?.sahip ?? ""])
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const login = g.login?.trim().toLowerCase();
  return login && permitted.includes(login) ? "izinli" : "red";
}

/** Yerel web isteği denetiminin sonucu: geçer ya da hangi kural yüzünden reddedildiği. */
export type LocalRequestDecision = "gec" | "host" | "koken" | "icerik";

const UNCHANGING = new Set(["GET", "HEAD", "OPTIONS"]);
const LOCAL_NAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** "127.0.0.1:4100" gibi Host değerinden ad ve port; çözülemezse null. */
function hostResolve(h: string): { ad: string; port: string } | null {
  try {
    const u = new URL(`http://${h.trim()}`);
    return { ad: u.hostname.toLowerCase(), port: u.port || "80" };
  } catch {
    return null;
  }
}

const permittedHost = (h: string) => {
  const c = hostResolve(h);
  return !!c && (LOCAL_NAMES.has(c.ad) || tailnetName(c.ad));
};

/**
 * Yerel web sunucusunu başka sitelere karşı korur (proxy her istekte çağırır):
 * - DNS rebinding: Host (ve varsa X-Forwarded-Host) yalnızca bu bilgisayarın yerel adı ya da tailnet adı
 *   olabilir; saldırganın alan adı 127.0.0.1'e çözülse bile Host'u kendi adı kalır.
 * - CSRF: durum değiştiren istekte köken başlığı varsa (tarayıcı her POST'ta gönderir, gizlilik ayarında
 *   "null") yalnızca aynı yerel köken ya da tailnet HTTPS kökeni kabul edilir; tailnet kökeninde hesap
 *   denetimini ayrıca `uzakErisim` yapar (tailscale serve Host'u 127.0.0.1:<port> olarak geçirir).
 *   Tarayıcı isteğinin gövdesi JSON ya da multipart olmalı (düz form/metin gövdesi reddedilir).
 * - Köken başlığı olmayan istek tarayıcıdan gelmez (araçlar, curl, iOS Kestirmeler); Host denetimi yeter.
 */
export function localRequestAudit(g: {
  method: string;
  host: string | null | undefined;
  forwardedHost?: string | null | undefined;
  origin?: string | null | undefined;
  secFetchSite?: string | null | undefined;
  contentType?: string | null | undefined;
  govdeVar?: boolean;
}): LocalRequestDecision {
  if (!g.host || !permittedHost(g.host)) return "host";
  if (g.forwardedHost && !permittedHost(g.forwardedHost)) return "host";
  if (UNCHANGING.has(g.method.toUpperCase())) return "gec";
  const site = g.secFetchSite?.toLowerCase();
  if (site && site !== "same-origin" && site !== "none") return "koken";
  if (g.origin == null) return "gec";
  let origin: URL;
  try {
    origin = new URL(g.origin);
  } catch {
    return "koken"; // "null" (gizli köken) ve bozuk değerler
  }
  const target = hostResolve(g.forwardedHost || g.host);
  const originPort = origin.port || (origin.protocol === "https:" ? "443" : "80");
  const localOrigin =
    origin.protocol === "http:" &&
    LOCAL_NAMES.has(origin.hostname.toLowerCase()) &&
    !!target &&
    LOCAL_NAMES.has(target.ad) &&
    originPort === target.port;
  const tailnetOrigin = origin.protocol === "https:" && tailnetName(origin.hostname);
  if (!localOrigin && !tailnetOrigin) return "koken";
  if (g.govdeVar) {
    const kind = (g.contentType ?? "").toLowerCase();
    if (!kind.startsWith("application/json") && !kind.startsWith("multipart/form-data")) {
      return "icerik";
    }
  }
  return "gec";
}

/**
 * Tarayıcıdan ws adresi: HTTPS (tailnet) üzerinden açılmışsa aynı köken altında wss (tailscale serve
 * yolları 127.0.0.1:<WEB_PORT+1>'e aktarır); yerelde doğrudan ws://<host>:<port>.
 */
export function wsAddress(
  location: { protocol: string; host: string; hostname: string },
  port: number,
  path: string,
): string {
  return location.protocol === "https:"
    ? `wss://${location.host}${path}`
    : `ws://${location.hostname}:${port}${path}`;
}

/** tailscale serve ile 127.0.0.1:<WEB_PORT+1>'e aktarılan ws yolları. */
export const REMOTE_WS_PATHS = ["/sohbet", "/ses", "/terminal"] as const;
