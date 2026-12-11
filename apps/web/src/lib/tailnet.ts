// Web (sunucu): bu bilgisayarın Tailscale bilgisi. `tailscale status --json` arka planda (async) okunur;
// istek yolu yalnız önbellekten okur, Next sunucusu tailscale yavaşlasa da donmaz. Geçici bir hata
// son başarılı sonucu silmez; hiç başarılı sonuç yoksa null.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { tailnetResolve, type TailnetInfo } from "@workspace/shared";
import { remoteAccessEnabled } from "@workspace/shared/safe-defaults";

/** Başarılı sonuç bu kadar sonra arka planda tazelenir. */
const FRESH_MS = 5 * 60_000;
/** Başarısız denemeden sonra yeniden deneme aralığı. */
const RETRY_MS = 15_000;
const EXEC_TIMEOUT_MS = 10_000;

interface State {
  /** Son başarılı sonuç (tailscale çalışıp bilgi verdiğinde). */
  last: TailnetInfo | null;
  /** Son denemenin (başarılı/başarısız) bittiği an. */
  triedAt: number;
  lastOk: boolean;
  inflight: Promise<TailnetInfo | null> | null;
}

const state: State = { last: null, triedAt: 0, lastOk: false, inflight: null };

function readStatus(): Promise<string> {
  const candidate = String.raw`C:\Program Files\Tailscale\tailscale.exe`;
  const exe = process.platform === "win32" && existsSync(candidate) ? candidate : "tailscale";
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      ["status", "--json"],
      { encoding: "utf8", timeout: EXEC_TIMEOUT_MS, windowsHide: true },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout))),
    );
  });
}

function refresh(): Promise<TailnetInfo | null> {
  if (state.inflight) return state.inflight;
  const p = readStatus()
    .then((out) => tailnetResolve(out))
    .catch(() => null)
    .then((info) => {
      state.triedAt = Date.now();
      state.lastOk = !!info;
      if (info) state.last = info;
      else
        console.warn(
          JSON.stringify({
            olay: "tailnet-okunamadi",
            zaman: new Date().toISOString(),
            sonBasarili: state.last?.host ?? null,
          }),
        );
      return state.last;
    })
    .finally(() => {
      state.inflight = null;
    });
  state.inflight = p;
  return p;
}

function stale(now: number): boolean {
  if (state.triedAt === 0) return true;
  return now - state.triedAt >= (state.lastOk ? FRESH_MS : RETRY_MS);
}

/** Senkron, bloklamaz: önbellekteki son başarılı sonuç. Eskiyse arka planda tazeleme başlatır. */
export function tailnetInfo(now = Date.now()): TailnetInfo | null {
  // Uzak erişim kapalıysa (yeni kurulum varsayılanı) tailnet yok sayılır: tailnet isteği reddedilir.
  if (!remoteAccessEnabled()) return null;
  if (stale(now)) void refresh();
  return state.last;
}

/**
 * Hiç başarılı sonuç yoksa (ör. sunucu yeni açıldı) süren okumayı bekler; varsa hemen döner.
 * Async: beklerken sunucu başka istekleri işlemeye devam eder.
 */
export async function tailnetInfoSettled(now = Date.now()): Promise<TailnetInfo | null> {
  const cached = tailnetInfo(now);
  if (cached || !remoteAccessEnabled()) return cached;
  // Son deneme az önce başarısız olduysa yeni çağrı açılmaz (RETRY_MS dolunca tailnetInfo başlatır).
  return state.inflight ?? null;
}

/** Testler için: önbelleği sıfırla. */
export function resetTailnetCache(): void {
  state.last = null;
  state.triedAt = 0;
  state.lastOk = false;
  state.inflight = null;
}

/**
 * TAILSCALE_ALLOWED (virgülle) verilmişse o hesaplar; yoksa bu bilgisayarın sahibi. Uzak erişim kapalıyken
 * boş: ayarda hesap yazılı olsa da tailnet isteği hiçbir hesaptan kabul edilmez.
 */
export const permittedAccounts = () =>
  !remoteAccessEnabled()
    ? []
    : (process.env.TAILSCALE_ALLOWED ?? process.env.TAILSCALE_IZINLI ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
