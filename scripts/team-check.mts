// Canlıya alma sonrası ekip kontrolü: her terminal rolü ve koordinatör sohbeti bağlanıp ilk
// çerçevesini gönderiyor mu? Geçmezse update.ps1 geri alır.
// Kullanım: node node_modules/tsx/dist/cli.mjs scripts/team-check.mts <WEB_PORT> [süre_sn] [--onceki <dosya>]
//          node node_modules/tsx/dist/cli.mjs scripts/team-check.mts <WEB_PORT> --anlik <dosya> [--bekle <sn>]
// --anlik: güncellemeden önce her terminalin açık mı kapalı mı olduğunu dosyaya yazar (hep 0 ile çıkar).
// --onceki: o dosyada kapalı görünen terminal sonra da kapalıysa hata sayılmaz (yolu yine yanıt vermeli);
// güncellemeden önce açık olup sonra kapanan terminal hata olmaya devam eder (2026-10-19: Luna ve Bolt
// güncellemeden saatler önce kapanmıştı, güncelleme bu yüzden geri alındı).
import { readFileSync, writeFileSync } from "node:fs";
import WebSocket from "ws";
import {
  VOICE_WS_PATH,
  CHAT_WS_PATH,
  DEFAULT_WORKER_COUNT,
  WORKER_COUNT_MAX,
  terminalPort,
} from "@workspace/shared";

const args = process.argv.slice(2);
function option(name: string): string | null {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const value = args[i + 1] ?? null;
  args.splice(i, 2);
  return value;
}
const snapshotFile = option("--anlik");
const previousFile = option("--onceki");
const snapshotWaitMs = Number(option("--bekle") ?? 30) * 1000;
const webPort = Number(args[0] ?? 4100);
const timeoutMs = Number(args[1] ?? 90) * 1000;
const origin = `http://127.0.0.1:${webPort}`;
const base = `ws://127.0.0.1:${terminalPort(webPort)}`;

/**
 * Denetlenecek terminaller: çalışan sayısı Ayarlar'dan değişir (2026-12-05), canlı arayüzün bildirdiği
 * sayı alınır (`/api/setup-view`; eski sürüm de aynı alanı verir). Arayüz yanıt vermezse varsayılan sayı.
 */
async function terminalRoles(): Promise<string[]> {
  let count = DEFAULT_WORKER_COUNT;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${origin}/api/setup-view`, { signal: AbortSignal.timeout(5_000) });
      const n = ((await res.json()) as { ekip?: { calisanSayisi?: unknown } }).ekip?.calisanSayisi;
      if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= WORKER_COUNT_MAX)
        count = n;
      // Yanıt geldi (sayı yoksa eski biçim): beklemeden varsayılanla sürer.
      if (res.ok) break;
    } catch {
      // arayüz yeniden başlıyor olabilir: yeniden denenir
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return Array.from({ length: count }, (_, i) => `calisan${i + 1}`);
}
const roles = await terminalRoles();

/**
 * Tek bağlantının yanıt için beklediği süre. Terminal, durum çerçevesini ekran dökümünden sonra yollar;
 * yük altında (teslim testleri, npm install) bu 10 sn'yi aşar. 2026-12-09: 10 sn'lik denemeler hep baştan
 * başladığı için 90 sn boyunca on terminalin hiçbiri yetişmedi ve sağlam güncelleme geri alındı.
 */
const ATTEMPT_MS = 60_000;

/** Yolun ilk çerçevesi `ok` koşulunu sağlayana kadar (süre dolana dek) yeniden dener. */
async function check(path: string, ok: (m: Record<string, unknown>) => boolean): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "yanıt yok";
  while (Date.now() < deadline) {
    const result = await new Promise<string | null>((resolve) => {
      const ws = new WebSocket(base + path, { origin });
      const timer = setTimeout(
        () => {
          ws.terminate();
          resolve("zaman aşımı");
        },
        Math.max(1000, Math.min(ATTEMPT_MS, deadline - Date.now())),
      );
      ws.on("message", (data) => {
        try {
          if (ok(JSON.parse(String(data)) as Record<string, unknown>)) {
            clearTimeout(timer);
            ws.close();
            resolve(null);
          }
        } catch {
          // ikili ya da bozuk çerçeve: sonrakini bekle
        }
      });
      ws.on("close", (code) => {
        clearTimeout(timer);
        resolve(`kapandı (${code})`);
      });
      ws.on("error", (e) => {
        clearTimeout(timer);
        resolve(e.message);
      });
    });
    if (result === null) return;
    last = result;
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${path}: ${last}`);
}

/** Durum çerçevesindeki açıklık: yeni ad `open`, eski sunucu yalnız `acik` yollar (alan 12 kablo uyumu). */
const frameOpen = (m: Record<string, unknown>): boolean => (m.open ?? m.acik) === true;

/** Terminalin bağlanınca bildirdiği durum: açık mı (yanıt yoksa null). */
async function isTerminalOpen(id: string): Promise<boolean | null> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${base}/terminal/${id}`, { origin });
    const finish = (v: boolean | null) => {
      clearTimeout(timer);
      ws.terminate();
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), 10_000);
    ws.on("message", (data) => {
      try {
        const m = JSON.parse(String(data)) as Record<string, unknown>;
        if (m.t === "durum") finish(frameOpen(m));
      } catch {
        // ikili ya da bozuk çerçeve: sonrakini bekle
      }
    });
    ws.on("close", () => finish(null));
    ws.on("error", () => finish(null));
  });
}

if (snapshotFile) {
  // Yanıt vermeyen terminal kapalı değildir: eski koordinatör terminal sunucusunu tam bu sırada yeni koda
  // geçirip yeniden başlatıyor olabilir (2026-12-05 08:53). Yanıt gelene ya da süre dolana dek yeniden sorulur.
  const status: Record<string, boolean | null> = Object.fromEntries(roles.map((id) => [id, null]));
  const deadline = Date.now() + snapshotWaitMs;
  for (;;) {
    const pending = Object.keys(status).filter((id) => status[id] === null);
    await Promise.all(pending.map(async (id) => (status[id] = await isTerminalOpen(id))));
    if (Object.values(status).every((v) => v !== null) || Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  writeFileSync(snapshotFile, JSON.stringify(status));
  const closed = Object.keys(status).filter((id) => status[id] === false);
  const silent = Object.keys(status).filter((id) => status[id] === null);
  const not = silent.length ? ` · yanıt vermeyen: ${silent.join(", ")}` : "";
  console.log(`Güncelleme öncesi kapalı terminaller: ${closed.join(", ") || "yok"}${not}`);
  process.exit(0);
}

/** Güncellemeden önce kapalı olan terminaller (anlık dosyası yoksa ya da okunamazsa hiçbiri). */
function previouslyClosed(): Set<string> {
  if (!previousFile) return new Set();
  try {
    const status = JSON.parse(readFileSync(previousFile, "utf8")) as Record<string, unknown>;
    return new Set(Object.keys(status).filter((id) => status[id] === false));
  } catch {
    return new Set();
  }
}
const closed = previouslyClosed();

const checks = [
  ...roles.map((id) =>
    check(
      `/terminal/${id}`,
      // Önceden kapalıysa yolun durum bildirmesi yeter; değilse terminal açık olmalı.
      (m) => m.t === "durum" && (frameOpen(m) || closed.has(id)),
    ),
  ),
  check(CHAT_WS_PATH, (m) => m.t === "gecmis"),
  // Sesli mod: bağlanınca "hazir" gelir (anahtar yoksa etkin=false; bağlantı yine de doğrulanır).
  check(VOICE_WS_PATH, (m) => m.t === "hazir"),
];
/** Web yolu yanıt veriyor mu (ör. ana ekran ve ekip verisi)? Yollar ekip-kontrol testinde var olan sayfalara karşı denetlenir. */
async function checkHttp(path: string, ok: (res: Response) => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "yanıt yok";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(origin + path, { signal: AbortSignal.timeout(15_000) });
      if (await ok(res)) return;
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${path}: ${last}`);
}

checks.push(
  // Ana ekran: sohbet + terminal ızgarası.
  checkHttp("/", async (res) => res.ok),
  // Sesli mod: onnxruntime wasm'ı (VAD, konuşmacı doğrulama) sunuluyor mu?
  checkHttp("/api/voice/asset/ort-wasm-simd-threaded.wasm", async (res) => res.ok),
  // Ekip verisi (terminal kartlarının durumu): kuyruk ve ekip etkinliği.
  checkHttp("/api/queue", async (res) => {
    if (!res.ok) return false;
    const body = (await res.json()) as { items?: unknown; team?: unknown };
    return Array.isArray(body.items) && "team" in body;
  }),
);
const results = await Promise.allSettled(checks);
const failed = results.flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : []));
if (failed.length) {
  console.error(`Ekip kontrolü geçmedi: ${failed.join("; ")}`);
  process.exit(1);
}
const not = closed.size ? ` (güncellemeden önce kapalıydı: ${[...closed].join(", ")})` : "";
console.log(`Ekip kontrolü geçti: ${roles.length} terminal + sohbet + ses${not}`);
