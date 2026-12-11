// Terminal sunucusu: rol terminallerini (node-pty) koordinatörden ayrı, uzun ömürlü bir süreçte tutar.
// Koordinatör yeni kodla yeniden başlarken Claude Code oturumları kapanmaz; koordinatör yeniden açılınca
// bu sürece bağlanır. Yalnızca 127.0.0.1, rastgele port; her bağlantı bilgi dosyasındaki anahtarla.
//   /kontrol         → durum yayını (uyeler, mesajlar, adresler) ve komutlar (gonder, kapat)
//   /terminal/<rol>  → arayüzdeki terminal akışı (koordinatör tarayıcı bağlantısını buraya aktarır)
import { contextLevel, SessionCleaner, type ContextLevel } from "./session-cleanup";
import { resetBlocker, submitPending } from "./reset-guard";
import type { TeamRefresh, RefreshSource } from "./awareness";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type AddressInfo } from "node:net";
import { stateFile } from "@workspace/shared/yerlesim";
import {
  isWorkerId,
  withBothKeys,
  storedRead,
  storedWrite,
  SERVER_INFO_KEYS,
  type KeyTable,
} from "@workspace/shared";
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type {
  TeamStep,
  TeamContextDump,
  TeamAction,
  TeamTask,
  TeamMessage,
  TeamTodo,
  TeamWaiting,
  TeamDelivered,
  TeamOpenTask,
} from "@workspace/db";
import { MEMBER_LEGACY_KEYS, MESSAGE_LEGACY_KEYS } from "@workspace/db";
import type { Logger } from "../logger";
import type { TeamTerminals } from "./terminals";

export const TOKEN_TITLE = "x-workspace-anahtar";
/** Durum değişmese de en geç bu aralıkla yeniden gönderilir (bağlantı canlı, istemci güncel). */
export const STATUS_INTERVAL_MS = 750;
/** Durum bu aralıkla hesaplanır; değiştiyse hemen gönderilir (yüzler ~100 ms'de tepki verir). */
export const CHANGE_INTERVAL_MS = 100;
/** Bekleyen /context isteklerinin denetim aralığı. */
export const CONTEXT_TICK_MS = 1000;
/** Ekibin kurulumla (Ayarlar: çalışan sayısı, model) eşitlenme aralığı. */
export const TEAM_SYNC_MS = 2000;

export interface MemberStatus {
  id: string;
  open: boolean;
  lastOutputAt: number;
  busy: boolean;
  action?: TeamAction;
  lastDelivery?: string;
  /** Son adımlar (ekip kartındaki canlı akış). */
  steps?: TeamStep[];
  /** Şimdiki iş başlığı (koordinatör konuşma kaydından çıkarır). */
  task?: TeamTask;
  /** Süren turun başladığı an (ISO); kartın çalışma süresi sayacı. */
  turnStartedAt?: string;
  /** Yapılacaklar listesi özeti (iş gidişatı). */
  todo?: TeamTodo;
  /** Çalışan yardımcı ajan sayısı (olay kancası + konuşma kaydı). */
  helpers?: number;
  /** Çalışan Fable modelli yardımcı sayısı. */
  fableHelpers?: number;
  /** Oturumun gerçek modeli (konuşma kaydındaki son asistan kaydı; yoksa açılış modeli). */
  model?: string;
  /** Oturum bağlamı (token; son asistan kaydı) ve eşiğe göre seviyesi (oturum-temizleme.ts). */
  context?: number | null;
  contextLevel?: ContextLevel;
  /** Bağlamın kesin dökümü (kart halkasının paneli). */
  contextDump?: TeamContextDump;
  /** Son yeni oturum açılışı ve kimin istediği (farkındalık bildirir). */
  yenileme?: TeamRefresh;
  /** Terminal süreç açılmadan hata verdi (kapalı kaldığı sürece; koordinatör sağlık uyarısı verir). */
  acilisHatasi?: TeamStartError;
  /** Tur bitti ama iş sürüyor: neyi bekliyor (member-waiting.ts; koordinatör ekler). */
  waiting?: TeamWaiting;
  /** Son işini teslim etti, incelemede (member-waiting.ts; koordinatör ekler). Boşta sayılır. */
  delivered?: TeamDelivered;
  /** Turu bitmiş, açık görevi teslim edilmemiş (member-waiting.ts; koordinatör ekler). Boşta sayılır. */
  openTask?: TeamOpenTask;
  /** Ekipten çıktı (Ayarlar'da sayı azaldı); elindeki işi bitirince terminali kapanır. */
  leaving?: boolean;
}

export interface TeamStartError {
  /** Otomatik yeniden deneme durdu (Enter ile elle açılır). */
  durdu?: boolean;
  /** Hatanın ilk görüldüğü deneme anı (ISO). */
  zaman: string;
  mesaj: string;
}

/** Oturum temizliği yoklama aralığı. */
export const CLEANUP_INTERVAL_MS = 15_000;

/**
 * Kablo uyumu (alan 12): terminal sunucusu yeniden başlamaz; eski sunucu eski, yeni sunucu yeni adlarla
 * yayınlar. Alıcı ikisini de okur (withNewKeys), sunucu hem yeni hem eski adları yollar (withBothKeys).
 */
// Üye kaydının kablodaki eski adları: DB tablosundan farkı, kabloda `open` hiç `acik` olmadı (eski
// koordinatör `u.open` okur; `acik` yazılırsa herkesi kapalı görür — 2026-12-05 geri alma).
const { acik: _dbOnly, ...MEMBER_WIRE_KEYS } = MEMBER_LEGACY_KEYS;
export const STATUS_WIRE_KEYS: KeyTable = {
  uyeler: { to: "members", keys: MEMBER_WIRE_KEYS },
  mesajlar: { to: "messages", keys: MESSAGE_LEGACY_KEYS },
};

export type ServerMessage = {
  t: "durum";
  /** Sunucunun açıldığı commit (kod eskidi mi?). */
  commit: string | null;
  pid: number;
  members: MemberStatus[];
  messages: TeamMessage[];
  adresler: [string, string][];
  /** Özetlenmeyi bekleyen boştaki oturumlar: koordinatör bu sürede uykuyu engeller. */
  temizlikBekleyen?: string[];
};

export type CheckMessage =
  | { t: "gonder"; id: string; text: string }
  /** Terminalleri kapatıp çık (kod güncellemesi; koordinatör yenisini başlatır). */
  | { t: "kapat" };

export interface ServerInfo {
  pid: number;
  port: number;
  anahtar: string;
  commit: string | null;
  baslangic: string;
  /** Sunucu kodunun çalıştığı depo klasörü (klasör taşınınca eski kod bundan anlaşılır). */
  depo?: string;
}

export const infoFile = (stateDir: string) => stateFile(stateDir, "terminal-sunucusu.json");

export function readInfo(stateDir: string): ServerInfo | null {
  const file = infoFile(stateDir);
  if (!existsSync(file)) return null;
  try {
    const b = storedRead<Partial<ServerInfo>>(
      JSON.parse(readFileSync(file, "utf8")),
      SERVER_INFO_KEYS,
    );
    if (typeof b.pid !== "number" || typeof b.port !== "number" || typeof b.anahtar !== "string")
      return null;
    return {
      pid: b.pid,
      port: b.port,
      anahtar: b.anahtar,
      commit: b.commit ?? null,
      baslangic: b.baslangic ?? "",
      ...(typeof b.depo === "string" ? { depo: b.depo } : {}),
    };
  } catch {
    return null;
  }
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: süreç var ama sinyal izni yok.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Sunucu gerçekten ayakta mı: süreç yaşıyor ve portu bağlantı kabul ediyor (PID yeniden kullanılmış olabilir). */
export async function serverAlive(info: ServerInfo, timeoutMs = 1500): Promise<boolean> {
  if (!processAlive(info.pid)) return false;
  return new Promise<boolean>((resolve) => {
    const sock = connect({ host: "127.0.0.1", port: info.port });
    const finish = (result: boolean) => {
      sock.destroy();
      resolve(result);
    };
    sock.setTimeout(timeoutMs, () => finish(false));
    sock.once("connect", () => finish(true));
    sock.once("error", () => finish(false));
  });
}

export function parseCheckMessage(raw: string): CheckMessage | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    const text = m.text ?? m.metin;
    if (m.t === "gonder" && typeof m.id === "string" && typeof text === "string")
      return { t: "gonder", id: m.id, text };
    if (m.t === "kapat") return { t: m.t };
  } catch {
    // geçersiz ileti yok sayılır
  }
  return null;
}

/** `/terminal/<rol>` yolundan rol kimliği (rakam içerebilir: yazilim2). */
export function terminalRoleFromUrl(url: string | undefined): string | undefined {
  return /^\/terminal\/([a-z0-9-]+)$/.exec(url ?? "")?.[1];
}

/** `yeni`: konuşmayı sıfırla; `kaynak` yoksa arayüzden (kullanıcı), `ekip sifirla` kendini bildirir. */
type ClientMessage =
  | { t: "i"; d: string }
  | { t: "r"; c: number; r: number }
  | { t: "yeni"; kaynak: RefreshSource }
  /** Kart halkası: bağlamı ölç (boştaysa /context, meşgulse boşalınca); "baglamOlcSonuc" döner. */
  | { t: "baglamOlc" };

export function parseClientMessage(raw: string): ClientMessage | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.t === "i" && typeof m.d === "string") return { t: "i", d: m.d };
    if (m.t === "r" && typeof m.c === "number" && typeof m.r === "number")
      return { t: "r", c: m.c, r: m.r };
    if (m.t === "baglamOlc") return { t: "baglamOlc" };
    if (m.t === "yeni")
      return {
        t: "yeni",
        kaynak: m.kaynak === "ekip_sifirla" || m.kaynak === "is_degisimi" ? m.kaynak : "kullanici",
      };
  } catch {
    // geçersiz ileti yok sayılır
  }
  return null;
}

/** Ekipte olmayan geçerli çalışan kimliğine verilen durum (alan 12: iki ad birden). */
export const RETIRED_FRAME = { t: "durum", open: false, acik: false, ekipDisi: true } as const;

/**
 * Bir terminal penceresini (ws) yerel rol terminaline bağlar; rol yoksa false. Ekipte olmayan geçerli
 * çalışan kimliği (sayı azaldı) "kapalı" durumu alır: açık pencere ve farklı sürümdeki ekip kontrolü
 * (eski sürüm hep altı terminal sorar) yolu yanıt verir görür, hata saymaz.
 */
export function bindLocalTerminal(team: TeamTerminals, id: string, ws: WebSocket): boolean {
  const term = team.get(id);
  if (!term) {
    if (!isWorkerId(id)) return false;
    // alan 12: terminal çerçevesi iki adı da taşır
    ws.send(JSON.stringify(RETIRED_FRAME));
    // Bağlantı kapanır: pencere yeniden dener, rol o arada eklendiyse (ayar eşitlemesi) terminale bağlanır.
    ws.close(1013, "role is not in the team");
    return true;
  }
  const client = term.connect((event) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  });
  ws.on("message", (data) => {
    const m = parseClientMessage(String(data));
    if (!m) return;
    if (m.t === "i") term.input(m.d);
    else if (m.t === "r") client.resize(m.c, m.r);
    else if (m.t === "baglamOlc") {
      const status = team.requestContext?.(id) ?? "kapali";
      if (ws.readyState === ws.OPEN)
        ws.send(JSON.stringify({ t: "baglamOlcSonuc", status, durum: status }));
    } else term.restart(m.kaynak);
  });
  ws.on("close", client.close);
  return true;
}

export interface TerminalSunucusu {
  bilgi: ServerInfo;
  kapat(): Promise<void>;
}

/**
 * Sunucuyu açar ve bilgi dosyasını yazar. `cikis`: `kapat` komutu gelince (terminaller kapandıktan
 * sonra) çağrılır; giriş noktası süreci sonlandırır.
 */
export async function openTerminalServer(
  team: TeamTerminals,
  opts: {
    stateDir: string;
    log: Logger;
    commit: string | null;
    /** Sunucu kodunun çalıştığı depo klasörü (bilgi dosyasına yazılır). */
    depo?: string;
    port?: number;
    cikis?: () => void;
    intervalMs?: number;
    /** Değişiklik kontrol aralığı (varsayılan DEGISIM_ARALIGI_MS). */
    changeMs?: number;
    /** Ekip eşitleme aralığı (varsayılan TEAM_SYNC_MS). */
    syncMs?: number;
    /** Otomatik oturum temizliği (varsayılan açık; ayarlar `<stateDir>\temizlik.json`). */
    cleanup?: { intervalMs?: number } | false;
    /** Workspace kökü: verilirse boştaki çalışanın oturumu otomatik sıfırlanabilir (worktree denetimi). */
    kok?: string;
  },
): Promise<TerminalSunucusu> {
  const key = randomBytes(24).toString("hex");
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: opts.port ?? 0,
    verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
  });
  await new Promise<void>((resolve, reject) => {
    wss.once("listening", resolve);
    wss.once("error", reject);
  });
  const port = (wss.address() as AddressInfo).port;
  const info: ServerInfo = {
    pid: process.pid,
    port,
    anahtar: key,
    commit: opts.commit,
    baslangic: new Date().toISOString(),
    ...(opts.depo ? { depo: opts.depo } : {}),
  };
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeFileSync(
    infoFile(opts.stateDir),
    JSON.stringify(storedWrite(info, SERVER_INFO_KEYS), null, 2),
  );

  const cleaner =
    opts.cleanup === false
      ? null
      : new SessionCleaner(team, {
          settingFile: stateFile(opts.stateDir, "temizlik.json"),
          ...(opts.kok
            ? {
                resetBlocker: resetBlocker(opts.kok, opts.stateDir),
                submitPending: submitPending(opts.kok),
              }
            : {}),
          log: opts.log,
        });
  const cleanupLoop = cleaner
    ? setInterval(
        () => {
          try {
            cleaner.tick();
          } catch (e) {
            opts.log.info({ hata: String(e) }, "session cleanup step failed");
          }
        },
        (opts.cleanup && opts.cleanup.intervalMs) || CLEANUP_INTERVAL_MS,
      )
    : null;

  const status = (): ServerMessage => {
    const now = Date.now();
    const setting = cleaner?.ayar();
    // Ölçümler tikte bir kez: üye başına çağrı 10 kişilik ekipte her 100 ms'de ~200 etkinlik
    // hesabıydı (O(N²)) ve sunucunun olay döngüsünü doyuruyordu (2026-12-06).
    const measured = cleaner ? new Map(team.measurements(now).map((x) => [x.id, x])) : null;
    return {
      t: "durum",
      commit: opts.commit,
      pid: process.pid,
      members: team.snapshot(now).map((u) => {
        // Halkanın /context isteği sürüyorsa dökümle birlikte gider (kart katmanı notu gösterir).
        const pending = team.contextState?.(u.id);
        if (!cleaner) return pending ? { ...u, contextDump: { measurement: pending } } : u;
        const g = cleaner.indicator(u.id, setting);
        const o = measured?.get(u.id);
        // Canlı ölçüm önce (her adımda); temizliğin son ölçümü yalnız yoksa (temizlik aralığı seyrek).
        const measurement = o?.context ?? g.context ?? null;
        const dump =
          o?.dump || pending
            ? { ...o?.dump, ...(pending ? { measurement: pending } : {}) }
            : undefined;
        return {
          ...u,
          ...(dump ? { contextDump: dump } : {}),
          context: measurement,
          contextLevel: contextLevel(measurement, setting!),
        };
      }),
      messages: team.messages(now),
      // (snapshot, measurements ve messages aynı `now` ile: terminal başına etkinlik bir kez hesaplanır)
      adresler: team.addressList(),
      temizlikBekleyen: cleaner?.bekleyenler ?? [],
    };
  };
  const checks = new Set<WebSocket>();
  // Durum kısa aralıkla hesaplanır, değişince hemen; değişmese de en geç araligiMs'de bir gönderilir.
  const liveMs = opts.intervalMs ?? STATUS_INTERVAL_MS;
  let lastOutgoing = "";
  let lastSubmission = 0;
  const broadcast = setInterval(
    () => {
      if (!checks.size) return;
      // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
      const m = JSON.stringify(withBothKeys(status(), STATUS_WIRE_KEYS));
      const now = Date.now();
      if (m === lastOutgoing && now - lastSubmission < liveMs) return;
      lastOutgoing = m;
      lastSubmission = now;
      for (const ws of checks) if (ws.readyState === ws.OPEN) ws.send(m);
    },
    Math.min(opts.changeMs ?? CHANGE_INTERVAL_MS, liveMs),
  );

  // Kart halkasının bekleyen /context istekleri: çalışan boşalınca bir kez gönderilir.
  const contextLoop = setInterval(() => {
    try {
      team.contextTick?.();
    } catch (e) {
      opts.log.info({ hata: String(e) }, "context request step failed");
    }
  }, CONTEXT_TICK_MS);

  // Ayarlar'da çalışan sayısı ya da model değişince terminaller yeniden başlatmadan uyar.
  const syncLoop = setInterval(() => {
    try {
      team.syncWithSetup?.();
    } catch (e) {
      opts.log.info({ hata: String(e) }, "team sync step failed");
    }
  }, opts.syncMs ?? TEAM_SYNC_MS);

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    clearInterval(broadcast);
    clearInterval(contextLoop);
    clearInterval(syncLoop);
    if (cleanupLoop) clearInterval(cleanupLoop);
    team.stopAll();
    // Bilgi dosyası yalnızca bu sürece aitse silinir (yenisi yazmış olabilir).
    if (readInfo(opts.stateDir)?.pid === process.pid) rmSync(infoFile(opts.stateDir));
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  };

  wss.on("connection", (ws: WebSocket, req) => {
    if (req.url === "/kontrol") {
      checks.add(ws);
      ws.send(JSON.stringify(withBothKeys(status(), STATUS_WIRE_KEYS)));
      ws.on("message", (data) => {
        const m = parseCheckMessage(String(data));
        if (!m) return;
        if (m.t === "gonder") team.submit(m.id, m.text);
        else {
          opts.log.info("terminal server: shutdown requested (code update)");
          void close().then(() => opts.cikis?.());
        }
      });
      ws.on("close", () => checks.delete(ws));
      return;
    }
    const id = terminalRoleFromUrl(req.url);
    if (!id || !bindLocalTerminal(team, id, ws)) ws.close(4404, "no such role");
  });
  opts.log.info({ port, pid: process.pid, commit: opts.commit }, "terminal server listening");
  return { bilgi: info, kapat: close };
}
