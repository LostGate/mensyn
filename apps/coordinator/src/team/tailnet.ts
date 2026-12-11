// Bu bilgisayarın Tailscale bilgisi (tailnet adı, oturum sahibi): `tailscale status --json`, 5 dk önbellek.
// Tailscale kurulu değilse null: yalnızca yerel bağlantılar kabul edilir.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { envValue, tailnetResolve, type TailnetInfo } from "@workspace/shared";
import { remoteAccessEnabled } from "@workspace/shared/safe-defaults";

let cache: { zaman: number; bilgi: TailnetInfo | null } | null = null;

function tailscalePath(): string {
  const candidate = String.raw`C:\Program Files\Tailscale\tailscale.exe`;
  return process.platform === "win32" && existsSync(candidate) ? candidate : "tailscale";
}

export function tailnetInfo(now = Date.now()): TailnetInfo | null {
  // Uzak erişim kapalıysa (yeni kurulum varsayılanı) tailnet yok sayılır: tailnet isteği reddedilir.
  if (!remoteAccessEnabled()) return null;
  // Başarılı sonuç 5 dk, başarısız (tailscale yanıt vermedi) yalnızca 15 sn tutulur: tek bir zaman
  // aşımı uzaktan erişimi dakikalarca kilitlemesin.
  if (cache && now - cache.zaman < (cache.bilgi ? 5 * 60_000 : 15_000)) {
    return cache.bilgi;
  }
  let info: TailnetInfo | null = null;
  try {
    info = tailnetResolve(
      execFileSync(tailscalePath(), ["status", "--json"], {
        encoding: "utf8",
        timeout: 10_000,
        windowsHide: true,
      }),
    );
  } catch {
    info = null;
  }
  cache = { zaman: now, bilgi: info };
  return info;
}

/**
 * TAILSCALE_ALLOWED (virgülle) verilmişse o hesaplar; yoksa bu bilgisayarın sahibi. Uzak erişim kapalıyken
 * boş: ayarda hesap yazılı olsa da tailnet bağlantısı hiçbir hesaptan kabul edilmez.
 */
export function permittedAccounts(): string[] {
  if (!remoteAccessEnabled()) return [];
  return (envValue("TAILSCALE_ALLOWED", "TAILSCALE_IZINLI") ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}
