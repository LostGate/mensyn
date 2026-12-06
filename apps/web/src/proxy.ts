// Erişim kapısı. (1) Başka sitelere karşı: Host yalnızca yerel ad ya da tailnet adı (DNS rebinding),
// durum değiştiren tarayıcı isteği yalnızca kendi kökeninden ve JSON/multipart gövdeyle (CSRF).
// (2) Uzaktan erişim: tailnet'ten (tailscale serve, HTTPS) gelen istek yalnızca izinli Tailscale
// hesabından kabul edilir (varsayılan: bu bilgisayarın sahibi).
import { NextResponse, type NextRequest } from "next/server";
import { remoteAccess, localRequestAudit } from "@workspace/shared";
import { permittedAccounts, tailnetInfo } from "@/lib/tailnet";

const RED_METNI = {
  host: "Bu adresle Mensyn'e erişilemez (yalnızca 127.0.0.1, localhost ya da tailnet adı).",
  koken: "Başka bir siteden Mensyn'e istek gönderilemez.",
  icerik: "İstek gövdesi JSON ya da multipart olmalı.",
} as const;

export function proxy(request: NextRequest) {
  const h = request.headers;
  const yerel = localRequestAudit({
    method: request.method,
    host: h.get("host"),
    forwardedHost: h.get("x-forwarded-host"),
    origin: h.get("origin"),
    secFetchSite: h.get("sec-fetch-site"),
    contentType: h.get("content-type"),
    govdeVar: Number(h.get("content-length") ?? 0) > 0 || h.has("transfer-encoding"),
  });
  if (yerel !== "gec") {
    console.warn(
      JSON.stringify({
        olay: "yerel-istek-red",
        neden: yerel,
        zaman: new Date().toISOString(),
        yontem: request.method,
        yol: request.nextUrl.pathname,
        host: h.get("host"),
        origin: h.get("origin"),
        ua: h.get("user-agent")?.slice(0, 80) ?? null,
      }),
    );
    return new NextResponse(RED_METNI[yerel], {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const login = request.headers.get("tailscale-user-login");
  const tailnet = tailnetInfo();
  const karar = remoteAccess({
    host,
    origin: request.headers.get("origin"),
    login,
    tailnet,
    izinli: permittedAccounts(),
  });
  if (karar === "red") {
    // Neden reddedildiği günlükte (web-cikti.log) görünsün.
    console.warn(
      JSON.stringify({
        olay: "uzak-erisim-red",
        zaman: new Date().toISOString(),
        yol: request.nextUrl.pathname,
        host,
        origin: request.headers.get("origin"),
        login,
        tailnet: tailnet?.host ?? null,
        sahip: tailnet?.sahip ?? null,
        izinli: permittedAccounts(),
        ua: request.headers.get("user-agent")?.slice(0, 80) ?? null,
      }),
    );
    return new NextResponse("Bu Mensyn'e yalnızca sahibinin Tailscale hesabıyla erişilebilir.", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/((?!_next/static|_next/image).*)",
};
