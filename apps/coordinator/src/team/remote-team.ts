// Koordinatörün terminal sunucusu istemcisi: ekip durumunu önbellekte tutar (kuyruk, günlük yenileme,
// uyku engelleme senkron okur), mesajları ve komutları iletir, arayüzün terminal bağlantılarını sunucuya
// aktarır. Sunucuya ulaşılamazsa başlatır; kod eskidiyse günlük yenilemede yenisiyle değiştirir.
import { join } from "node:path";
import { logFile, stateFile } from "@workspace/shared/yerlesim";
import WebSocket from "ws";
import type {
  TeamStep,
  TeamAction,
  TeamMessage,
  TeamTodo,
  TeamWaiting,
  TeamDelivered,
} from "@workspace/db";
import {
  isWorkerId,
  terminalRoleList,
  roleIdentity,
  withNewKeys,
  workerRole,
  type TeamRole,
} from "@workspace/shared";
import { startSeparate } from "../detached-process";
import { repoRoot } from "../env";
import type { Logger } from "../logger";
import {
  PENDING,
  JsonlQueue,
  SessionFileFinder,
  turnStart,
  memberSteps,
  memberAction,
  todoSummary,
} from "./activity";
import { TaskTitles, type TitleQuery } from "./task-title";
import {
  screenRunning,
  readScreen,
  extractPermissionPrompt,
  extractQuestionCard,
  type ScreenSurvey,
  type PermissionPrompt,
} from "./permission-screen";
import type { TeamRefresh } from "./awareness";
import type { SessionRepo } from "./coordinator-session";
import { EventRecord, hookStatus, eventFile } from "./event-hook";
import { HelperModelFinder } from "./helper-model";
import type { WaitingMember } from "./member-waiting";
import {
  TOKEN_TITLE,
  readInfo,
  processAlive,
  RETIRED_FRAME,
  type CheckMessage,
  type ServerInfo,
  type ServerMessage,
  STATUS_WIRE_KEYS,
  type MemberStatus,
} from "./terminal-server";
import { currentRole, saveSession, writeRoleFiles, SESSIONS_FILE } from "./terminals";
import { memoFor, readJsonCached } from "./file-cache";

const ACTIVE_WINDOW_MS = 120_000;
const RETRY_MS = 1000;
/** İzin istemi ekrandan okunamazsa (çizim sürüyor) bu aralıkla, en fazla bu kadar yeniden denenir. */
const PERMISSION_READ_INTERVAL_MS = 1500;
const PERMISSION_READ_ATTEMPT = 6;
/**
 * Soru kartı yoklaması: terminal bu kadar sessizse ve ekran son okumadan sonra değiştiyse okunur.
 * Kart son çıktıyla çizilir, terminal sonra susar (çalışırken bekleme göstergesi ~100 ms'de bir yazar);
 * 900 ms / 2 sn kartı 1–3 sn geç gösteriyordu (2026-10-30, gerçek terminal ölçümü).
 */
const CARD_SILENT_MS = 250;
const CARD_READ_INTERVAL_MS = 500;
/**
 * Ekrandaki tur (konuşma kaydı henüz yokken yedek): terminal bu kadar yakın zamanda çıktı verdiyse
 * (tur sürerken gösterge ~100 ms'de bir yazar) ekran bu aralıkla okunur; okuma bu kadar süre geçerli.
 * Yeni oturumun ilk mesajı kayda ~5 sn geç düşüyor, kart o arada boştaydı (2026-11-27, çalışan).
 */
const SCREEN_FLOW_MS = 2000;
const SCREEN_READ_INTERVAL_MS = 1000;
const SCREEN_VALID_MS = 3000;
/** Sunucu bu kadar süre bulunamazsa (ilk açılış, çökme) başlatılır. */
const STARTING_WAIT_MS = 5000;
/** İki başlatma denemesi arasında en az bu kadar beklenir. */
const STARTING_INTERVAL_MS = 30_000;
/** Bu kadar art arda bağlanılamazsa kayıt bayat sayılır (yeniden açılış sonrası PID başka süreçte). */
const STALE_ATTEMPT = 10;
/** Sunucunun ve koordinatörün gördüğü aynı elle yenileme (zaman farkı bu kadar içinde). */
const SAME_REFRESH_MS = 10_000;

/**
 * Üyenin son yenilemesi: sunucunun bildirdiği ile koordinatörün arayüzden gördüğü (kullanıcı) birleşir.
 * Aynı elle yenilemeyi ikisi de görmüşse koordinatörünki kalır (tek olay); yoksa en yenisi.
 */
export function mergeRefresh(
  server: TeamRefresh | undefined,
  local: TeamRefresh | undefined,
): TeamRefresh | undefined {
  if (!server || !local) return server ?? local;
  if (server.kaynak === "kullanici" && Math.abs(server.time - local.time) <= SAME_REFRESH_MS)
    return local;
  return server.time > local.time ? server : local;
}

export interface RemoteTeamDependency {
  stateDir: string;
  workspaceRoot: string;
  log: Logger;
  /** Terminal sunucusunu ayrı (koordinatörün süreç ağacı dışında) başlatır. */
  startServer: (option: { yeni: boolean }) => void;
  /**
   * Sunucunun commit'i ile şimdiki kod arasında terminal sunucusu kodu değişti mi? `depo`: sunucunun
   * çalıştığı depo klasörü (bilgi dosyasında; eski sunucularda yok).
   */
  isServerOld?: (commit: string | null, depo?: string) => boolean;
  now?: () => number;
  /** Claude Code konuşma kayıtlarının kökü (test için; varsayılan ~/.claude/projects). */
  projectsFolder?: string;
  /** İş başlığı sorgusu (Haiku); yoksa yalnız kural başlığı. */
  titleQuery?: TitleQuery;
  /** Turu bitmiş ama işi süren üyenin beklemesi (member-waiting.ts); yoksa hesaplanmaz. */
  waiting?: (member: WaitingMember) => TeamWaiting | undefined;
  /** Son işini teslim edip incelemede bekleyen üye (member-waiting.ts memberDelivered); yoksa hesaplanmaz. */
  delivered?: (role: string) => TeamDelivered | undefined;
}

export class RemoteTeam implements SessionRepo {
  private ws: WebSocket | null = null;
  private bilgi: ServerInfo | null = null;
  private status: ServerMessage | null = null;
  private readonly adresler = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private disconnectedStart = 0;
  private lastStarting = 0;
  /** Sıradaki başlatma yeni oturumlarla mı (günlük yenilemede kod güncellemesi)? */
  private nextNew = false;
  /** Eski kodlu sunucu boşta kapatıldı: yenisi beklemeden, oturumlar sürdürülerek açılır. */
  private restartNow = false;
  /** Bilgi dosyasındaki sürece art arda bağlanılamayan deneme sayısı. */
  private failedAttempt = 0;
  /** Bilgi dosyası yaşayan bir PID gösteriyor ama port yanıt vermiyor (bayat kayıt, PID yeniden kullanılmış). */
  private stalePid: number | null = null;
  /**
   * Arayüzün "yeni konuşma" düğmesi koordinatörden geçer: kullanıcının elle yenilemesi burada da
   * kaydedilir (eski kodla açık terminal sunucusu yenilemeyi bildirmez; günlük yenilemeye dek).
   */
  private readonly manualRefresh = new Map<string, TeamRefresh>();
  /**
   * Kartın adım akışı koordinatörde, konuşma kaydından okunur: terminal sunucusu ancak günlük
   * yenilemede yeni koda geçer, koordinatör her main güncellemesinde. Adım biçimi değişince kartlar
   * hemen yeni biçimi gösterir (2026-10-19: sunucu eski koddaydı, kartlara hiç adım gelmiyordu).
   */
  /** Rol başına olay kancası kaydı (yardımcı ajan başlangıç/bitişi, yeni oturum anı). */
  private readonly eventRecords = new Map<string, EventRecord>();
  private readonly modeller = new HelperModelFinder();
  private readonly stepSources = new Map<
    string,
    { sid: string; finder: SessionFileFinder; queue: JsonlQueue }
  >();

  /** Kartta yüzün üstündeki iş başlığı (son görev mesajından). */
  private readonly isler: TaskTitles;
  /** Rol → takılı izin isteminin ekrandan okunan ayrıntısı (istem başladığı an başına bir kez). */
  private readonly permissionScreens = new Map<
    string,
    {
      time: string;
      prompt?: PermissionPrompt;
      /** Bağlantı hatasıyla biten okuma denemeleri. */
      deneme: number;
      son: number;
      reading: boolean;
      /** Ekran okundu ama istem yoktu (yanlış alarm): yeni çıktı gelene dek yeniden okunmaz. */
      bos: boolean;
      read: number;
    }
  >();

  /** Rol → ekrandan okunan soru kartı (Claude Code kartı cevaplanana dek konuşma kaydına yazmaz). */
  private readonly questionCards = new Map<
    string,
    { read: number; reading: boolean; kart: ScreenSurvey | null; ilk: string | null }
  >();

  /**
   * Terminalde açık soru kartı (Toplantı sayfası). Ekran yalnız terminal sessizken ve son okumadan
   * sonra çıktı olduysa okunur (boştaki terminal bir kez okunur, sonra çıktı gelene dek okunmaz).
   * Okumadan sonra çıktı geldiyse eski sonuç geçersizdir (kart cevaplanmış ya da sıradaki soruya
   * geçmiş olabilir). Kartın ilk görüldüğü an kart kapanana dek sabit kalır (cevap doğrulaması).
   */
  private questionCard(
    id: string,
    u: MemberStatus,
  ): { kart: ScreenSurvey; time: string } | undefined {
    const now = this.now;
    let k = this.questionCards.get(id);
    if (!k) this.questionCards.set(id, (k = { read: 0, reading: false, kart: null, ilk: null }));
    const info = this.bilgi;
    const changed = u.lastOutputAt >= k.read;
    // Hiç çıktı vermemiş terminalin ekranı boştur: okunmaz.
    if (
      u.open &&
      info &&
      u.lastOutputAt > 0 &&
      changed &&
      !k.reading &&
      now - u.lastOutputAt >= CARD_SILENT_MS &&
      now - k.read >= CARD_READ_INTERVAL_MS
    ) {
      const entry = k;
      entry.reading = true;
      const begin = now;
      void readScreen(`ws://127.0.0.1:${info.port}/terminal/${this.serverIdentity(id)}`, {
        [TOKEN_TITLE]: info.anahtar,
      })
        .then((screen) => {
          if (screen === null) return;
          entry.kart = extractQuestionCard(screen);
          entry.ilk = entry.kart ? (entry.ilk ?? new Date(begin).toISOString()) : null;
          entry.read = begin;
        })
        .finally(() => {
          entry.reading = false;
        });
    }
    if (!u.open || changed || !k.kart || !k.ilk) return undefined;
    return { kart: k.kart, time: k.ilk };
  }

  /** Rol → ekranda süren tur (kayıttan durum çıkmadığında). */
  private readonly screenTypes = new Map<
    string,
    { read: number; reading: boolean; suruyor: boolean; ilk: string | null }
  >();

  /**
   * Konuşma kaydından durum çıkmadığı hâlde terminal çıktı veriyorsa ekran okunur: turun gösterge
   * satırı varsa turun ekranda ilk görüldüğü an (ISO), yoksa undefined. Sessiz terminal okunmaz.
   */
  private screenTurn(id: string, u: MemberStatus): string | undefined {
    const now = this.now;
    let k = this.screenTypes.get(id);
    if (!k) this.screenTypes.set(id, (k = { read: 0, reading: false, suruyor: false, ilk: null }));
    if (!u.open || !u.lastOutputAt || now - u.lastOutputAt >= SCREEN_FLOW_MS) {
      k.suruyor = false;
      k.ilk = null;
      return undefined;
    }
    const info = this.bilgi;
    if (info && !k.reading && now - k.read >= SCREEN_READ_INTERVAL_MS) {
      const entry = k;
      entry.reading = true;
      const begin = now;
      void readScreen(`ws://127.0.0.1:${info.port}/terminal/${this.serverIdentity(id)}`, {
        [TOKEN_TITLE]: info.anahtar,
      })
        .then((screen) => {
          if (screen === null) return;
          entry.suruyor = screenRunning(screen);
          entry.ilk = entry.suruyor ? (entry.ilk ?? new Date(begin).toISOString()) : null;
          entry.read = begin;
        })
        .finally(() => {
          entry.reading = false;
        });
    }
    return k.suruyor && k.ilk && now - k.read < SCREEN_VALID_MS ? k.ilk : undefined;
  }

  /**
   * Sunucunun bildirdiği "onay"ın doğrulaması (2026-12-03): terminal ekranı kısa bir bağlantıyla
   * okunur, koordinatörün kendi ayrıştırıcısı gerçek istem çerçevesini bulursa istem döner ve istem
   * kalkana dek tutulur. Sunucu yalnız günlük yenilemede yeni koda geçer; eski sunucu ajanın kendi
   * yazdığı "❯ 1. Yes" metnini de istem sanıyordu. Ekranda istem yoksa undefined (onay sayılmaz;
   * yeni çıktı gelince yeniden bakılır). Ekran hiç okunamadıysa "okunamadi": sunucuya güvenilir.
   */
  private permissionPrompt(
    id: string,
    time: string,
    lastOutput: number,
  ): PermissionPrompt | "okunamadi" | undefined {
    let k = this.permissionScreens.get(id);
    if (k?.time !== time) {
      k = { time: time, deneme: 0, son: 0, reading: false, bos: false, read: 0 };
      this.permissionScreens.set(id, k);
    }
    const info = this.bilgi;
    const now = this.now;
    if (k.prompt) return k.prompt;
    const readFailed = !k.bos && k.deneme >= PERMISSION_READ_ATTEMPT;
    if (k.reading || !info || readFailed) return readFailed ? "okunamadi" : undefined;
    if (k.bos && lastOutput < k.read) return undefined;
    if (now - k.son < PERMISSION_READ_INTERVAL_MS) return undefined;
    const entry = k;
    entry.reading = true;
    entry.son = now;
    void readScreen(`ws://127.0.0.1:${info.port}/terminal/${this.serverIdentity(id)}`, {
      [TOKEN_TITLE]: info.anahtar,
    })
      .then((screen) => {
        if (screen === null) {
          entry.deneme++;
          return;
        }
        const prompt = extractPermissionPrompt(screen);
        if (prompt) entry.prompt = prompt;
        entry.bos = !prompt;
        entry.read = now;
      })
      .finally(() => {
        entry.reading = false;
      });
    return undefined;
  }

  constructor(private readonly d: RemoteTeamDependency) {
    this.isler = new TaskTitles(d.titleQuery ?? null);
  }

  get workspaceRoot(): string {
    return this.d.workspaceRoot;
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  get bagli(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.status !== null;
  }

  /** Bağlı olunan sunucunun bilgisi (testler ve günlük için). */
  get sunucu(): ServerInfo | null {
    return this.bilgi;
  }

  start(): void {
    this.closed = false;
    this.disconnectedStart = this.now;
    this.connect();
  }

  private tryLater(): void {
    if (this.closed || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, RETRY_MS);
  }

  private connect(): void {
    if (this.closed) return;
    const info = readInfo(this.d.stateDir);
    if (!info || !this.alive(info)) {
      this.startIfNeeded();
      this.tryLater();
      return;
    }
    const ws = new WebSocket(`ws://127.0.0.1:${info.port}/kontrol`, {
      headers: { [TOKEN_TITLE]: info.anahtar },
    });
    this.ws = ws;
    ws.on("open", () => {
      this.bilgi = info;
      this.failedAttempt = 0;
      this.stalePid = null;
      this.d.log.info({ pid: info.pid, port: info.port }, "connected to the terminal server");
    });
    ws.on("message", (data) => {
      try {
        const m = withNewKeys(JSON.parse(String(data)), STATUS_WIRE_KEYS) as ServerMessage;
        if (m.t !== "durum") return;
        this.status = m;
        for (const [address, name] of m.adresler) this.adresler.set(address, name);
      } catch {
        // bozuk çerçeve
      }
    });
    const done = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.bilgi) {
        this.d.log.warn({ pid: this.bilgi.pid }, "terminal server connection lost");
        this.disconnectedStart = this.now;
      } else if (++this.failedAttempt >= STALE_ATTEMPT) {
        this.stalePid = info.pid;
      }
      this.bilgi = null;
      this.startIfNeeded();
      this.tryLater();
    };
    ws.on("close", done);
    ws.on("error", () => ws.terminate());
  }

  private startIfNeeded(): void {
    const now = this.now;
    const living = readInfo(this.d.stateDir);
    if (living && this.alive(living)) return;
    if (now - this.disconnectedStart < STARTING_WAIT_MS && !this.nextNew && !this.restartNow)
      return;
    if (now - this.lastStarting < STARTING_INTERVAL_MS) return;
    this.lastStarting = now;
    const fresh = this.nextNew;
    this.nextNew = false;
    this.restartNow = false;
    this.d.log.info({ yeni: fresh }, "starting the terminal server");
    this.d.startServer({ yeni: fresh });
  }

  private alive(info: ServerInfo): boolean {
    return info.pid !== this.stalePid && processAlive(info.pid);
  }

  private gonder(m: CheckMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
    this.ws.send(JSON.stringify(m.t === "gonder" ? { ...m, metin: m.text } : m));
    return true;
  }

  /** `snapshot()`ın kimlik listesi, etkinlik hesaplamadan (sık sorulan ekip listesi için). */
  memberIds(): string[] {
    if (this.status) return this.status.members.map((u) => roleIdentity(u.id));
    return terminalRoleList().map((r) => r.id);
  }

  /**
   * Her rolün durumu. Sunucudan henüz durum gelmediyse roller açık ve meşgul sayılır: kuyruk ve
   * günlük yenileme ekibin hâlini bilmeden iş başlatmasın.
   */
  snapshot(): MemberStatus[] {
    // Eski kodla açık sunucu (günlük yenilemeye dek) eski uzman adlarını taşır: yeni kimliklerle görünür.
    if (this.status)
      return this.status.members.map((u) => {
        const id = roleIdentity(u.id);
        const refresh = mergeRefresh(u.yenileme, this.manualRefresh.get(id));
        // Sunucunun (belki eski biçimli) adımları, eylemi ve çalışıyor bilgisi yerine koordinatörün
        // konuşma kaydından hesapladıkları. Sunucudan yalnız ekranla görülen izin istemi alınır.
        const member: MemberStatus = { ...u, id, ...(refresh ? { yenileme: refresh } : {}) };
        delete member.steps;
        delete member.task;
        delete member.action;
        delete member.turnStartedAt;
        delete member.todo;
        // Sunucunun "onay"ı ancak koordinatörün kendi ekran okuması istemi bulunca kabul edilir.
        const serverApproval = u.open && u.action?.kind === "onay" ? u.action.time : null;
        const read = serverApproval
          ? this.permissionPrompt(id, serverApproval, u.lastOutputAt)
          : undefined;
        if (!serverApproval) this.permissionScreens.delete(id);
        const fromServer = u.action?.pending?.kind === "izin" ? u.action.pending : undefined;
        const prompt = read === "okunamadi" ? fromServer : read;
        const approvalTime = read ? serverApproval : null;
        const activity = this.memberActivity(id, u.open, approvalTime, refresh);
        const {
          steps: steps,
          turnStartedAt: headTurn,
          helpers: helper,
          fableHelpers: fableHelpers,
          model,
          todo: todo,
        } = activity;
        let action = activity.action;
        // Kayıt henüz yazılmadı ama ekranda tur sürüyor (yeni oturumun ilk mesajı): boş değil.
        if (!action && !approvalTime) {
          const first = this.screenTurn(id, u);
          if (first) action = { kind: "dusunuyor", time: first };
        } else this.screenTypes.delete(id);
        // Takılı izin istemi: ne istendiği, doğrulayan ekran okumasından.
        if (action?.kind === "onay" && approvalTime && !action.pending && prompt)
          action = { ...action, pending: prompt };
        // Soru kartı ekranda: "cevap" (Cevabınızı bekliyor), ayrıntısıyla. İzin istemi önce gelir.
        // Yeni sunucu kartı ekrandan kendisi bulur (anında); eski sunucuda koordinatör ekranı okur.
        if (action?.kind !== "onay") {
          const b = u.action?.kind === "cevap" ? u.action.pending : undefined;
          const sk =
            b?.kind === "ekran-anket"
              ? { kart: b, time: u.action!.time }
              : this.questionCard(id, u);
          // Yönlendirme (koordinatöre) sunucunun eyleminden; eski sunucuda bilinmez, kullanıcıya gider.
          const route = u.action?.routedTo;
          if (sk)
            action = {
              kind: "cevap",
              time: sk.time,
              pending: sk.kart,
              ...(route ? { routedTo: route } : {}),
            };
        }
        const task = this.isler.is(id);
        const busy = action !== undefined && !PENDING.has(action.kind);
        const waiting = this.d.waiting?.({
          id,
          open: u.open,
          busy,
          ...(action ? { action: action } : {}),
          ...(headTurn ? { turnStartedAt: headTurn } : {}),
        });
        const delivered = this.d.delivered?.(id);
        return {
          ...member,
          busy,
          ...(waiting ? { waiting } : {}),
          ...(delivered ? { delivered } : {}),
          ...(action ? { action: action } : {}),
          ...(steps.length ? { steps: steps } : {}),
          ...(task ? { task: task } : {}),
          ...(headTurn ? { turnStartedAt: headTurn } : {}),
          ...(todo ? { todo: todo } : {}),
          helpers: helper,
          fableHelpers: fableHelpers,
          model,
        };
      });
    return terminalRoleList().map((r) => ({ id: r.id, open: true, lastOutputAt: 0, busy: true }));
  }

  /**
   * Rolün son adımları ve anlık eylemi (konuşma kaydından); oturum dosyası çıktığı an bulunur.
   * Terminal sunucusu yalnız günlük yenilemede yeni koda geçer; hesap burada olunca her canlı
   * güncellemede yenilenir (2026-10-19: eski sunucu ekip mesajıyla başlayan turu görmüyordu).
   */
  private memberActivity(
    id: string,
    open: boolean,
    approvalTime: string | null,
    refresh?: TeamRefresh,
  ): {
    steps: TeamStep[];
    action?: TeamAction;
    turnStartedAt?: string;
    helpers: number;
    fableHelpers: number;
    model: string;
    todo?: TeamTodo;
  } {
    const now = this.now;
    // Kayıt henüz model yazmadıysa (yeni oturum) terminalin açıldığı model (roller.json).
    // Ekipten çıkmakta olan çalışan da (listede yok) kendi modeliyle görünür.
    const role = isWorkerId(id) ? workerRole(id) : undefined;
    const openingModel = role ? currentRole(this.d.stateDir, role).model : "";
    let event = this.eventRecords.get(id);
    if (!event)
      this.eventRecords.set(id, (event = new EventRecord(eventFile(this.d.stateDir, id))));
    const events = event.oku();
    const sid = this.sessionOf(id);
    if (!sid) {
      const refreshing = open && hookStatus(events, undefined, null, refresh, now).yenileniyor;
      return {
        steps: [],
        helpers: 0,
        fableHelpers: 0,
        model: openingModel,
        ...(refreshing
          ? { action: { kind: "yenileniyor", time: new Date(now).toISOString() } }
          : approvalTime && open
            ? { action: { kind: "onay", time: approvalTime } }
            : {}),
      };
    }
    let k = this.stepSources.get(id);
    if (k?.sid !== sid) {
      const finder = new SessionFileFinder(this.d.workspaceRoot, this.d.projectsFolder);
      k = { sid, finder: finder, queue: new JsonlQueue() };
      this.stepSources.set(id, k);
    }
    const path = k.finder.yol(sid, now);
    const summary = k.queue.oku(path);
    this.isler.see(id, summary?.sonIstem);
    for (const [address, name] of summary?.adresler ?? []) this.adresler.set(address, name);
    const hook = hookStatus(events, sid, summary, refresh, now, (id) =>
      this.modeller.isFable(path, id),
    );
    const raw = memberAction(summary, { open: open, approvalTime: approvalTime, ...hook }, now);
    const action = raw?.recipient ? { ...raw, recipient: this.getName(raw.recipient) } : raw;
    const headTurn = turnStart(summary, raw);
    const todo = todoSummary(summary);
    return {
      helpers: open ? hook.helpers : 0,
      fableHelpers: open ? hook.fableHelpers : 0,
      model: summary?.model ?? openingModel,
      steps: memberSteps(summary, open, now),
      ...(action ? { action: action } : {}),
      ...(headTurn ? { turnStartedAt: headTurn } : {}),
      ...(todo ? { todo: todo } : {}),
    };
  }

  /** Rolün sunucudaki adı: sunucu yeni kimliği tanımıyorsa ona eşlenen eski uzman adı. */
  private serverIdentity(id: string): string {
    const memberEntries = this.status?.members ?? [];
    if (memberEntries.some((u) => u.id === id)) return id;
    return memberEntries.find((u) => roleIdentity(u.id) === id)?.id ?? id;
  }

  /** Terminallerin son SendMessage'ları (zaman süzgecini sunucu uygular). */
  messages(_now?: number): TeamMessage[] {
    return this.status?.messages ?? [];
  }

  recentlyActive(now = this.now): boolean {
    return this.snapshot().some((u) => u.busy || now - u.lastOutputAt < ACTIVE_WINDOW_MS);
  }

  /** Özetlenmeyi bekleyen boştaki oturum var mı (o süre uyku engellenir; oturum-temizleme.ts). */
  cleanupWaiting(): boolean {
    return (this.status?.temizlikBekleyen?.length ?? 0) > 0;
  }

  submit(id: string, text: string): boolean {
    const identity = roleIdentity(id); // eski uzman adı → yeni çalışan
    const member = this.status && this.snapshot().find((u) => u.id === identity);
    if (!member?.open) return false;
    return this.gonder({ t: "gonder", id: this.serverIdentity(identity), text: text });
  }

  /**
   * Bir üyenin oturumunu yeni oturumla açar (iş değişimi; is-degisimi.ts). Rolün penceresinden gider:
   * eski kodla açık sunucu da tanır; kaynağı tanımasa bile yerel kayıt "kullanıcı" sayılmasını önler.
   */
  newSession(id: string): Promise<boolean> {
    const identity = roleIdentity(id);
    const info = this.bilgi;
    if (!info || !this.snapshot().find((u) => u.id === identity)?.open)
      return Promise.resolve(false);
    this.manualRefresh.set(identity, { time: this.now, kaynak: "is_degisimi" });
    return new Promise<boolean>((resolve) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${info.port}/terminal/${this.serverIdentity(identity)}`,
        {
          headers: { [TOKEN_TITLE]: info.anahtar },
        },
      );
      const time = setTimeout(() => {
        ws.terminate();
        resolve(false);
      }, 5_000);
      ws.on("open", () => {
        ws.send(JSON.stringify({ t: "yeni", kaynak: "is_degisimi" }), () => {
          clearTimeout(time);
          // ileti işlensin diye kısa bekleyip kapat
          setTimeout(() => {
            ws.close();
            resolve(true);
          }, 300);
        });
      });
      ws.on("error", () => {
        clearTimeout(time);
        resolve(false);
      });
    });
  }

  /**
   * Günlük yenileme: terminaller yeni oturumla açılır. Sunucunun kodu eskidiyse sunucu kapatılır ve
   * yeni kodla, yeni oturumlarla yeniden başlatılır (o saatte oturumlar zaten yenilenir).
   */
  yenileHepsi(): void {
    const commit = this.status?.commit ?? null;
    if (this.sunucuEskiMi()) {
      this.d.log.info({ commit }, "terminal server code is stale: restarting with new code");
      this.nextNew = true;
      this.lastStarting = 0;
      this.gonder({ t: "kapat" });
      return;
    }
    this.gonder({ t: "yenileHepsi" });
  }

  /** Bağlı sunucu eski kodla mı çalışıyor (sunucu kodu ya da okuduğu dosyalar değişti, klasör taşındı)? */
  sunucuEskiMi(): boolean {
    if (!this.bagli) return false;
    return this.d.isServerOld?.(this.status?.commit ?? null, this.bilgi?.depo) ?? false;
  }

  /**
   * Eski kodlu sunucuyu kapatır; yenisi hemen, kayıtlı oturumlar sürdürülerek açılır
   * (terminal-server-health.ts ekip boşken çağırır). Bağlı değilse false.
   */
  sunucuyuYenile(): boolean {
    if (!this.bagli) return false;
    this.restartNow = true;
    this.lastStarting = 0;
    return this.gonder({ t: "kapat" });
  }

  /** Sunucuya bağlı olmadan geçen süre (bağlıyken ya da durdurulmuşken 0). */
  kopukMs(now: number = this.now): number {
    if (this.closed || this.bagli) return 0;
    return now - this.disconnectedStart;
  }

  getName(recipient: string): string {
    return this.adresler.get(recipient) ?? recipient;
  }

  /** Arayüzün terminal penceresini sunucudaki role aktarır. */
  bindTerminal = (id: string, client: WebSocket): boolean => {
    // Ekipte olmayan geçerli kimlik de aktarılır: sunucu "kapalı" der (çıkmakta olan rol açık kalır).
    if (!isWorkerId(id)) return false;
    const info = this.bilgi;
    if (!info) {
      // Sunucu henüz yok: pencere kopuk görünür ve 2 sn sonra yeniden dener.
      client.close(1013, "terminal server not ready");
      return true;
    }
    const upper = new WebSocket(`ws://127.0.0.1:${info.port}/terminal/${this.serverIdentity(id)}`, {
      headers: { [TOKEN_TITLE]: info.anahtar },
    });
    const pending: string[] = [];
    client.on("message", (data) => {
      const s = String(data);
      if (isManualRefresh(s))
        this.manualRefresh.set(roleIdentity(id), {
          time: this.d.now?.() ?? Date.now(),
          kaynak: "kullanici",
        });
      if (upper.readyState === WebSocket.OPEN) upper.send(s);
      else pending.push(s);
    });
    upper.on("open", () => {
      for (const s of pending.splice(0)) upper.send(s);
    });
    upper.on("message", (data) => {
      if (client.readyState === WebSocket.OPEN) client.send(String(data));
    });
    upper.on("close", (code) => {
      // Eski kodlu sunucu yeni eklenen rolü tanımaz (4404): yol "kapalı" yanıtı verir, pencere yeniden dener.
      if (code === 4404 && client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify(RETIRED_FRAME));
        client.close(1013, "role is not in the team");
      } else client.close();
    });
    upper.on("error", () => upper.terminate());
    client.on("close", () => upper.close());
    return true;
  };

  sessionOf(id: string): string | undefined {
    // Her durum turunda üye başına sorulur: dosya değişmedikçe ayrıştırılmış önbellekten.
    try {
      return readJsonCached<Record<string, string>>(this.sessionsPath())[id];
    } catch {
      return undefined;
    }
  }

  private readonly sessionsPath = memoFor(() => stateFile(this.d.stateDir, SESSIONS_FILE));

  saveSession(id: string, sessionId: string): void {
    saveSession(this.d.stateDir, id, sessionId);
  }

  writeRoleFiles(role: TeamRole): { prompt: string; settings: string } {
    return writeRoleFiles(this.d.stateDir, role);
  }

  /** Bağlantıyı kapatır; terminal sunucusu ve terminaller çalışmaya devam eder. */
  stop(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}

/**
 * Terminal sunucusunu koordinatörün süreç ağacının dışında ve penceresiz başlatır (detached-process.ts).
 * Tek süreç: `node --import tsx` (tsx'in kendi başlatıcısı iç node'u ayrıca açardı). Konsolu yoktur;
 * günlük LOG_DIR/terminal-server.log (pino), çökme çıktısı LOG_DIR/terminal-server.output.log.
 */
export function terminalServerStarter(
  root: string = repoRoot,
  env: NodeJS.ProcessEnv = process.env,
): (option: { yeni: boolean }) => void {
  return ({ yeni: fresh }) => {
    const logDir = env.LOG_DIR || join(root, "logs");
    startSeparate(
      process.execPath,
      [
        "--import",
        "tsx",
        join(root, "apps", "coordinator", "src", "terminals.ts"),
        ...(fresh ? ["--yeni"] : []),
      ],
      {
        cwd: join(root, "apps", "coordinator"),
        env,
        cikti: logFile(logDir, "terminal-sunucusu.cikti.log"),
        konsolsuz: true,
      },
    );
  };
}

/** Arayüz penceresinden gelen kaynaksız `yeni` (yeni konuşma düğmesi) iletisi mi? */
function isManualRefresh(s: string): boolean {
  if (!s.includes('"yeni"')) return false;
  try {
    const m = JSON.parse(s) as { t?: unknown; kaynak?: unknown };
    return m.t === "yeni" && m.kaynak === undefined;
  } catch {
    return false;
  }
}
