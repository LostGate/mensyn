// Koordinatör rolü: PTY terminali yerine Agent SDK oturumu (streaming input). Mesajlar sohbet öğesine
// çevrilip DB'ye yazılır ve /sohbet dinleyicilerine yayınlanır. Oturum kimliği oturumlar.json'da; süreç
// düşerse aynı oturumla (`resume`) yeniden başlar, sürdürülemiyorsa yenisini açar.
// İzin: auto modun sorduğu araç çağrıları sohbete izin kartı olarak düşer, cevap beklenir.
// Proje oturumu (2026-10-09): `proje` verilirse oturum o projeye özeldir: ayrı oturum kaydı
// (koordinator@<slug>), ayrı oturum adı (koordinator-<slug>; uzman yanıtı buraya döner), ayrı sohbet
// geçmişi ve sistem istemine yalnız o projenin hafızası (KoordinatorYoneticisi verir).
import { randomUUID } from "node:crypto";
import {
  getSessionMessages,
  query as sdkQuery,
  type CanUseTool,
  type HookCallback,
  type PermissionResult,
  type Query,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  closeOpenChatItems,
  chatItem,
  chatLinesLaterRemove,
  upsertChatItem,
  type Db,
  readSetting,
  writeSetting,
} from "@workspace/db";
import {
  CHAT_PAGE_MESSAGE,
  questionsExtract,
  CHAT_TODO_LEGACY_KEYS,
  withNewKeys,
  type ChatSettings,
  type ChatContext,
  type ChatFile,
  type ChatAttachment,
  type ChatPermission,
  type ChatMode,
  type ChatCommand,
  type ChatModel,
  type ChatItem,
  type ChatServerMessage,
  type ChatTodo,
  type TeamRole,
  envValue,
  COORDINATOR_TODOS_KEY_PREFIX,
  COORDINATOR_SETTING_KEY_PREFIX,
  COORDINATOR_OPTIONS_KEY,
  COORDINATOR_PENDING_KEY_PREFIX,
} from "@workspace/shared";
import type { TeamAction, TeamMessage } from "@workspace/db";
import type { Logger } from "../logger";
import { toolAction, sessionName } from "./activity";
import { ChatConverter, toolSummary, type ChatEvent } from "./chat-converter";
import { agentEnv, sdkClaudeExecutable, rolePrompt } from "./terminals";
import { claudeBackend } from "../claude/backend";
import { claudeExitExpected } from "../claude/expected-exit";
import { cliQuery } from "../claude/cli-query";
import {
  NOTIFY_PREFIX,
  CLOSE_MARKER,
  voiceNotificationNote,
  SILENT_MARKER,
  extractNotifications,
  deleteCloseMark,
  isSilentAnswer,
  deleteSilentMark,
  maySilent,
} from "../voice/sentence";
import { applyTool } from "./todos";
import { RESULT_TOOL, resultServer } from "./result-tool";
import { oldPage, lastWindow } from "./chat-archive";
import { FileFinder } from "./file-search";
import {
  address,
  resolveReplyLanguage,
  replyLanguageLine,
  type ReplyLanguage,
} from "@workspace/shared";
import { uiLanguage } from "../ui-language";
import { teamPermissionMode } from "@workspace/shared/safe-defaults";
import { parsePendingCoordinator, type PendingCoordinator } from "./pending-coordinator";
import { clockText, nextTeamLine } from "./team-line";

type QuestionItem = Extract<ChatItem, { kind: "soru" }>;

/** Yapılacaklar listesinin kaydı (settings): oturum sürdürülünce liste geri gelir. */
const TODO_KEY = COORDINATOR_TODOS_KEY_PREFIX;

/** Yazı kutusundaki "Derin düşün" anahtarı (settings): oturum yeniden açılınca da geçerli. */
const SETTING_KEY = COORDINATOR_SETTING_KEY_PREFIX;
/**
 * Koordinatörün izin kipi yalnız .env'den (Yöneticinin kurulumunda auto); sohbette kayıtlı eski kip
 * seçimi yok sayılır. Yeni kurulumun güvenli varsayılanı ("default") korunur.
 */
const coordinatorMode = (): ChatMode => teamPermissionMode();
/** Düşünme seviyesi açıkça verilir: kullanıcı settings.json'daki effortLevel geçmez. */
export const coordinatorEffort = (deepThink: boolean): "high" | "medium" =>
  deepThink ? "high" : "medium";
/** Son okunan model ve komut listesi: oturum henüz açılmamışken de seçiciler dolu gelsin. */
const OPTION_KEY = COORDINATOR_OPTIONS_KEY;

/**
 * Açıldıktan hemen sonra düşen `resume` bozuk sayılır, yeni oturum açılır. Süre tek başına yetmez:
 * yeniden başlatmada dokuz oturum birden açılırken bozuk `resume` 10–40 sn'de düşüyordu ve 05:57–06:07
 * (2026-12-11) her biri ~22 kez aynı oturumla yeniden açıldı. Başlatma isteği (initialize) hiç
 * cevaplanmadan düşen `resume` da süresine bakılmadan bozuk sayılır.
 */
const QUICK_EXIT_MS = 8000;
const RESTART_DELAY_MS = 5000;
/**
 * Aynı oturum art arda bu kadar kez (pencere içinde) başlamadan düşerse yeniden denenmez: Genel'e
 * haber verilir (2026-12-11 18:00: kayıtsız oturum kimliğiyle `--resume` her ~35 sn döngüye girdi).
 */
const GIVE_UP_FAILURES = 3;
const GIVE_UP_WINDOW_MS = 5 * 60_000;
const STDERR_KEEP = 2000;

/** İlk turu bile tamamlamadan biten sonuç (ör. "No conversation found with session ID"). */
function emptyFailure(msg: unknown): boolean {
  const m = msg as { type?: string; is_error?: boolean; num_turns?: number };
  return m.type === "result" && m.is_error === true && (m.num_turns ?? 0) === 0;
}
const PERMISSION_DETAIL_MAX = 4000;

/** Oturum kaydı ve rol dosyaları (TeamTerminals bunları sağlar). */
export interface SessionRepo {
  readonly workspaceRoot: string;
  sessionOf(id: string): string | undefined;
  saveSession(id: string, sessionId: string): void;
  writeRoleFiles(role: TeamRole): { prompt: string; settings: string };
}

export interface CoordinatorDependency {
  role: TeamRole;
  db: Db;
  log: Logger;
  repo: SessionRepo;
  /** Göreli ek yolunu (veri/yuklemeler) mutlak yola çevirir; dışarı çıkan yolda null. */
  extraPath: (relative: string) => string | null;
  /** Proje oturumu: slug, ad, renk. Yoksa genel oturum. */
  project?: { slug: string; ad: string; renk: string | null };
  /** Her açılışta sistem istemine eklenen bağlam (proje hafızası, sohbet özeti, proje listesi). */
  baglamMetni?: () => string;
  /**
   * Sohbet penceresinin kaynağı: arşiv dosyası ve son sohbet özeti (KoordinatorYoneticisi verir). Yoksa
   * arşiv ve özet yok sayılır.
   */
  chatSource?: () => { arsiv: string; ozet: string | null; ozetZamani: string | null };
  /** Bu oturuma ekipten mesaj düşünce (genel oturum: projeye etiketli cevabı proje oturumuna iletir). */
  teamArrived?: (item: Extract<ChatItem, { kind: "ekip" }>) => void;
  /** Direktör mesajına gizli eklenen bağlam (farkındalık: biriken ekip olayları); tüketilir. */
  extraContext?: (project: string | null) => string | null;
  /** Canlı ekip satırının gövdesi (team-line.ts); durum yoksa null. Verilmezse satır eklenmez. */
  teamLine?: () => string | null;
  /**
   * Çalışana SendMessage gitmeden önce (iş değişimi: gerekiyorsa devir notu + yeni oturum; is-degisimi.ts).
   * Koordinatöre eklenecek bilgi metnini döner. `kimden`: bu oturumun SendMessage adı (iş sahibi).
   */
  taskChange?: (to: string, message: string, sender: string) => Promise<string | null>;
  /**
   * Çalışana SendMessage gitmeden önce sahiplik denetimi (is-degisimi.ts engel): çalışan başka
   * koordinatörün süren işindeyse gerekçe döner, SendMessage durdurulur.
   */
  taskBlocker?: (to: string, message: string, sender: string) => string | null;
  /**
   * Koordinatöre giden SendMessage gitmeden önce (koordinator-yonlendirme.ts): başka bir koordinatöre
   * yazılmışsa sistem içinden iletir ve modele gösterilecek nedeni döner (SendMessage durdurulur);
   * koordinatöre değilse null.
   */
  forwardCoordinator?: (to: string, message: string, sender: string) => string | null;
  /** Oturum yeniden denemeyi bıraktığında Genel koordinatöre sistem bildirimi gider (proje oturumları). */
  notifyGeneral?: (text: string) => void;
  query?: typeof sdkQuery;
  /**
   * Oturum dökümündeki mesaj zinciri (eskiden yeniye); mesaj düzenlemede geri sarma noktasını bulur.
   * Verilmezse SDK'nın `getSessionMessages`'ı kullanılır.
   */
  sessionMessages?: (session: string) => Promise<{ uuid: string }[]>;
  now?: () => number;
}

/**
 * Başka koordinatörden gelen mesaj, oturum sesli moddayken en çok bu kadar bekletilir; sonra ilk boş
 * anda sessiz teslim edilir (sesli konuşma bölünmez, iş de saatlerce beklemez).
 */
export const COORDINATOR_HOLDING_MS = 10 * 60_000;

/**
 * Tur bitimine bekletilen giriş: başka koordinatörün mesajı (sesli modda da bekler), sistem bildirimi
 * ya da Genel'e düşmüş ekip cevabının kopyası (yalnız süren tur bitene dek bekler).
 */
const PENDING_KEY = COORDINATOR_PENDING_KEY_PREFIX;

/** İş değişimi sıfırlaması devir notu + yeni oturum bekler; SDK kancası bu süreye kadar bekletir. */
const TASK_CHANGE_HOOK_SEC = 240;

/** SDK'ya verilen kullanıcı mesajı akışı: oturum yaşadıkça açık kalır. */
class InputQueue implements AsyncIterable<SDKUserMessage> {
  private readonly bekleyen: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private bitti = false;

  push(m: SDKUserMessage): void {
    this.bekleyen.push(m);
    this.wake?.();
  }

  end(): void {
    this.bitti = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    for (;;) {
      const m = this.bekleyen.shift();
      if (m) {
        yield m;
        continue;
      }
      if (this.bitti) return;
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }
}

interface PendingPermission {
  izin: ChatPermission;
  input: Record<string, unknown>;
  /** İsteğin geldiği an (ISO). */
  zaman: string;
  answer: (r: PermissionResult) => void;
}

interface PendingQuestion {
  oge: QuestionItem;
  input: Record<string, unknown>;
  answer: (r: PermissionResult) => void;
}

type AssistantItem = Extract<ChatItem, { kind: "asistan" }>;

export class CoordinatorSession {
  private q: Query | null = null;
  private input: InputQueue | null = null;
  private converter = new ChatConverter();
  private readonly listeners = new Set<(m: ChatServerMessage) => void>();
  private readonly izinler = new Map<string, PendingPermission>();
  private readonly sorular = new Map<string, PendingQuestion>();
  private yapilacaklar: ChatTodo[] = [];
  /** Akışı süren asistan öğeleri (yeni bağlanan pencereye yarım metin de gitsin). */
  private readonly flowing = new Map<string, ChatItem>();
  private restart: ReturnType<typeof setTimeout> | null = null;
  /** Başlatma isteği cevaplanan son sorgu (oturum seçenekleri okundu). */
  private initializedQuery: Query | null = null;
  /** Bu sorgu hiç tur çalıştırmadan hata sonucu verdi (kayıtsız oturum vb.). */
  private emptyFailureQuery: Query | null = null;
  private stderrTail = "";
  /** Sonraki açılış sürdürmez, yeni oturum açar (bozuk `resume` bir daha denenmesin). */
  private forceFresh = false;
  private failureTimes: number[] = [];
  private durdu = false;
  private closeRequested = false;
  /**
   * Sessiz işaretine dönüşebilecek akan asistan öğeleri ([[sesli-sessiz]]): metin işaretten
   * ayrılana dek sohbete yayımlanmaz, kaydedilmez; yalnız işaretse hiç görünmez.
   */
  private readonly held = new Map<string, { ilk: AssistantItem; ek: string }>();
  /** Tutulan öğe bırakılırken süzgeç atlanır. */
  private releasing = false;
  private readonly silentListeners = new Set<() => void>();
  /** Sesli bildirim dinleyicileri ([[sesli-bildir: …]]; açık sesli mod bağlantıları). */
  private readonly notificationListeners = new Set<(text: string) => void>();
  /** Bildirimi yayımlanmış öğeler (aynı öğe yeniden gelirse ikinci kez okunmasın). */
  private readonly notified = new Set<string>();
  /** Açık sesli mod bağlantısı sayısı (bu sohbetin). */
  private voiceOpen = 0;
  /** Son kullanıcı mesajının dili: kısa/belirsiz mesajda cevap dili buna göre. */
  private lastLanguage: ReplyLanguage | null = null;
  /** Bu oturuma en son giden ekip satırı gövdesi (aynıysa "değişmedi"); her açılışta sıfırlanır. */
  private lastTeamLine: string | null = null;
  /**
   * Başka koordinatörden gelen, oturum meşgul/sesliyken bekletilen mesajlar (koordinatorMesaji).
   * Veritabanında da durur: servis yeniden başlarsa "teslim edildi" denen mesaj kaybolmaz.
   */
  private pendingCache: PendingCoordinator[] | null = null;
  private yenileniyor = false;
  private holdingTimer: ReturnType<typeof setTimeout> | null = null;

  /** Güncel Claude oturumu (kullanıcı öğelerine yazılır; düzenleme yalnız bu oturumda). */
  private sessionIdentity: string | null = null;
  /** Oturumun sunduğu modeller ve komutlar (açılışta SDK'dan okunur). */
  private modeller: ChatModel[] = [];
  private komutlar: ChatCommand[] = [];
  private fileFinder: FileFinder | null = null;
  /** Durdur düğmesine basıldı: turun "tamamlanamadı" sonucu hata sayılmaz. */
  private stopRequested = false;
  /** Geri sarma sürerken ikinci istek alınmaz. */
  private wrapping = false;

  calisiyor = false;
  eylem: string | undefined;
  /** Son SDK mesajı zamanı (ms; ekip durumu ve kuyruk için). */
  lastActivityAt = 0;
  /** Son araç çağrısından çıkarılan iş (ekip atölyesi). */
  private actionAn: TeamAction | undefined;
  private readonly sent: TeamMessage[] = [];

  /** Son asistan turunun bağlam büyüklüğü (token; özetleme eşiği için). */
  baglamToken = 0;

  constructor(private readonly d: CoordinatorDependency) {}

  /** Projenin slug'ı (genel oturumda null). */
  get project(): string | null {
    return this.d.project?.slug ?? null;
  }

  /** Oturum kaydı anahtarı: genel "koordinator", proje "koordinator@<slug>". */
  get anahtar(): string {
    return this.d.project ? `${this.d.role.id}@${this.d.project.slug}` : this.d.role.id;
  }

  /** Claude Code oturum adı (ekip bu adla yanıtlar): genel "koordinator", proje "koordinator-<slug>". */
  get sessionName(): string {
    return this.d.project ? `${this.d.role.id}-${this.d.project.slug}` : this.d.role.id;
  }

  get baglam(): ChatContext {
    const p = this.d.project;
    return p
      ? { project: p.slug, name: p.ad, color: p.renk }
      : { project: null, name: "Genel", color: null };
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  get open(): boolean {
    return this.q !== null;
  }

  /** `sarNokta`: sürdürülen oturum bu zincir kaydına kadar yüklenir (mesaj düzenleme). */
  start(fresh = false, wrapDot?: string): void {
    if (this.q || this.durdu) return;
    const { role, repo: repo, log } = this.d;
    const saved = repo.sessionOf(this.anahtar);
    const resume = !fresh && !this.forceFresh && saved ? saved : undefined;
    this.forceFresh = false;
    this.stderrTail = "";
    const sessionId = resume ? undefined : randomUUID();
    if (sessionId) repo.saveSession(this.anahtar, sessionId);
    this.sessionIdentity = resume ?? sessionId ?? null;
    this.lastTeamLine = null;
    const setting = this.readSetting();
    const files = repo.writeRoleFiles(role);
    // Yarıda kalmış yanıtlar (önceki süreç) kapatılır.
    closeOpenChatItems(this.d.db, this.project);
    // Yeni oturumda görev kimlikleri baştan başlar: eski liste atılır.
    this.yapilacaklar = resume ? this.readTodo() : [];
    if (!resume) this.writeTodo([]);
    this.baglamToken = 0;
    this.flowing.clear();
    this.held.clear();
    this.converter = new ChatConverter();

    const input = new InputQueue();
    this.input = input;
    // Arka uç bayrağı: "cli" kurulu claude sürecini aynı sorgu yüzüyle açar.
    const openQuery =
      this.d.query ??
      (claudeBackend("coordinator") === "cli" ? (cliQuery as typeof sdkQuery) : sdkQuery);
    const q = openQuery({
      prompt: input,
      options: {
        // Koordinatör her zaman rolün modelinde (Opus 5.5); eski kayıtlı model seçimi yok sayılır.
        model: role.model,
        cwd: repo.workspaceRoot,
        systemPrompt: {
          type: "preset",
          preset: "claude_code",
          append: [rolePrompt(role), this.d.baglamMetni?.()].filter(Boolean).join("\n\n"),
        },
        permissionMode: coordinatorMode(),
        pathToClaudeCodeExecutable: sdkClaudeExecutable(),
        // SDK oturumunda yapılacaklar araçları (TaskCreate/TaskUpdate) varsayılan kapalı.
        env: { ...agentEnv(role.id), CLAUDE_CODE_ENABLE_TODO_TOOLS: "1" },
        includePartialMessages: true,
        // Düşünme özeti sohbette "N sn düşündü" bloğu olarak görünür (omitted'da metin boş gelir).
        thinking: { type: "adaptive", display: "summarized" },
        // Yazılı ve sesli turda aynı: "Derin düşün" açıkken high, kapalıyken medium.
        effort: coordinatorEffort(setting.deepThink),
        canUseTool: this.permissionRequest,
        // Sonuç kartı aracı: iş bitince sohbete kart + masaüstü bildirimi (izin sormadan).
        mcpServers: {
          workspace: resultServer({
            workspaceRoot: repo.workspaceRoot,
            goster: (item) => this.process({ k: "oge", oge: item }),
            kimlik: () => ({ id: randomUUID(), zaman: new Date(this.now).toISOString() }),
          }),
        },
        allowedTools: [RESULT_TOOL],
        ...(this.d.taskChange || this.d.forwardCoordinator
          ? {
              hooks: {
                PreToolUse: [
                  {
                    matcher: "SendMessage",
                    hooks: [this.messageBefore],
                    timeout: TASK_CHANGE_HOOK_SEC,
                  },
                ],
              },
            }
          : {}),
        ...(resume ? { resume } : sessionId ? { sessionId } : {}),
        ...(resume && wrapDot ? { resumeSessionAt: wrapDot } : {}),
        // `options.name` bu SDK'da CLI'ye geçmiyor; ekip bu adla mesaj atıyor.
        extraArgs: {
          // Ayrı deneme yığını canlı koordinatörle aynı adı almasın (terminals.ts claudeArgs).
          name: `${envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? ""}${this.sessionName}`,
          settings: files.settings,
          "strict-mcp-config": null,
          // Ekipten gelen mesajlar ancak kullanıcı mesajları geri yansıtılınca akışta görünür.
          "replay-user-messages": null,
        },
        stderr: (data: string) => {
          this.stderrTail = (this.stderrTail + data).slice(-STDERR_KEEP);
          log.debug({ role: role.id, stderr: data.trim() }, "sdk stderr");
        },
      },
    });
    this.q = q;
    log.info(
      { role: role.id, proje: this.project, resume: Boolean(resume) },
      "coordinator session opened",
    );
    void this.consume(q, this.now, Boolean(resume));
    void this.loadOptions(q);
    // Servis yeniden başladıysa önceki süreçte bekletilen koordinatör mesajları teslim edilir.
    if (this.pendingCoordinatorMessages.length) queueMicrotask(() => this.submitPending());
  }

  private async consume(q: Query, startedAt: number, resumed: boolean): Promise<void> {
    let error: unknown;
    try {
      for await (const msg of q) {
        // Akıştan mesaj geldiyse süreç başlamıştır (seçenek okuması başka sebeple düşmüş olabilir);
        // tur çalıştırmadan gelen hata sonucu (kayıtsız oturum) başlamış sayılmaz.
        if (emptyFailure(msg)) this.emptyFailureQuery = q;
        else {
          this.initializedQuery = q;
          this.failureTimes = [];
        }
        this.lastActivityAt = this.now;
        this.measureContext(msg);
        this.measureModel(msg);
        const result = (msg as { type?: string }).type === "result";
        for (const event of this.converter.convert(msg)) {
          // Kullanıcı durdurduysa "tamamlanamadı" hatası yerine sessiz "Durduruldu" satırı.
          if (result && this.stopRequested && event.k === "oge" && event.oge.kind === "sistem")
            this.process({ ...event, oge: { ...event.oge, text: "Stopped.", silent: true } });
          else this.process(event);
        }
        if (result) this.stopRequested = false;
      }
    } catch (err) {
      error = err;
    }
    if (this.q !== q) return;
    this.q = null;
    this.input?.end();
    this.input = null;
    this.writeStatus(false);
    for (const b of [...this.izinler.values()]) {
      b.answer({ behavior: "deny", message: "Session closed." });
      this.yayinla({ t: "izin", permission: { ...b.izin, status: "ret" } });
    }
    for (const b of [...this.sorular.values()]) this.closeQuestion(b, "iptal", "Session closed.");
    const { log, role } = this.d;
    // Güncelleme/kapanışta süreçleri biz kapatırız: beklenen kapanış uyarı değil bilgidir.
    if (claudeExitExpected(this.now))
      log.info(
        { role: role.id, proje: this.project, beklenen: true },
        "coordinator session closed",
      );
    else log.warn({ role: role.id, proje: this.project, err: error }, "coordinator session closed");
    if (this.durdu) return;
    const quick = this.now - startedAt < QUICK_EXIT_MS;
    const noConversation = /No conversation found/i.test(this.stderrTail);
    const initialized = this.initializedQuery === q && this.emptyFailureQuery !== q;
    const failedStart = quick || !initialized || noConversation;
    const broken = resumed && failedStart;
    if (failedStart)
      log.warn(
        {
          role: role.id,
          proje: this.project,
          quick,
          initialized,
          resumed,
          stderr: this.stderrTail.trim() || undefined,
        },
        broken
          ? "resumed coordinator session died before starting; opening a new session"
          : "coordinator session died before starting",
      );
    if (broken) this.forceFresh = true;
    if (failedStart) {
      this.failureTimes = [...this.failureTimes, this.now].filter(
        (t) => this.now - t < GIVE_UP_WINDOW_MS,
      );
      if (this.failureTimes.length >= GIVE_UP_FAILURES) {
        this.giveUp(this.failureTimes.length);
        return;
      }
    }
    this.systemNote("Coordinator session closed; restarting.", true);
    this.restart = setTimeout(
      () => {
        this.restart = null;
        this.start(broken);
      },
      quick && !resumed ? RESTART_DELAY_MS * 6 : RESTART_DELAY_MS,
    );
  }

  /** Art arda başlamayan oturum: döngü durur, Genel'e haber gider; yeni mesaj yeni oturum açar. */
  private giveUp(count: number): void {
    const { log, role } = this.d;
    const detail = this.stderrTail.trim().slice(-300);
    log.error(
      { role: role.id, proje: this.project, count, stderr: detail || undefined },
      "coordinator session keeps dying before starting; giving up retries",
    );
    this.failureTimes = [];
    this.forceFresh = true;
    this.systemNote(
      "Coordinator session could not be started after repeated attempts; retries stopped. Send a message to try again.",
      false,
    );
    this.d.notifyGeneral?.(
      `The ${this.sessionName} session died ${count} times in a row before starting; automatic retries are stopped` +
        `${detail ? ` (last stderr: ${detail})` : ""}. It will open a new session on the next message.`,
    );
  }

  /** Üst düzey asistan mesajının bağlam büyüklüğü (girdi + önbellek token'ları). */
  private measureContext(msg: unknown): void {
    const m = msg as {
      type?: string;
      parent_tool_use_id?: string | null;
      message?: { usage?: Record<string, number | undefined> };
    };
    if (m.type !== "assistant" || m.parent_tool_use_id || !m.message?.usage) return;
    const u = m.message.usage;
    const toplam =
      (u.input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0);
    if (toplam > 0 && toplam !== this.baglamToken) {
      this.baglamToken = toplam;
      this.publishStatus();
    }
  }

  /**
   * Oturumun gerçek modeli: SDK açılış kaydı (system/init) ve ana zincir asistan mesajları
   * (yardımcı ajanınki sayılmaz). Model etiketi bunu gösterir; elle yazılan ad değil.
   */
  private realModel: string | null = null;

  /** Etikette görünen model: oturumdan okunan, henüz okunmadıysa açılışta istenen. */
  get model(): string {
    return this.realModel ?? this.d.role.model;
  }

  private measureModel(msg: unknown): void {
    const m = msg as {
      type?: string;
      subtype?: string;
      model?: unknown;
      parent_tool_use_id?: string | null;
      message?: { model?: unknown };
    };
    const model =
      m.type === "system" && m.subtype === "init"
        ? m.model
        : m.type === "assistant" && !m.parent_tool_use_id
          ? m.message?.model
          : undefined;
    if (typeof model === "string" && model && model !== "<synthetic>") this.realModel = model;
  }

  private process(event: ChatEvent): void {
    switch (event.k) {
      case "oge":
        if (event.oge.kind === "asistan" && !this.releasing) {
          const item = this.silentKeep(event.oge);
          if (!item) return;
          event = { ...event, oge: item };
        }
        // Sesli moddaki kapanış işareti sohbette görünmez; sesli tur sonu için not edilir.
        if (event.oge.kind === "asistan" && event.oge.text.includes(CLOSE_MARKER)) {
          this.closeRequested = true;
          event = {
            ...event,
            oge: { ...event.oge, text: deleteCloseMark(event.oge.text).trimEnd() },
          };
        }
        // Sesli bildirim işareti sohbette görünmez; öğe tamamlanınca açık sesli moda iletilir.
        if (event.oge.kind === "asistan" && event.oge.text.includes(NOTIFY_PREFIX)) {
          const item = event.oge;
          const { metin: text, notifications: notifications } = extractNotifications(item.text);
          event = { ...event, oge: { ...item, text: text } };
          if (item.done !== false && notifications.length)
            this.broadcastNotification(item.id, notifications);
        }
        if (
          (event.oge.kind === "asistan" || event.oge.kind === "dusunme") &&
          event.oge.done === false
        )
          this.flowing.set(event.oge.id, event.oge);
        else this.flowing.delete(event.oge.id);
        upsertChatItem(this.d.db, event.oge, this.project);
        this.yayinla({ t: "mesaj", item: event.oge });
        if (event.oge.kind === "ekip") this.d.teamArrived?.(event.oge);
        return;
      case "parca": {
        const t = this.held.get(event.id);
        if (t) {
          const extra = t.ek + event.metin;
          if (maySilent(t.ilk.text + extra)) {
            t.ek = extra;
            return;
          }
          // İşaretten ayrıldı: öğe açılır, o ana dek tutulan parçalar tek parça olarak akar.
          this.held.delete(event.id);
          this.releasing = true;
          try {
            this.process({ k: "oge", oge: t.ilk });
          } finally {
            this.releasing = false;
          }
          this.process({ k: "parca", id: event.id, metin: deleteSilentMark(extra) });
          return;
        }
        const item = this.flowing.get(event.id);
        if (item) item.text += event.metin;
        this.yayinla({ t: "parca", id: event.id, text: event.metin });
        return;
      }
      case "durum":
        this.writeStatus(event.calisiyor, event.eylem);
        return;
      case "arac":
        this.actionAn = toolAction(event.ad, event.input, event.zaman);
        if (event.ad === "SendMessage" && typeof event.input.to === "string") {
          this.sent.push({
            id: event.id,
            sender: this.d.role.id,
            recipient: sessionName(event.input.to),
            time: event.zaman,
            ...(this.actionAn.detail ? { summary: this.actionAn.detail } : {}),
          });
          if (this.sent.length > 50) this.sent.shift();
        }
        return;
      case "arac_bitti":
        if (event.gizli) {
          const g = event.gizli;
          const fresh = applyTool(this.yapilacaklar, g.ad, g.input, g.sonuc, g.hata);
          if (fresh) {
            this.yapilacaklar = fresh;
            this.writeTodo(fresh);
            this.yayinla({ t: "yapilacaklar", list: fresh });
          }
        }
        this.actionAn = { kind: "dusunuyor", time: new Date(this.now).toISOString() };
        return;
      case "oturum":
        if (this.d.repo.sessionOf(this.anahtar) !== event.id) {
          this.d.repo.saveSession(this.anahtar, event.id);
        }
        return;
    }
  }

  private writeStatus(running: boolean, action?: string): void {
    if (this.calisiyor === running && this.eylem === action) return;
    this.calisiyor = running;
    if (!running) this.actionAn = undefined;
    this.eylem = running ? action : undefined;
    this.publishStatus();
    if (!running) this.submitPending();
  }

  private publishStatus(): void {
    this.yayinla({
      t: "durum",
      running: this.calisiyor,
      ...(this.eylem ? { action: this.eylem } : {}),
      contextTokens: this.baglamToken,
    });
  }

  /** sessiz: oturum yaşam döngüsü satırı; görünür ama okunmamış/sesli bildirim çıkarmaz. */
  private systemNote(text: string, silent = false): void {
    this.process({
      k: "oge",
      oge: {
        id: randomUUID(),
        at: new Date(this.now).toISOString(),
        kind: "sistem",
        text: text,
        ...(silent ? { silent: true } : {}),
      },
    });
  }

  /**
   * Direktör'ün mesajı (ya da kuyruk görevi). Oturum kapalıysa açılır; mesaj sıraya girer.
   * `gizli`: modele eklenen, sohbette görünmeyen talimat (sesli mod); `sesli`: sözün kaynağı;
   * `sistem`: kullanıcı yazmadı (kuyruk, sistem bildirimi): cevap dili satırı eklenmez.
   */
  gonder(
    text: string,
    additions: ChatAttachment[] = [],
    option: { gizli?: string; sesli?: boolean; sistem?: boolean } = {},
  ): void {
    const clean = text.trim();
    if (!clean && additions.length === 0) return;
    // Öğe gittiği oturumu taşır: oturum kapalıysa önce açılır.
    if (!this.q) this.start();
    const item: ChatItem = {
      id: randomUUID(),
      at: new Date(this.now).toISOString(),
      kind: "kullanici",
      text: clean,
      ...(additions.length ? { attachments: additions } : {}),
      ...(option.sesli ? { voice: true } : {}),
      ...(this.sessionIdentity ? { session: this.sessionIdentity } : {}),
    };
    this.process({ k: "oge", oge: item });
    const paths = additions.flatMap((e) => {
      const path = this.d.extraPath(e.path);
      return path ? [`- ${e.name}: ${path}`] : [];
    });
    const body = paths.length ? `${clean}\n\nEkler:\n${paths.join("\n")}` : clean;
    const hidden = [
      option.gizli,
      this.d.extraContext?.(this.project),
      option.sistem ? null : this.teamLine(),
      // En sonda: modelin cevaba başlamadan önce okuduğu son talimat.
      option.sistem ? null : this.languageLine(clean),
    ]
      .filter(Boolean)
      .join("\n\n");
    const content = hidden ? `${body}\n\n${hidden}` : body;
    this.input?.push({
      type: "user",
      // Zincir kaydı öğeyle aynı kimliği taşır: düzenlemede dökümde bu kimlik aranır.
      uuid: item.id,
      message: { role: "user", content: content },
      parent_tool_use_id: null,
    } as SDKUserMessage);
    this.writeStatus(true);
  }

  /** Canlı ekip satırı (team-line.ts): durum değişmediyse tek kelime. */
  private teamLine(): string | null {
    if (!this.d.teamLine) return null;
    const next = nextTeamLine(this.d.teamLine(), this.lastTeamLine, clockText(this.now));
    this.lastTeamLine = next.lastSent;
    return next.text;
  }

  /**
   * Cevap dili satırı (2026-12-06): bağlam İngilizceye kayınca koordinatör Türkçe mesaja İngilizce
   * cevap veriyordu. Dil mesajdan; belirsizse önceki mesajdan, o da yoksa arayüz dilinden.
   */
  private languageLine(text: string): string {
    const { language, source } = resolveReplyLanguage(
      text,
      this.lastLanguage,
      uiLanguage(this.d.db),
    );
    this.lastLanguage = language;
    return replyLanguageLine(language, source, address());
  }

  /** Yazı kutusunun bilgileri: gerçek model, sabit kip, "Derin düşün" ve oturumun komutları. */
  get ayarlar(): ChatSettings {
    const setting = this.readSetting();
    if (this.modeller.length === 0) this.readOptions();
    return {
      model: this.model,
      mode: coordinatorMode(),
      models: this.modeller,
      commands: this.komutlar,
      session: this.sessionIdentity,
      deepThink: setting.deepThink,
    };
  }

  /** Eski kayıttaki model/kip alanları okunmaz: model her zaman Opus 5.5, kip .env'den. */
  private readSetting(): { deepThink: boolean } {
    try {
      const r = readSetting(this.d.db, SETTING_KEY + this.anahtar);
      const v = r ? (JSON.parse(r) as { deepThink?: unknown }) : {};
      return { deepThink: v.deepThink === true };
    } catch {
      return { deepThink: false };
    }
  }

  /** Oturum açılmadan önce: en son kaydedilen liste (herhangi bir oturumdan). */
  private readOptions(): void {
    try {
      const r = readSetting(this.d.db, OPTION_KEY);
      if (r === undefined) return;
      const v = JSON.parse(r) as {
        models?: ChatModel[];
        commands?: ChatCommand[];
        modeller?: ChatModel[];
        komutlar?: ChatCommand[];
      };
      const models = v.models ?? v.modeller;
      const commands = v.commands ?? v.komutlar;
      if (Array.isArray(models)) this.modeller = models;
      if (Array.isArray(commands)) this.komutlar = commands;
    } catch {
      // kayıt bozuksa liste oturum açılınca gelir
    }
  }

  private writeSetting(setting: { deepThink: boolean }): void {
    const value = JSON.stringify(setting);
    writeSetting(this.d.db, SETTING_KEY + this.anahtar, value);
  }

  /** Açılışta oturumun model ve komut listesi okunur; gelince açık ekranlara gider. */
  private async loadOptions(q: Query): Promise<void> {
    try {
      // Seçenek okuyamayan sorgu (eski SDK, test sahtesi) başlamış sayılır: yalnız süreye bakılır.
      if (typeof q.supportedModels !== "function" || typeof q.supportedCommands !== "function") {
        this.initializedQuery = q;
        return;
      }
      const [models, commands] = await Promise.all([q.supportedModels(), q.supportedCommands()]);
      // Cevap geldi: süreç başlatma isteğini yanıtladı, `resume` sağlam.
      this.initializedQuery = q;
      if (this.q !== q) return;
      this.modeller = models.map((m) => ({
        value: m.value,
        name: m.displayName,
        description: m.description,
        ...(m.resolvedModel ? { resolved: m.resolvedModel } : {}),
      }));
      this.komutlar = commands.map((k) => ({
        name: k.name,
        description: k.description,
        hint: k.argumentHint ?? "",
        ...(k.builtin ? { builtin: true } : {}),
      }));
      const value = JSON.stringify({ models: this.modeller, commands: this.komutlar });
      writeSetting(this.d.db, OPTION_KEY, value);
      this.yayinla({ t: "ayarlar", settings: this.ayarlar });
    } catch (err) {
      this.d.log.warn({ err }, "could not read session options");
    }
  }

  /**
   * "Derin düşün" anahtarı: süren oturuma hemen uygulanır (sonraki tur), kapalıysa sonraki açılışta
   * `--effort` ile geçerli olur; seçim saklanır.
   */
  async adjust(request: { deepThink: boolean }): Promise<string | null> {
    const deepThink = request.deepThink === true;
    try {
      await this.q?.applyFlagSettings({ effortLevel: coordinatorEffort(deepThink) });
    } catch (err) {
      this.d.log.warn({ err }, "could not apply chat setting");
      this.yayinla({ t: "ayarlar", settings: this.ayarlar });
      return "Could not apply the selection; the session continues with the old setting.";
    }
    this.writeSetting({ deepThink });
    this.yayinla({ t: "ayarlar", settings: this.ayarlar });
    return null;
  }

  /** `@` menüsü: çalışma klasöründe sorguya uyan dosyalar (oturumun projesi önde). */
  async fileSearch(query: string): Promise<ChatFile[]> {
    this.fileFinder ??= new FileFinder(this.d.repo.workspaceRoot);
    try {
      return await this.fileFinder.ara(query, this.project ? `projeler/${this.project}` : null);
    } catch (err) {
      this.d.log.warn({ err }, "file search failed");
      return [];
    }
  }

  /**
   * Mesajı düzenleyip yeniden gönderir (metin yoksa aynısını: yeniden üret). Konuşma o mesajdan
   * öncesine sarılır: Claude oturumu o noktadan sürdürülür, sohbet kaydında mesaj ve sonrası silinir.
   * Yapılamıyorsa kullanıcıya gösterilecek uyarı döner. Dosya değişiklikleri geri alınmaz.
   */
  async duzenle(id: string, text?: string): Promise<string | null> {
    if (this.durdu || this.wrapping) return "The previous request is still running.";
    const line = chatItem(this.d.db, this.project, id);
    if (!line || line.oge.kind !== "kullanici") return "Message not found.";
    const session = this.sessionIdentity;
    if (!session || line.oge.session !== session)
      return "This message belongs to an earlier session; it cannot be edited.";
    const fresh = (text ?? line.oge.text).trim();
    const additions = line.oge.attachments ?? [];
    if (!fresh && additions.length === 0) return "An empty message cannot be sent.";
    this.wrapping = true;
    try {
      // Süren tur önce durur: döküm o mesajın kaydını içersin, yarım cevap yazılmasın.
      if (this.calisiyor) await this.stopTurn();
      const chain = await (this.d.sessionMessages
        ? this.d.sessionMessages(session)
        : getSessionMessages(session, { dir: this.d.repo.workspaceRoot }));
      const order = chain.findIndex((m) => m.uuid === id);
      if (order < 0) return "This message is not in the session record; it cannot be edited.";
      const wrapDot = order > 0 ? chain[order - 1]!.uuid : undefined;

      if (this.restart) clearTimeout(this.restart);
      this.restart = null;
      const q = this.q;
      this.q = null;
      this.input?.end();
      this.input = null;
      q?.close();
      for (const b of [...this.izinler.values()]) {
        b.answer({ behavior: "deny", message: "Conversation was rewound." });
        this.izinler.delete(b.izin.id);
      }
      for (const b of [...this.sorular.values()])
        this.closeQuestion(b, "iptal", "Conversation was rewound.");
      // Bekleyen koordinatör mesajı eski oturumu yeniden açmasın (yenile ile aynı koruma).
      this.yenileniyor = true;
      try {
        this.writeStatus(false);
      } finally {
        this.yenileniyor = false;
      }
      chatLinesLaterRemove(this.d.db, this.project, line.seq);
      // İlk mesaj düzenleniyorsa sürdürülecek bir öncesi yok: temiz oturum.
      this.start(wrapDot === undefined, wrapDot);
      this.yayinla(this.gecmis());
      this.gonder(fresh, additions);
      return null;
    } catch (err) {
      this.d.log.warn({ err }, "could not edit message");
      if (!this.q) this.start();
      return "Could not edit the message.";
    } finally {
      this.wrapping = false;
    }
  }

  /**
   * Sistem bildirimi (farkındalık): sohbette küçük sistem notu olarak görünür, modele kullanıcı
   * mesajı olarak gider (Direktör yazmamıştır). Oturum kapalıysa açılır. `sessiz`: oturum yaşam
   * döngüsü olayı (terminal yenilendi); not ve cevabı okunmamış göstergesi, sesli bildirim çıkarmaz.
   */
  notify(text: string, silent = false): boolean {
    if (this.durdu) return false;
    // Süren tur (kullanıcının yazılı/sesli konuşması) bölünmez: bildirim tur bitince düşer.
    if (this.isBusy()) {
      this.writePending([
        ...this.pendingCoordinatorMessages,
        { kind: "bildirim", from: "", text, time: this.now, silent },
      ]);
      return true;
    }
    this.notificationSubmit(text, silent);
    return true;
  }

  private isBusy(): boolean {
    return this.calisiyor || this.izinler.size > 0 || this.sorular.size > 0;
  }

  private notificationSubmit(text: string, silent: boolean): void {
    this.systemNote(text, silent);
    if (!this.q) this.start();
    this.input?.push({
      type: "user",
      message: {
        role: "user",
        content: `[System notice · not written by ${address()}]\n${text}${silent ? "" : this.voiceNot()}`,
      },
      parent_tool_use_id: null,
    } as SDKUserMessage);
    this.writeStatus(true);
  }

  /**
   * Genel oturuma düşen, bu projeye etiketli ekip cevabı (ekip proje oturumuna ulaşamamış): kopyası bu
   * sohbete düşer ve modele iletilir; oturum kapalıysa açılır.
   */
  teamCopy(item: Extract<ChatItem, { kind: "ekip" }>): void {
    if (this.durdu) return;
    if (this.isBusy()) {
      this.writePending([
        ...this.pendingCoordinatorMessages,
        {
          kind: "ekip",
          from: item.from,
          text: item.text,
          time: Date.parse(item.at) || this.now,
          id: item.id,
        },
      ]);
      return;
    }
    this.teamSubmit(item);
  }

  private teamSubmit(item: Extract<ChatItem, { kind: "ekip" }>): void {
    if (!this.q) this.start();
    this.process({ k: "oge", oge: { ...item, id: `${item.id}-kopya` } });
    this.input?.push({
      type: "user",
      message: {
        role: "user",
        content:
          "[System notice · not written by " +
          address() +
          "] This team reply landed in the General session; it was forwarded to you because its tag " +
          `points to this project:\n@${item.from}: ${item.text}${this.voiceNot()}`,
      },
      parent_tool_use_id: null,
    } as SDKUserMessage);
    this.writeStatus(true);
  }

  /**
   * Sessiz cevap süzgeci ([[sesli-sessiz]]): işarete dönüşebilecek akan öğe tutulur (null); tamamlanan
   * öğe yalnız işaretse atılır ve sesli moda bildirilir (null). Diğer öğeler işaretsiz döner.
   */
  private silentKeep(item: AssistantItem): AssistantItem | null {
    if (!this.flowing.has(item.id)) {
      if (item.done === false && maySilent(item.text)) {
        this.held.set(item.id, { ilk: item, ek: "" });
        return null;
      }
      this.held.delete(item.id);
      if (item.done !== false && isSilentAnswer(item.text)) {
        this.d.log.info({ id: item.id }, "voice mode: silent reply, not spoken");
        for (const fn of this.silentListeners) fn();
        return null;
      }
    }
    return item.text.includes(SILENT_MARKER)
      ? { ...item, text: deleteSilentMark(item.text) }
      : item;
  }

  /** Koordinatör sessiz cevap verdiğinde ([[sesli-sessiz]]) çağrılır. */
  listenSilent(fn: () => void): () => void {
    this.silentListeners.add(fn);
    return () => this.silentListeners.delete(fn);
  }

  /** Sesli mod bağlantısı açıldı/kapandı: açıkken sistem bildirimine sesli bildirim notu eklenir. */
  voiceMode(open: boolean): void {
    this.voiceOpen = Math.max(0, this.voiceOpen + (open ? 1 : -1));
    if (!open) this.submitPending();
  }

  /**
   * Başka bir koordinatör oturumundan gelen mesaj (koordinator-yonlendirme.ts). Oturum boşta ve sesli
   * mod kapalıysa hemen modele gider; kullanıcı'yle süren bir tur varsa tur bitince, sesli mod açıksa
   * mod kapanınca ya da en çok KOORDINATOR_BEKLETME_MS sonra ilk boş anda (sessiz) gider. Böylece
   * süren yazılı/sesli konuşmanın ortasına düşmez. Dönen: bekletildi mi.
   */
  coordinatorMessage(sender: string, text: string): boolean {
    if (this.durdu) return false;
    this.writePending([...this.pendingCoordinatorMessages, { from: sender, text, time: this.now }]);
    if (!this.holdingTimer) {
      this.holdingTimer = setTimeout(() => {
        this.holdingTimer = null;
        this.submitPending();
      }, COORDINATOR_HOLDING_MS);
      this.holdingTimer.unref?.();
    }
    return !this.submitPending();
  }

  /** Bekleyen koordinatör mesajlarını uygun anda modele verir; teslim edildiyse true. */
  private submitPending(): boolean {
    if (this.durdu || this.yenileniyor || this.pendingCoordinatorMessages.length === 0)
      return false;
    if (this.isBusy()) return false;
    const voice = this.voiceOpen > 0;
    const all = this.pendingCoordinatorMessages;
    // Bildirim ve ekip kopyası tur bitince gider (sesli modun kendi bildirim düzeni var); başka
    // koordinatörün mesajı sesli konuşmayı da bölmez (en çok KOORDINATOR_BEKLETME_MS).
    const system = all.filter((m) => m.kind === "bildirim" || m.kind === "ekip");
    const coordinators = all.filter((m) => !m.kind || m.kind === "koordinator");
    const kWaits =
      coordinators.length > 0 && voice && this.now - coordinators[0]!.time < COORDINATOR_HOLDING_MS;
    const list = kWaits ? [] : coordinators;
    if (system.length === 0 && list.length === 0) return false;
    this.writePending(kWaits ? coordinators : []);
    for (const m of system) {
      if (m.kind === "bildirim") this.notificationSubmit(m.text, m.silent ?? false);
      else
        this.teamSubmit({
          id: m.id ?? randomUUID(),
          at: new Date(m.time).toISOString(),
          kind: "ekip",
          from: m.from,
          text: m.text,
        });
    }
    if (list.length === 0) return false;
    if (this.holdingTimer) clearTimeout(this.holdingTimer);
    this.holdingTimer = null;
    if (!this.q) this.start();
    for (const m of list) {
      this.process({
        k: "oge",
        oge: {
          id: randomUUID(),
          at: new Date(m.time).toISOString(),
          kind: "ekip",
          from: m.from,
          text: m.text,
        },
      });
    }
    const body = list.map((m) => `@${m.from}: ${m.text}`).join("\n\n");
    this.input?.push({
      type: "user",
      message: {
        role: "user",
        content:
          "[System notice · not written by " +
          address() +
          "] Another coordinator session forwarded a task/message to this chat; " +
          address() +
          " did not write it in this chat. Handle it as this project's work (hand it to a worker if needed); if " +
          `the sender needs a reply, write it with SendMessage on their behalf and the system will forward it.\n${body}` +
          (voice
            ? `\n\n${address()} is in a voice conversation right now: do not interrupt it, reply to this message with only ${SILENT_MARKER} and carry out the work with tools.`
            : ""),
      },
      parent_tool_use_id: null,
    } as SDKUserMessage);
    this.writeStatus(true);
    return true;
  }

  private get pendingCoordinatorMessages(): PendingCoordinator[] {
    if (!this.pendingCache) {
      try {
        const row = readSetting(this.d.db, PENDING_KEY + this.anahtar);
        const v = row ? (JSON.parse(row) as unknown) : [];
        this.pendingCache = parsePendingCoordinator(v);
      } catch (err) {
        this.d.log.warn(
          { err, role: this.d.role.id },
          "could not read pending coordinator messages",
        );
        this.pendingCache = [];
      }
    }
    return this.pendingCache;
  }

  private writePending(list: PendingCoordinator[]): void {
    this.pendingCache = list;
    try {
      const value = JSON.stringify(list);
      writeSetting(this.d.db, PENDING_KEY + this.anahtar, value);
    } catch (err) {
      this.d.log.warn(
        { err, role: this.d.role.id },
        "could not write pending coordinator messages",
      );
    }
  }

  private voiceNot(): string {
    return this.voiceOpen > 0 ? `\n\n${voiceNotificationNote()}` : "";
  }

  /** Koordinatör sesli bildirim cümlesi yazdığında ([[sesli-bildir: …]]) çağrılır. */
  listenNotification(fn: (text: string) => void): () => void {
    this.notificationListeners.add(fn);
    return () => this.notificationListeners.delete(fn);
  }

  private broadcastNotification(id: string, notifications: string[]): void {
    if (this.notified.has(id)) return;
    this.notified.add(id);
    if (this.notified.size > 200) this.notified.delete(this.notified.values().next().value!);
    this.d.log.info({ id, notification: notifications }, "voice notice");
    for (const fn of this.notificationListeners) for (const b of notifications) fn(b);
  }

  /** Kuyruk dağıtıcısı için: gönderilebildiyse true. */
  submit(text: string): boolean {
    if (this.durdu) return false;
    this.gonder(text, [], { sistem: true });
    return true;
  }

  /** Son sesli turda koordinatör konuşmayı bitirdi mi ([[sesli-kapat]])? */
  isCloseRequested(): boolean {
    return this.closeRequested;
  }

  /**
   * Sesli tur başı/sonu. Düşünme ve effort yazılı turla aynı kalır ("Derin düşün" anahtarı);
   * yalnız konuşmayı bitirme isteği sıfırlanır.
   */
  voiceTurn(open: boolean): Promise<void> {
    if (open) this.closeRequested = false;
    return Promise.resolve();
  }

  async stopTurn(): Promise<void> {
    if (this.calisiyor) this.stopRequested = true;
    try {
      await this.q?.interrupt();
    } catch (err) {
      this.d.log.warn({ err }, "could not stop coordinator");
    }
  }

  /** Çalışana iş mesajı gitmeden önce iş değişimi denetimi; hata mesajı durdurmaz. */
  private messageBefore: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const g = (input.tool_input ?? {}) as { to?: unknown; message?: unknown };
    if (typeof g.to !== "string" || typeof g.message !== "string") return {};
    const sender = `${envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? ""}${this.sessionName}`;
    try {
      const reason =
        this.d.forwardCoordinator?.(g.to, g.message, sender) ??
        this.d.taskBlocker?.(g.to, g.message, sender) ??
        null;
      if (reason) {
        return {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: reason,
          },
        };
      }
    } catch (err) {
      this.d.log.warn({ err, role: this.d.role.id }, "coordinator routing failed");
    }
    if (!this.d.taskChange) return {};
    try {
      const info = await this.d.taskChange(g.to, g.message, sender);
      return info
        ? { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: info } }
        : {};
    } catch (err) {
      this.d.log.warn({ err, role: this.d.role.id }, "task switch check failed");
      return {};
    }
  };

  private readTodo(): ChatTodo[] {
    const row = readSetting(this.d.db, TODO_KEY + this.anahtar);
    try {
      const v = row ? (JSON.parse(row) as unknown) : [];
      return Array.isArray(v) ? withNewKeys<ChatTodo[]>(v, CHAT_TODO_LEGACY_KEYS) : [];
    } catch {
      return [];
    }
  }

  private writeTodo(list: ChatTodo[]): void {
    const value = JSON.stringify(list);
    writeSetting(this.d.db, TODO_KEY + this.anahtar, value);
  }

  /** Bekleyen soruyu kapatır: öğe güncellenir, araç sonucu (cevap ya da ret) oturuma döner. */
  private closeQuestion(
    b: PendingQuestion,
    status: Exclude<QuestionItem["status"], "bekliyor">,
    rejectMessage: string,
    answers?: Record<string, string>,
  ): void {
    if (!this.sorular.delete(b.oge.id)) return;
    const item: QuestionItem = {
      ...b.oge,
      status: status,
      ...(answers ? { answers: answers } : {}),
    };
    this.process({ k: "oge", oge: item });
    b.answer(
      answers
        ? { behavior: "allow", updatedInput: { ...b.input, answers: answers } }
        : { behavior: "deny", message: rejectMessage },
    );
  }

  /**
   * AskUserQuestion: sohbete soru kartı düşer; Direktör seçince cevap aracın sonucu olur (SDK
   * `answers` alanını kullanır: soru metni → etiket, çoklu seçimde virgülle).
   */
  private askQuestion(
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<PermissionResult> {
    const questions = questionsExtract(input);
    if (questions.length === 0) {
      return Promise.resolve({ behavior: "deny", message: "Could not read the question format." });
    }
    return new Promise<PermissionResult>((resolve) => {
      const item: QuestionItem = {
        id: randomUUID(),
        at: new Date(this.now).toISOString(),
        kind: "soru",
        text: questions.map((s) => s.question).join(" · "),
        questions: questions,
        status: "bekliyor",
      };
      const b: PendingQuestion = { oge: item, input: input, answer: resolve };
      this.sorular.set(item.id, b);
      signal.addEventListener("abort", () => this.closeQuestion(b, "iptal", "Question cancelled."));
      this.process({ k: "oge", oge: item });
      this.publishStatus();
    });
  }

  /** Soru kartının cevabı; cevaplar null → Direktör atladı. Bilinmeyen/kapanmış soruda false. */
  questionAnswer(id: string, answers: Record<string, string> | null): boolean {
    const b = this.sorular.get(id);
    if (!b) return false;
    if (!answers) {
      this.closeQuestion(
        b,
        "atlandi",
        address() +
          " skipped the question without answering. Continue with your own suggestion, or ask briefly in writing if you need to.",
      );
      return true;
    }
    // Yalnız sorulan sorular, boş olmayan cevaplar.
    const clean: Record<string, string> = {};
    for (const s of b.oge.questions) {
      const c = answers[s.question]?.trim();
      if (c) clean[s.question] = c.slice(0, 2000);
    }
    if (Object.keys(clean).length === 0) return false;
    this.closeQuestion(b, "cevaplandi", "", clean);
    return true;
  }

  private permissionRequest: CanUseTool = (tool, input, { signal }) =>
    tool === "AskUserQuestion"
      ? this.askQuestion(input, signal)
      : this.permissionCard(tool, input, signal);

  private permissionCard = (tool: string, input: Record<string, unknown>, signal: AbortSignal) =>
    new Promise<PermissionResult>((resolve) => {
      const detailRaw = JSON.stringify(input, null, 2);
      const permission: ChatPermission = {
        id: randomUUID(),
        tool: tool,
        summary: toolSummary(tool, input) || tool,
        detail:
          detailRaw.length > PERMISSION_DETAIL_MAX
            ? `${detailRaw.slice(0, PERMISSION_DETAIL_MAX)}\n…`
            : detailRaw,
        status: "bekliyor",
      };
      const answer = (r: PermissionResult) => {
        if (!this.izinler.delete(permission.id)) return;
        resolve(r);
      };
      this.izinler.set(permission.id, {
        izin: permission,
        input: input,
        zaman: new Date(this.now).toISOString(),
        answer: answer,
      });
      signal.addEventListener("abort", () => {
        if (!this.izinler.has(permission.id)) return;
        answer({ behavior: "deny", message: "Request cancelled." });
        this.yayinla({ t: "izin", permission: { ...permission, status: "ret" } });
      });
      this.yayinla({ t: "izin", permission: permission });
    });

  permissionAnswer(id: string, permission: boolean): boolean {
    const b = this.izinler.get(id);
    if (!b) return false;
    b.answer(
      permission
        ? { behavior: "allow", updatedInput: b.input }
        : { behavior: "deny", message: address() + " did not allow this action." },
    );
    this.yayinla({ t: "izin", permission: { ...b.izin, status: permission ? "izin" : "ret" } });
    return true;
  }

  /** Bağlantı açılışı: yalnız son pencere (son mesajlar) ve üstte önceki konuşmanın özeti. */
  gecmis(): Extract<ChatServerMessage, { t: "gecmis" }> {
    const k = this.d.chatSource?.();
    const window = lastWindow(this.d.db, this.project, k?.arsiv ?? "");
    return {
      t: "gecmis",
      items: window.items.map((o) => this.flowing.get(o.id) ?? o),
      running: this.calisiyor,
      permissions: [...this.izinler.values()].map((b) => b.izin),
      todos: this.yapilacaklar,
      context: this.baglam,
      contextTokens: this.baglamToken,
      settings: this.ayarlar,
      previous: {
        summary: k?.ozet ?? null,
        summaryAt: k?.ozetZamani ?? null,
        hasOlder: window.hasOlder,
      },
    };
  }

  /** "Eski mesajları göster": `once` kimlikli öğeden önceki sayfa (veritabanı, gerekirse arşiv). */
  eski(before: string): Extract<ChatServerMessage, { t: "eski" }> {
    const archive = this.d.chatSource?.().arsiv ?? "";
    try {
      const s = oldPage(this.d.db, this.project, archive, before, CHAT_PAGE_MESSAGE);
      return { t: "eski", before: before, ...s };
    } catch (err) {
      this.d.log.warn({ err, proje: this.project }, "could not read old chat page");
      return { t: "eski", before: before, items: [], hasOlder: true };
    }
  }

  /** Özet değişince (oturum yenilendi) açık ekranlara yeni üst satır gider; öğeler yerinde kalır. */
  publishPrevious(): void {
    const k = this.d.chatSource?.();
    this.yayinla({ t: "onceki", summary: k?.ozet ?? null, summaryAt: k?.ozetZamani ?? null });
  }

  subscribe(fn: (m: ChatServerMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private yayinla(m: ChatServerMessage): void {
    for (const fn of this.listeners) {
      try {
        fn(m);
      } catch (err) {
        this.d.log.warn({ err }, "chat listener error");
      }
    }
  }

  /** Anlık iş: izin bekliyorsa onay; çalışıyorsa son araç ya da düşünüyor; değilse yok. */
  private action_(): TeamAction | undefined {
    const permission = [...this.izinler.values()][0];
    if (permission) return { kind: "onay", time: permission.zaman };
    const question = [...this.sorular.values()][0];
    if (question) return { kind: "onay", time: question.oge.at };
    if (!this.calisiyor) return undefined;
    return (
      this.actionAn ?? {
        kind: "dusunuyor",
        time: new Date(this.lastActivityAt || this.now).toISOString(),
      }
    );
  }

  /** Bekleyen izin kartları (Toplantı sayfası; sohbet ws'sinden izin_cevap ile cevaplanır). */
  pendingPermissions() {
    return [...this.izinler.values()].map((b) => ({
      id: b.izin.id,
      project: this.project,
      tool: b.izin.tool,
      summary: b.izin.summary,
      ...(b.izin.detail ? { detail: b.izin.detail } : {}),
      time: b.zaman,
    }));
  }

  /** Ekip durumu kaydı ve kuyruk için anlık görüntü. */
  snapshot(): {
    id: string;
    open: boolean;
    lastOutputAt: number;
    busy: boolean;
    eylem?: TeamAction;
    model: string;
  } {
    const action = this.action_();
    return {
      id: this.d.role.id,
      model: this.model,
      open: this.open,
      lastOutputAt: this.lastActivityAt,
      busy: this.calisiyor || this.izinler.size > 0 || this.sorular.size > 0,
      ...(action ? { eylem: action } : {}),
    };
  }

  /** Koordinatörün gönderdiği SendMessage'lar (pencereyi çağıran süzer). */
  messages(): TeamMessage[] {
    return [...this.sent];
  }

  /**
   * Yeni oturumla (fresh) yeniden başlar: süren SDK oturumu kendiliğinden yeniden açılmadan kapanır.
   * Sohbet geçmişi kalır, araya küçük bir sistem notu (ayıraç) düşer.
   */
  yenile(not: string): void {
    if (this.durdu) return;
    if (this.restart) clearTimeout(this.restart);
    this.restart = null;
    const q = this.q;
    this.q = null;
    this.input?.end();
    this.input = null;
    q?.close();
    // Bekleyen koordinatör mesajı eski oturumu yeniden açmasın: önce temiz oturum, sonra teslim.
    this.yenileniyor = true;
    try {
      this.writeStatus(false);
    } finally {
      this.yenileniyor = false;
    }
    this.systemNote(not, true);
    this.start(true);
    this.submitPending();
  }

  stop(): void {
    this.durdu = true;
    if (this.restart) clearTimeout(this.restart);
    if (this.holdingTimer) clearTimeout(this.holdingTimer);
    this.holdingTimer = null;
    const q = this.q;
    this.q = null;
    this.input?.end();
    q?.close();
  }
}
