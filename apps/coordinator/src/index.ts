// Koordinatör servisi. Açılış: ortam, kimlik denetimi, veritabanı (migrasyon + seed), 2 sn'lik döngü.
import {
  MEMORY_FILES,
  keyedResolve,
  logFile,
  memoryPath,
  dataPlaceResolve,
  placeResolve,
  stateFile,
} from "@workspace/shared/yerlesim";
import { TaskChangeWatcher } from "./team/task-change";
import {
  otherCoordinatorOfTask,
  openTaskOf,
  readLedger,
  writeHandoverNote,
  assignTask,
  cardApproved,
} from "./team/task-ledger";
import { saveTaskOwner, readTaskOwners, isHookCopyOld } from "./team/task-owner";
import { approvalTargetProject } from "./team/coordinator-routing";
import { isHandoverNoteWritten } from "./team/dirty-worktree";
import { hideWindows } from "./hide-windows";
import { SessionFileFinder, sessionName } from "./team/activity";
import { teamLimitSessions, LIMIT_FILE, LimitWatcher } from "./team/limit-resume";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import {
  approvalList,
  deleteSetting,
  openDatabase,
  projects,
  runningQueueItem,
  seed,
  settings,
} from "@workspace/db";
import { CORE_RESTORE_REQUEST_KEY, CORE_ROLLBACK_REQUEST_KEY } from "@workspace/shared";
import {
  checkIntegrity,
  fetchTags,
  isCoreLayout,
  releaseBodies,
} from "@workspace/shared/core-version";
import { installKind } from "@workspace/shared/install-kind";
import { updateCheckEnabled } from "@workspace/shared/safe-defaults";
import { logicalSystemDir } from "@workspace/shared/yerlesim";
import { CoreUpdate, coreView, startCoreScript } from "./core-update";
import { ChatService, recoverChat } from "./chat/chat";
import { configureClaudeAuth } from "./claude/client";
import { backendFromEnv, configureClaudeBackend } from "./claude/backend";
import { startupAuth } from "./claude/startup-auth";
import { OPEN_SOURCE_EDITION } from "@workspace/shared/edition";
import { expectClaudeExit } from "./claude/expected-exit";
import { addRateLimitObserver } from "./claude/cli-process";
import { rateLimitLogger } from "./claude/rate-limit-log";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnv, repoRoot } from "./env";
import { seedSync } from "./seed-sync";
import { createLogger } from "./logger";
import type { Context } from "./pipeline/context";
import { processCommands } from "./pipeline/commands";
import { processTick } from "./pipeline/process";
import { recoverOnStartup } from "./pipeline/recovery";
import { SleepInhibitor, hasActiveWork } from "./power";
import { refreshUsageIfDue, usageRefreshSoon } from "./usage";
import { backupIfDue } from "./backup";
import { workRoot, sweepRemnants } from "./work";
import { clearDrafts } from "./draft-cleanup";
import { runSubmitArchive } from "./delivery-archive-job";
import { meetingIfDue } from "./meetings";
import { renewalReminders } from "./subscriptions";
import { runDueReminders } from "./reminders";
import { processInbox } from "./inbox";
import { ensureVapidKeys, pushNewNotifications } from "./push";
import { readPreferences } from "./prefs";
import { dirname, join } from "node:path";
import { startTerminalServer } from "./team/server";
import { TeamSettingWatcher } from "./team/team-setting-watch";
import {
  teamFolder,
  readSessions,
  writeRoleModels,
  trustedSpelling,
  teamRuleFile,
} from "./team/terminals";
import { RemoteTeam, terminalServerStarter } from "./team/remote-team";
import { WaitingReader } from "./team/member-waiting";
import { TerminalServerHealth } from "./team/terminal-server-health";
import { haikuQuery } from "./team/task-title";
import { openVoiceConnections } from "./voice/connection";
import {
  LiveUpdate,
  startLiveUpdate,
  takeManualRequest,
  lastUpdateRecord,
  writeVersionStatus,
  gitReader,
  isTerminalServerOld,
} from "./live-update";
import { recordUpdate } from "./pipeline/deploy";
import { dropStuckUpdate } from "./update-stall";
import {
  markRollbackNotified,
  readRollback,
  rollbackNotice,
  rollbackNotified,
} from "./rollback-state";
import {
  COORDINATOR_ID,
  writeTeamActivity,
  queueTick,
  type TeamLike,
  WORKING_MS,
} from "./team/queue-dispatcher";
import { staleTaskTick } from "./team/stale-task-watchdog";
import { mergedBranch, taskRepoPath } from "./team/merged-open-task";
import { panelData } from "@workspace/nazik/panel.mjs";
import { LogFullTest, runFullTest, fullTestLogPath } from "./daily-full-test";
import { LogSummarizer, mainEntering, modelQuery } from "./daily-summary";
import { FocusTracking } from "./agenda-focus";
import {
  UpdateTracking,
  setupContext,
  fetchReal,
  modelQuery as guncellemeSorgusu,
} from "./anthropic-updates";
import { PendingNotifier } from "./team/pending-notice";
import { ThrottleNotifier } from "./team/throttle-notice";
import {
  ClaudeUpdater,
  readStatus as claudeSurumDurumu,
  tryReal,
  realNpm,
  paketExe,
  versionFolder,
} from "./team/claude-version";
import { openTasks } from "./team/reset-guard";
import { coordinatorSession } from "./team/awareness";
import { CONTINUE_FILE, UpdateContinue } from "./update-resume";
import { INTERRUPTED_FILE, notifyInterrupted, saveInterrupted } from "./update-interrupted";
import {
  SNAPSHOT_INTERVAL_MS,
  CLOSING_CONTINUE_FILE,
  ClosingWatcher,
  isClosingBusy,
  coordinatorInfo,
  serverIdentity,
} from "./shutdown";
import { WorkGate, GATE_DELAY } from "./work-gate";
import { CoordinatorManager } from "./team/coordinator-manager";
import { AWARENESS_TICK_MS, AwarenessLoop, awarenessPath } from "./team/awareness-run";
import { liveTeamLineBody } from "./team/team-line";
import { VoiceCreditCache } from "./voice/connection";
import { EarlyResponder } from "./voice/early-reply";
import {
  UPDATE_FILE,
  roleLabel,
  roleIdentity,
  COORDINATOR_ROLE,
  isWorkerId,
  terminalRoleList,
  teamPaths,
  terminalPort,
  envValue,
  activeSetup,
} from "@workspace/shared";
import { approvalProcessing, approvalTick } from "./approval-handler";
import { pickText, uiLanguage } from "./ui-language";
import { resolveUpload, uploadsDir } from "@workspace/shared/uploads";

// Üçüncü parti kodun açtığı süreçler de penceresiz (pencere-gizle.ts).
hideWindows();

const TICK_MS = 2000;
const COMMAND_TICK_MS = 1000;
const CHAT_TICK_MS = 1000;
// Kullanım: yoklama zamanı (1 dk) ucuz bir ayar okumasıyla denetlenir; ajan turu bitince öne çekilir.
const USAGE_TICK_MS = 5000;
const BACKUP_TICK_MS = 10 * 60_000;
const SWEEP_TICK_MS = 60 * 60_000;
// Hatırlatıcılar dakika hassasiyetinde; toplantı/abonelik denetimi de aynı döngüde (ucuz).
const MEETING_TICK_MS = 60_000;
const INBOX_MS = 60_000;
const PUSH_TICK_MS = 3000;
const QUEUE_TICK_MS = 5000;
/** Limit bekçisi: kayıt sonu yalnız boyut/zaman değişince okunur, 30 sn yeterli (pay 5 dk). */
const LIMIT_TICK_MS = 30_000;
/** Bayat iş denetimi aralığı (eşik 3 sa; dakikalık hassasiyet yeter). */
const STALE_TICK_MS = 5 * 60_000;
/** Ekip etkinliği yazım kontrolü: değişince en geç bu kadar sonra veritabanında (yüzler için). */
const ACTIVITY_TICK_MS = 100;
/** Toplantı bildirimi yoklaması (bekleyen 20 sn sürünce telefona). */
const BEKLEYEN_TICK_MS = 2000;
const LIVE_TICK_MS = 5000;
/** Koordinatörün son etkinliğinden sonra bu kadar sessizlik beklenir (yarım tur kesilmesin). */
const LIVE_SILENCE_MS = 60_000;

async function main(): Promise<void> {
  const env = loadEnv();
  const log = createLogger(env.LOG_DIR);

  // PLAN 7 + #208: abonelik kimliği; API anahtarı ve SDK arka ucu kuralı claude/startup-auth.ts'te.
  const auth = startupAuth({
    auth: env.CLAUDE_AUTH,
    apiKeySet: !!process.env.ANTHROPIC_API_KEY,
    backend: backendFromEnv(process.env.CLAUDE_BACKEND),
    openSourceEdition: OPEN_SOURCE_EDITION,
  });
  if (auth.fatal) {
    log.fatal(auth.fatal);
    process.exit(1);
  }
  for (const warning of auth.warnings) log.warn(warning);
  configureClaudeAuth(env.CLAUDE_AUTH);
  configureClaudeBackend(auth.backend);
  // Kota durumu (rate_limit_event) değişince ve her retde log satırı.
  addRateLimitObserver(rateLimitLogger(log));

  const { db, sqlite } = openDatabase({
    path: env.DB_PATH,
    migrationsFolder: defaultMigrationsFolder(),
  });
  const seeded = seed(db, {
    workspaceRoot: env.WORKSPACE_ROOT,
    sampleProject: process.env.WORKSPACE_SAMPLE_PROJECT !== "0",
  });
  log.info({ dbPath: env.DB_PATH, seeded }, "database ready");

  const upsertSetting = (key: string) =>
    db
      .insert(settings)
      .values({ key, value: new Date().toISOString() })
      .onConflictDoUpdate({ target: settings.key, set: { value: new Date().toISOString() } })
      .run();
  upsertSetting("coordinator_started_at");

  if (process.env.WORKSPACE_TEST_MODE === "1") {
    // Deneme ortamı (PLAN 10): migrasyon + kalp atışı; görev işlenmez, komut uygulanmaz, uyku engellenmez.
    log.info({ dbPath: env.DB_PATH }, "trial mode: tasks are not processed");
    upsertSetting("coordinator_heartbeat");
    const beat = setInterval(() => upsertSetting("coordinator_heartbeat"), TICK_MS);
    const stop = () => {
      clearInterval(beat);
      sqlite.close();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    return;
  }

  // Kullanıcı modu: çekirdek kural tohumu, kullanıcının değiştirmediği kopyalara yükseltilir; değiştirdiği
  // korunur (seed-sync.ts). Geliştirici modunda kural klasörü tek kaynaktır, dokunulmaz.
  if (activeSetup().mode === "user") {
    const rulesDir = keyedResolve(teamPaths(env.WORKSPACE_ROOT).brain, "veri/beyin", "kurallar");
    if (existsSync(rulesDir))
      try {
        const r = seedSync(resolve(repoRoot, "packages", "prompts"), rulesDir);
        if (r.copied.length || r.updated.length || r.kept.length)
          log.info(
            { copied: r.copied, updated: r.updated, keptUserChanges: r.kept },
            "core rules synced",
          );
      } catch (err) {
        log.warn({ err }, "core rule sync failed");
      }
  }

  const ctx: Context = { db, env, log };
  const recovery = recoverOnStartup(ctx);
  if (recovery.resumed.length || recovery.rolesReset) {
    log.info(recovery, "restart: resuming where it left off");
  }
  const interruptedReplies = recoverChat(db);
  if (interruptedReplies) log.info({ interruptedReplies }, "unfinished chat replies were closed");
  // Terminal ekibi: her rol canlı bir Claude Code oturumu. Oturumlar ayrı süreçte (terminal sunucusu)
  // durur; koordinatör yeniden başlasa da kapanmaz. Arayüz WEB_PORT+1 üzerinden (buradan aktarılarak)
  // bağlanır.
  const git = gitReader();
  // Geri alma klasöründen çalışırken (başarısız canlı güncelleme) canlı güncelleme ana checkout'u izler.
  const rollback = readRollback();
  const liveRoot = rollback?.main ?? repoRoot;
  const liveGit = rollback ? gitReader(liveRoot) : git;
  if (rollback) log.warn({ rollback }, "running the previous version from the rollback folder");
  // Terminal sunucusu canlı güncellemede yeniden başlamaz: rol modelleri her oturum açılışında bu
  // dosyadan okunur (terminals.ts guncelRol).
  writeRoleModels(teamFolder(dirname(env.DB_PATH)));
  // Turu bitmiş ama ağır işi, arka plan işi ya da cevapsız sorusu olan üye "bekliyor" (member-waiting.ts);
  // turu bitmiş, açık görevi teslim edilmemiş üye boştadır, kart "Görev açık · başlamadı/durdu" der.
  // Teslim edip incelemede bekleyen üye boştadır; açık onay kartı varsa kart "Onayında" der.
  const openCards = () =>
    approvalList(db).map((k) => ({
      role: k.role ? roleIdentity(k.role) : null,
      createdAt: Date.parse(k.createdAt),
    }));
  const waitingReader = new WaitingReader({
    stateDir: teamFolder(dirname(env.DB_PATH)),
    cards: openCards,
  });
  const team = new RemoteTeam({
    stateDir: teamFolder(dirname(env.DB_PATH)),
    waiting: (member) => waitingReader.forMember(member),
    delivered: (role) => waitingReader.delivered(role),
    openTask: (member) => waitingReader.openTask(member),
    workspaceRoot: trustedSpelling(env.WORKSPACE_ROOT),
    log,
    startServer: terminalServerStarter(),
    // Geri almada terminal sunucusu bu (eski) kodla yeniden açılmaz; sonraki güncelleme karar verir.
    isServerOld: (commit, depo) => !rollback && isTerminalServerOld(commit, git, depo),
    titleQuery: haikuQuery(log),
  });
  team.start();
  // Çalışma kapısı (calisma-kapisi.ts): kullanıcı arayüzü açana dek token harcayan/ağır döngüler bekler.
  const gate = new WorkGate({
    stateDir: teamFolder(dirname(env.DB_PATH)),
    sunucu: () => (team.bagli && team.sunucu ? serverIdentity(team.sunucu) : null),
    baslangic: Date.now() - process.uptime() * 1000,
    log,
    zorla: envValue("WORKSPACE_GATE", "WORKSPACE_KAPI"),
  });
  const gateTimer = setInterval(() => {
    try {
      gate.tick();
    } catch (error) {
      log.error({ err: error }, "work gate error");
    }
  }, 2_000);
  gate.tick();
  // Koordinatör: PTY yerine Agent SDK oturumu; arayüzde sohbet olarak (/sohbet) görünür. Proje başına
  // ayrı oturum (/sohbet?proje=<slug>); proje seçili değilken genel oturum (koordinator-yoneticisi.ts).
  // Farkındalık (ekip/sistem olayları koordinatöre): biriken bilgi olayları mesajına gizli eklenir.
  let awareness: AwarenessLoop | null = null;
  // İş değişimi: koordinatörden çalışana yeni iş giderken önceki iş bittiyse oturum önce sıfırlanır.
  // Yazışma yönlendirmesi: işi hangi koordinatörün verdiği kaydedilir; çalışan kancası cevabı ona çevirir.
  const teamStatus = teamFolder(dirname(env.DB_PATH));
  // Diskteki kanca kopyasını terminal sunucusu yazar; sunucu eski koddaysa kopya da eskidir
  // (2026-11-16: 1ec68e3 düzeltmesi diske inmedi). Sunucu ekip boştayken yeni kodla yeniden açılır.
  const oldHook = isHookCopyOld(teamStatus);
  if (oldHook)
    log.warn(
      { dosya: oldHook },
      "the on-disk copy of the worker hook is outdated: it will be refreshed when the terminal server restarts",
    );
  const taskChange = new TaskChangeWatcher(team, {
    log,
    saveOwner: (role, owner) => saveTaskOwner(teamStatus, role, owner),
    ledger: {
      assignTask: (g) => assignTask(teamStatus, g),
      handoverNote: (no, written) => writeHandoverNote(teamStatus, no, written),
      otherTask: (role, coordinator) =>
        otherCoordinatorOfTask(readLedger(teamStatus), role, coordinator, Date.now()),
      openTask: (role) => openTaskOf(readLedger(teamStatus), role),
    },
    isHandoverNoteExists: (role, since) => isHandoverNoteWritten(env.WORKSPACE_ROOT, role, since),
  });
  const coordinator = new CoordinatorManager({
    taskChange: (to, message, sender) =>
      taskChange.before(team.getName(sessionName(to)), message, sender),
    taskBlocker: (to, message, sender) =>
      taskChange.engel(team.getName(sessionName(to)), message, sender),
    role: COORDINATOR_ROLE,
    extraContext: (project) => awareness?.teslim.extraContext(project) ?? null,
    teamLine: () => liveTeamLineBody(awareness, log),
    db,
    log,
    repo: team,
    extraPath: (relative) => resolveUpload(uploadsDir(env.DB_PATH), relative),
    projects: () =>
      db
        .select()
        .from(projects)
        .all()
        .map((p) => ({ slug: p.slug, ad: p.name, renk: p.accentColor, repoPath: p.repoPath })),
    generalFolder: dataPlaceResolve(resolve(dirname(env.DB_PATH)), "koordinator"),
    profilePath: teamPaths(env.WORKSPACE_ROOT).profile,
    taskOwner: (role) => {
      const prefix = envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? "";
      const id = prefix && role.startsWith(prefix) ? role.slice(prefix.length) : role;
      return readTaskOwners(teamStatus)[roleIdentity(id)] ?? null;
    },
  });
  coordinator.start();
  const teamLike: TeamLike = {
    snapshot: () => [coordinator.snapshot(), ...team.snapshot()],
    messages: (now) => [
      ...coordinator.messages().map((m) => ({ ...m, recipient: team.getName(m.recipient) })),
      ...team.messages(now),
    ],
    izinler: () => coordinator.pendingPermissions(),
    coordinatorModels: () => coordinator.modeller(),
    submit: (id, text, project) =>
      id === COORDINATOR_ID ? coordinator.submit(text, project) : team.submit(id, text),
  };
  // Sesli mod ön cevabı (Haiku): ilk /ses bağlantısında açılır.
  const earlyResponder = new EarlyResponder(log);
  const terminalServer = startTerminalServer(team.bindTerminal, {
    port: terminalPort(env.WEB_PORT),
    webPort: env.WEB_PORT,
    log,
    coordinator: coordinator,
    voiceCredit: new VoiceCreditCache(db, log),
    voicePreReply: earlyResponder,
    voiceCache: dataPlaceResolve(resolve(dirname(env.DB_PATH)), "ses-onbellek"),
    voiceDiagnoseFolder: dataPlaceResolve(resolve(dirname(env.DB_PATH)), "ses-kayit"),
  });

  // İş kuyruğu: ekip boşaldıkça sıradaki görev koordinatör oturumuna yazılır.
  const queueTimer = setInterval(() => {
    if (!gate.acik(GATE_DELAY.kuyruk)) return;
    try {
      const r = queueTick(db, teamLike);
      if (r.kind !== "yok") log.info(r, "queue");
    } catch (error) {
      log.error({ err: error }, "queue loop error");
    }
  }, QUEUE_TICK_MS);
  // Ekip etkinliği (ofis sahnesi, ekip kartları): değişince ~0,1 sn içinde yazılır.
  const activityTimer = setInterval(() => {
    try {
      writeTeamActivity(db, teamLike);
    } catch (error) {
      log.error({ err: error }, "could not write team activity");
    }
  }, ACTIVITY_TICK_MS);
  // Toplantı sayfası: kullanıcıyı bekleyen yeni şey telefona bildirilir (push döngüsü gönderir).
  const pendingNotifier = new PendingNotifier();
  const bekleyenTimer = setInterval(() => {
    try {
      pendingNotifier.tick(db);
    } catch (error) {
      log.warn({ err: error }, "could not write the pending notification");
    }
  }, BEKLEYEN_TICK_MS);

  /** İzlenen depolar: ad (nazik sıra girişindeki proje) → yol ve koordinatör proje oturumu. */
  const repos = () => {
    const system = resolve(repoRoot);
    const ps = db.select().from(projects).all();
    const systemProject = ps.find((p) => resolve(p.repoPath) === system)?.slug ?? null;
    return [
      { ad: "sistem", yol: system, proje: systemProject },
      ...ps
        .filter((p) => resolve(p.repoPath) !== system)
        .map((p) => ({ ad: p.slug, yol: p.repoPath, proje: p.slug })),
    ];
  };
  /** Ekipteki çalışanlar + sunucuda hâlâ açık olan, ekipten çıkmış çalışanlar. */
  const activeWorkerIds = (): string[] => {
    const ids = terminalRoleList().map((r) => r.id);
    // Farkındalık döngüsü üye adı için de sorar: tam snapshot üye başına tüm ekibi hesaplıyordu.
    for (const id of team.memberIds()) if (isWorkerId(id) && !ids.includes(id)) ids.push(id);
    return ids;
  };
  // Ayarlar'da ekip değişince: model dosyası yenilenir, koordinatör oturumları bilgilendirilir.
  const teamSettingWatcher = new TeamSettingWatcher({
    writeModels: () => writeRoleModels(teamFolder(dirname(env.DB_PATH))),
    notify: (text) => {
      // Kapalı proje oturumu bunun için açılmaz; istemi açılışta güncel ekibi zaten taşır.
      coordinator.hepsi().forEach((o, i) => {
        if (i === 0 || o.snapshot().open) o.notify(text, true);
      });
    },
  });
  let ledgerError: string | null = null;
  awareness = new AwarenessLoop({
    dosya: awarenessPath(teamFolder(dirname(env.DB_PATH))),
    // Her turda taze: Ayarlar'daki ekip + ekipten çıkıp işi bitene dek açık kalan çalışanlar.
    get roles() {
      return activeWorkerIds().map((id) => ({ id, label: roleLabel(id) }));
    },
    bagli: () => team.bagli,
    members: () => team.snapshot(),
    memberMessages: () => team.messages(),
    ledger: () => {
      try {
        const tasks = readLedger(teamStatus).tasks;
        ledgerError = null;
        return tasks;
      } catch (err) {
        // Her tikte değil, hata değişince bir kez.
        const m = (err as Error).message;
        if (ledgerError !== m) log.warn({ err }, "could not read the task ledger");
        ledgerError = m;
        return [];
      }
    },
    cards: openCards,
    extraWarnings: () => {
      const k = versionFolder();
      const u = k ? claudeSurumDurumu(k).uyari : undefined;
      return u ? [u] : [];
    },
    oturumlar: () => coordinator.hepsi(),
    notify: (project, text, silent) => coordinator.session(project).notify(text, silent),
    guncelleme: () => lastUpdateRecord(db),
    depolar: repos,
    log,
  });
  // Boşta kalıp ağır iş slotunu bırakan nazik işi: koordinatöre (işin projesinin oturumuna) ve sahibine.
  const throttleNotifier = new ThrottleNotifier({
    get roles() {
      return activeWorkerIds();
    },
    coordinator: (name, text) => {
      const project = repos().find((d) => d.ad === name)?.proje ?? null;
      coordinator.session(project).notify(text);
    },
    toMember: (role, text) => teamLike.submit(role, text),
  });
  const awarenessTimer = setInterval(() => {
    // Ekip ayarı kapıdan bağımsız uygulanır (model dosyası); koordinatöre bildirim kapı açıkken gider.
    try {
      const notice = teamSettingWatcher.tick(gate.acik(GATE_DELAY.awareness));
      if (notice) log.info({ notice }, "team setting changed");
    } catch (error) {
      log.warn({ err: error }, "could not apply the team setting change");
    }
    if (!gate.acik(GATE_DELAY.awareness)) return;
    try {
      awareness?.tick();
    } catch (error) {
      log.error({ err: error }, "awareness loop error");
    }
    try {
      for (const g of throttleNotifier.tick())
        log.info(
          { pid: g.pid, rol: g.rol, proje: g.proje },
          "throttle: idle job released its slot",
        );
    } catch (error) {
      log.warn({ err: error }, "could not report the throttle release");
    }
  }, AWARENESS_TICK_MS);

  // Onay kartları: Direktör'ün Onaylar sayfasındaki kararları (birleştir / yayınla / düzelt / reddet).
  const approvalTimer = setInterval(() => {
    if (!gate.acik(GATE_DELAY.onay)) return;
    approvalTick(db, {
      kok: env.WORKSPACE_ROOT,
      profil: teamPaths(env.WORKSPACE_ROOT).profile,
      // Koordinatöre giden kart mesajı: kartı açan rolün işini veren koordinatöre (iş sahibi kaydı),
      // kayıt yoksa kartın projesinin oturumuna. Sistem bildirimi olarak gider (kullanıcının sözü
      // gibi görünmez, süren turu bölmez; koordinator-oturumu.ts bildir).
      gonder: (role, text, project, opener) => {
        if (role !== COORDINATOR_ID) return teamLike.submit(role, text);
        return coordinator
          .session(approvalTargetProject(opener, project, readTaskOwners(teamStatus)))
          .notify(text);
      },
      // Onaylanan kartın işi defterde kapanır (iş gidişatı onu "sürüyor" göstermesin).
      closeTask: (card) => {
        const opened = Date.parse(card.createdAt);
        cardApproved(teamStatus, {
          role: card.role!,
          cardOpened: Number.isFinite(opened) ? opened : Date.now(),
          time: Date.now(),
          result: pickText(uiLanguage(db), {
            en: `Approval card #${card.no} approved: ${card.title}`,
            tr: `Onay kartı #${card.no} onaylandı: ${card.title}`,
          }),
        });
      },
      log: (info, message) => log.info(info, message),
    }).catch((error: unknown) => log.error({ err: error }, "approval loop error"));
  }, QUEUE_TICK_MS);

  // Sonucunu yazamadan ölen güncelleme (ör. ortasında uyku) "hata" olarak düşer ve bildirilir.
  const stallCheck = () => {
    try {
      const message = dropStuckUpdate(db, git.head());
      if (message) log.warn({ mesaj: message }, "stuck update was marked as failed");
    } catch (error) {
      log.error({ err: error }, "update stall check error");
    }
  };
  stallCheck();
  const stallTimer = setInterval(stallCheck, 60_000);

  const inhibitor = new SleepInhibitor(resolve(repoRoot, "scripts", "prevent-sleep.ps1"), log);
  log.info(
    {
      tickMs: TICK_MS,
      maxParallel: env.MAX_PARALLEL_TASKS,
      model: env.MODEL_COORDINATOR || "default",
    },
    "coordinator running",
  );

  let busy = false;
  const tick = async () => {
    upsertSetting("coordinator_heartbeat");
    if (busy || !gate.acik(GATE_DELAY.gorev)) return;
    busy = true;
    try {
      await processTick(ctx);
      inhibitor.update(
        hasActiveWork(db) ||
          team.recentlyActive() ||
          team.cleanupWaiting() ||
          coordinator.snapshot().busy,
      );
    } catch (error) {
      log.error({ err: error }, "loop error");
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), TICK_MS);
  void tick();

  // Direktör komutları uzun Claude çağrılarını beklemesin: ayrı ve hızlı döngü.
  let commandsBusy = false;
  const commandTimer = setInterval(() => {
    if (commandsBusy) return;
    commandsBusy = true;
    processCommands(ctx)
      .catch((error: unknown) => log.error({ err: error }, "command loop error"))
      .finally(() => {
        commandsBusy = false;
      });
  }, COMMAND_TICK_MS);

  // Sohbet (ana ekran): görev döngüsünü beklemez, kendi yanıtını ayrı yürütür.
  const chat = new ChatService(ctx);
  const chatTimer = setInterval(() => void chat.tick(), CHAT_TICK_MS);

  // Claude Max kullanım göstergesi: dakikada bir (hatada geri çekilme) ve bir ajan turu bitince
  // (koordinatör ya da ekipten biri meşgulden boşa geçince) tazelenir.
  let usageBusy = false;
  let teamWasBusy = false;
  const usageTick = () => {
    const anyBusy = coordinator.snapshot().busy || team.snapshot().some((u) => u.busy);
    if (teamWasBusy && !anyBusy) usageRefreshSoon(db);
    teamWasBusy = anyBusy;
    if (usageBusy) return;
    usageBusy = true;
    refreshUsageIfDue(db, repoRoot)
      .then((r) => {
        if (r === "hata") log.warn("could not fetch usage data");
      })
      .finally(() => {
        usageBusy = false;
      });
  };
  const usageTimer = setInterval(usageTick, USAGE_TICK_MS);
  usageTick();

  // Büyük dosya yedeği: 24 saatte bir, git dışındaki proje dosyaları depo/ altına.
  let backupBusy = false;
  const backupTimer = setInterval(() => {
    if (backupBusy || !gate.acik(GATE_DELAY.yedek)) return;
    backupBusy = true;
    backupIfDue(db, env.WORKSPACE_ROOT)
      .then((s) => {
        if (s) log.info(s, "large file backup taken");
      })
      .catch((error: unknown) => log.error({ err: error }, "backup error"))
      .finally(() => {
        backupBusy = false;
      });
  }, BACKUP_TICK_MS);

  // Çalışma kopyası kalıntıları (kilit yüzünden silinemeyen eski worktree'ler): saatte bir, asenkron.
  // Taslak temizliği (veri\gecici; taslak-temizligi.ts) günde bir, açık kartların taslaklarına dokunmadan.
  let sweepBusy = false;
  let lastDraft = 0;
  const sweepTick = () => {
    if (sweepBusy) return;
    sweepBusy = true;
    sweepRemnants(env.WORKSPACE_ROOT)
      .then(async (r) => {
        if (r.deleted.length || r.remaining.length)
          log.info(
            { deleted: r.deleted.length, remaining: r.remaining.length },
            "work leftovers swept",
          );
        if (Date.now() - lastDraft < 24 * 60 * 60_000) return;
        lastDraft = Date.now();
        const protectedValue = approvalList(db, { hepsi: true })
          .filter((k) => k.status !== "onaylandi" && k.status !== "reddedildi")
          .map((k) => k.preview)
          .filter((y): y is string => !!y);
        const t = await clearDrafts(teamPaths(env.WORKSPACE_ROOT).scratch, {
          korunan: protectedValue,
        });
        if (t.deleted.length || t.remaining.length)
          log.info({ deleted: t.deleted.length, remaining: t.remaining.length }, "drafts cleaned");
        // Teslim arşivi: 14 günü dolan teslim arşive, arşivde 1 yılı dolan Geri Dönüşüm Kutusu'na.
        const a = await runSubmitArchive(
          env.DB_PATH,
          env.WORKSPACE_ROOT,
          db.select().from(projects).all(),
          protectedValue,
        );
        log.info(
          {
            kuru: a.kuru,
            tasinan: a.tasinan.length,
            geriDonusume: a.geriDonusume.length,
            hata: a.hatalar.length,
          },
          "delivery archive",
        );
      })
      .catch((error: unknown) => log.error({ err: error }, "leftover sweep error"))
      .finally(() => {
        sweepBusy = false;
      });
  };
  const sweepTimer = setInterval(sweepTick, SWEEP_TICK_MS);
  setTimeout(sweepTick, 5 * 60_000).unref();

  // Yazılı toplantılar: her sabah 09:00 (İstanbul) günlük durum, pazartesi haftalık özet.
  let meetingBusy = false;
  const meetingTimer = setInterval(() => {
    if (meetingBusy || !gate.acik(GATE_DELAY.toplanti)) return;
    meetingBusy = true;
    try {
      runDueReminders(db);
    } catch (error) {
      log.error({ err: error }, "could not run the reminder");
    }
    try {
      renewalReminders(db);
    } catch (error) {
      log.error({ err: error }, "could not send the subscription reminder");
    }
    meetingIfDue(ctx)
      .then((k) => {
        if (k) log.info({ kind: k }, "meeting");
      })
      .finally(() => {
        meetingBusy = false;
      });
  }, MEETING_TICK_MS);

  // Günlük özet + iş önerisi: her gün seçilen saatte (varsayılan 12:00) Toplantı > Günlük özet
  // sekmesine tek kart + telefon bildirimi.
  const logSummarizer = new LogSummarizer({
    db,
    profil: teamPaths(env.WORKSPACE_ROOT).profile,
    sorgu: modelQuery(log),
    log,
  });
  // Gündem odağı: sinyallerden kural tabanlı çıkar (model yok); özetten önce güncellenir.
  const focusTracking = new FocusTracking({
    db,
    profil: teamPaths(env.WORKSPACE_ROOT).profile,
    stateDir: teamFolder(dirname(env.DB_PATH)),
    log,
  });
  const logSummaryTimer = setInterval(() => {
    if (!gate.acik(GATE_DELAY.logSummary)) return;
    focusTracking
      .tick()
      .catch((error: unknown) => log.error({ err: error }, "focus tracking error"))
      .then(() => logSummarizer.tick())
      .catch((error: unknown) => log.error({ err: error }, "daily summary error"));
  }, MEETING_TICK_MS);

  // Gelen kutusu: Workspace dışındaki yerel uygulamaların (ör. Video Studio) telefona bildirimleri
  // (veri/gelen-kutusu/*.jsonl). Workspace kapalıyken biriken açılışta iletilir.
  const inbox = dataPlaceResolve(resolve(dirname(env.DB_PATH)), "gelen-kutusu");
  const runInbox = () => {
    try {
      const n = processInbox(db, inbox);
      if (n) log.info({ bildirim: n }, "inbox");
    } catch (error) {
      log.error({ err: error }, "could not process the inbox");
    }
  };
  const inboxTimer = setInterval(runInbox, INBOX_MS);
  setTimeout(runInbox, 15_000);

  // Anlık bildirim: sohbete düşen bildirimler abone cihazlara (sessiz saatler hariç).
  const vapid = ensureVapidKeys(env.DB_PATH);
  let pushBusy = false;
  const pushTimer = setInterval(() => {
    if (pushBusy) return;
    pushBusy = true;
    const prefs = readPreferences(db);
    pushNewNotifications(db, {
      keys: vapid,
      quietHours: prefs.quietHours,
      muted: prefs.mutedNotifications,
    })
      .catch((error: unknown) => log.error({ err: error }, "could not send the notification"))
      .finally(() => {
        pushBusy = false;
      });
  }, PUSH_TICK_MS);

  // Claude Code otomatik yükseltme: günde bir npm kontrolü, sürüm hatasında hemen (claude-surum.ts).
  const claudeRoot = versionFolder() ?? dataPlaceResolve(dirname(env.DB_PATH), "claude-surumleri");
  // Anthropic güncellemeleri (Toplantı > Güncellemeler): sürüm izleyicisinin turunda günde bir kez.
  const paths = teamPaths(env.WORKSPACE_ROOT);
  const systemRoot = placeResolve(env.WORKSPACE_ROOT, "sistem");
  const updateTracking: UpdateTracking = new UpdateTracking({
    dosya: dataPlaceResolve(dirname(env.DB_PATH), UPDATE_FILE),
    fetch: fetchReal,
    sorgu: guncellemeSorgusu(log),
    context: async (): Promise<string> =>
      setupContext({
        teamRules: teamRuleFile(keyedResolve(paths.brain, "veri/beyin", "kurallar"), "ortak.md"),
        profil: paths.profile,
        teknik: memoryPath(systemRoot, MEMORY_FILES.technical),
        lastChanges: await mainEntering(systemRoot, new Date(Date.now() - 30 * 86_400_000)),
        claudeVersion: claudeUpdater.durum().aktif?.cli,
      }),
    dil: () => uiLanguage(db),
    log,
  });
  const claudeUpdater = new ClaudeUpdater({
    logTask: (): Promise<unknown> => updateTracking.tick(),
    kok: claudeRoot,
    npm: realNpm(),
    attempt: tryReal,
    paket: paketExe,
    teamIdle: () => team.bagli && team.snapshot().every((u) => !u.busy),
    notify: (text, urgent) => coordinator.session(null).notify(text, !urgent),
    log,
  });
  const claudeVersionTick = () =>
    gate.acik(GATE_DELAY.claudeVersion) &&
    void claudeUpdater.tick().catch((error: unknown) => {
      log.error({ err: error }, "claude version updater error");
    });
  const claudeVersionTimer = setInterval(claudeVersionTick, 60_000);
  setTimeout(claudeVersionTick, 30_000).unref();

  // Günlük oturum yenileme kaldırıldı (2026-12-11, Yönetici kararı): 05:31'de açık görevli ama turu
  // bitmiş çalışanları da sıfırladı, iş 5+ saat bekledi. Yalnız bağlamı dolan boştaki koordinatör
  // oturumu özetlenip yenilenir.
  const refreshTimer = setInterval(() => {
    if (!gate.acik(GATE_DELAY.refresh)) return;
    try {
      coordinator.tick();
    } catch (error) {
      log.error({ err: error }, "coordinator context refresh error");
    }
  }, MEETING_TICK_MS);

  // Günlük tam test: teslim yalnız etkilenen testleri koşar, gerçek Windows süreç/kilit testleri hiç
  // koşmaz; tam takım günde bir kez 03:00'ten sonra burada koşar, düşerse koordinatöre sağlık uyarısı.
  // Kullanıcı kurulumunda (system → core\vX) koşmaz: kodu orada kimse değiştirmez; deneme kökündeki
  // kurulum da canlı koşunun yanında ikinci bir tam takım başlatıyordu (2026-12-11).
  const fullTestEnabled = installKind(dirname(logicalSystemDir(repoRoot))) !== "user";
  const fullTest = new LogFullTest({
    db,
    log,
    run: () => runFullTest(resolve(repoRoot)),
    bildir: (text) => coordinator.session(null).notify(text),
    logFile: fullTestLogPath(env.LOG_DIR),
  });
  const fullTestTimer = setInterval(() => {
    if (!fullTestEnabled || !gate.acik(GATE_DELAY.refresh)) return;
    try {
      fullTest.tick();
    } catch (error) {
      log.error({ err: error }, "daily full test run error");
    }
  }, MEETING_TICK_MS);

  // Güncelleme sonrası devam: güncelleme anında işi süren çalışanlar kaydedilir, yeni süreç açılınca
  // boşa düştüklerinde "[devam]" mesajı alır (guncelleme-devam.ts).
  const teamStatusFolder = teamFolder(dirname(env.DB_PATH));
  const resume = new UpdateContinue({
    dosya: join(teamStatusFolder, CONTINUE_FILE),
    ekip: team,
    tasks: (id) => openTasks(teamStatusFolder, id) as { project?: string | null }[] | null,
    returned: (id, since) =>
      team
        .messages(Date.now())
        .some(
          (m) =>
            m.sender === id &&
            coordinatorSession(m.recipient) !== undefined &&
            (Date.parse(m.time) || 0) >= since,
        ),
    log,
    lifespanStart: () => gate.openingAni,
  });
  // Kapanış sonrası devam (kapanis.ts): anlık görüntü 5 sn'de bir yazılır; terminal sunucusu değişmişse
  // (bilgisayar kapandı / sunucu çöktü) görüntüde çalışan üyelere tek "[devam]" mesajı gider ve işi
  // veren koordinatöre tek satır bilgi düşer.
  const closingContinue = new UpdateContinue({
    dosya: join(teamStatusFolder, CLOSING_CONTINUE_FILE),
    ekip: team,
    tasks: (id) => openTasks(teamStatusFolder, id) as { project?: string | null }[] | null,
    log,
    isBusy: isClosingBusy,
    // Kapı geç açılırsa devir kaydı eskimesin; açılışta üyelere birer birer (5 sn arayla) gider.
    lifespanStart: () => gate.openingAni,
    perTick: 1,
    sent: (u) => {
      const prefix = envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? "";
      const name = u.koordinator ?? "koordinator";
      const plain = prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name;
      const project = coordinatorSession(plain) ?? null;
      try {
        coordinator.session(project).notify(coordinatorInfo(u), true);
      } catch (error) {
        log.error({ err: error }, "could not report the shutdown continuation to the coordinator");
      }
    },
  });
  const closing = new ClosingWatcher({
    stateDir: teamStatusFolder,
    ekip: team,
    tasks: () => readLedger(teamStatusFolder).tasks,
    worktree: (role, repo) => {
      const path = join(workRoot(env.WORKSPACE_ROOT), role, repo);
      return existsSync(path) ? path : null;
    },
    log,
  });
  const closingTimer = setInterval(() => {
    try {
      closing.tick();
      if (gate.acik(GATE_DELAY.devam)) closingContinue.tick();
    } catch (error) {
      log.error({ err: error }, "shutdown snapshot error");
    }
  }, SNAPSHOT_INTERVAL_MS);
  // Bayat iş (bayat-is-bekcisi.ts): sahibi 3 saattir boşta ve ilerlemesiz açık iş yarıda kapanır,
  // işi veren koordinatöre tek satır gider. 15 dk boşta kalan açık iş için önce bir kez haber verilir.
  const idleTaskNotified = new Map<number, number>();
  const staleTick = () => {
    if (!gate.acik(GATE_DELAY.awareness)) return;
    try {
      const closedTasks = staleTaskTick({
        stateDir: teamStatusFolder,
        bagli: () => team.bagli,
        members: () => team.snapshot(),
        heavyRoles: () => {
          const p = panelData();
          return new Set([...p.calisan, ...p.sirada].flatMap((a) => (a.rol ? [a.rol] : [])));
        },
        workMs: WORKING_MS,
        idleNotified: idleTaskNotified,
        merged: (is) => {
          const repo = taskRepoPath(env.WORKSPACE_ROOT, is.project, is.repo);
          return repo ? mergedBranch(repo, is) : null;
        },
        notify: (is, text, silent, general) => {
          const prefix = envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? "";
          const plain =
            prefix && is.coordinator.startsWith(prefix)
              ? is.coordinator.slice(prefix.length)
              : is.coordinator;
          // İşi veren oturum (genel: null); ad tanınmazsa işin projesi.
          const session = coordinatorSession(plain);
          const target = session === undefined ? is.project : session;
          coordinator.session(target).notify(text, silent);
          // Boşta bildirimi genel koordinatöre de (işi veren proje oturumuysa; aynı oturuma iki kez gitmez).
          if (general && target !== null) coordinator.session(null).notify(text, silent);
        },
      });
      for (const is of closedTasks)
        log.info({ no: is.no, rol: is.role }, "stale task closed itself as interrupted");
    } catch (error) {
      log.error({ err: error }, "stale task watcher error");
    }
  };
  const staleTimer = setInterval(staleTick, STALE_TICK_MS);
  // Limit sonrası devam (limit-devam.ts): kullanım limitinde kalan çalışan/koordinatör oturumu
  // sıfırlanma + 5 dk'da hâlâ takılıysa "[Sistem] … devam et" mesajı alır; genel koordinatöre özet düşer.
  const limitFinders = new Map<string, SessionFileFinder>();
  const limitWatcher = new LimitWatcher({
    dosya: stateFile(teamStatusFolder, LIMIT_FILE),
    oturumlar: () =>
      teamLimitSessions({
        oturumlar: () => readSessions(teamStatusFolder),
        recordPath: (id, sid) => {
          let b = limitFinders.get(id);
          if (!b) limitFinders.set(id, (b = new SessionFileFinder(team.workspaceRoot)));
          return b.yol(sid, Date.now());
        },
        members: () => team.snapshot(),
        sendToMember: (id, text) => team.submit(id, text),
        coordinator: (key) => {
          const slug = key.includes("@") ? key.slice(key.indexOf("@") + 1) : null;
          const current = coordinator.hepsi().find((o) => o.anahtar === key);
          return {
            busy: current?.snapshot().busy ?? false,
            notify: (text) => {
              const o = coordinator.session(slug);
              return o.anahtar === key && o.notify(text);
            },
          };
        },
        name: (id) =>
          id === COORDINATOR_ID
            ? "Coordinator"
            : id.startsWith(`${COORDINATOR_ID}@`)
              ? `Coordinator (${id.slice(COORDINATOR_ID.length + 1)})`
              : roleLabel(id),
      }),
    notify: (text) => coordinator.session(null).notify(text, true),
    log,
  });
  const limitTimer = setInterval(() => {
    if (!gate.acik(GATE_DELAY.devam)) return;
    try {
      limitWatcher.tick();
    } catch (error) {
      log.error({ err: error }, "limit resume watcher error");
    }
  }, LIMIT_TICK_MS);
  // Önceki süreç elle güncellemede süren koordinatör turlarını kestiyse: oturumlara görünür not düşer,
  // model aynı oturumla kaldığı yerden sürdürür.
  gate.onOpen(() => {
    try {
      const n = notifyInterrupted(join(teamStatusFolder, INTERRUPTED_FILE), (project, text) =>
        coordinator.session(project).notify(text),
      );
      if (n)
        log.info({ oturum: n }, "coordinator turns interrupted by the live update were reported");
    } catch (error) {
      log.error({ err: error }, "could not read the interrupted-turn record");
    }
  }, GATE_DELAY.devam);
  // Canlı güncelleme: main ilerleyince uygun anda koordinatör (gerekirse web) yeni kodla açılır.
  const L = (en: string, tr: string) => pickText(uiLanguage(db), { en, tr });
  const busyAuto = (): string | null => {
    if (openVoiceConnections() > 0) return L("a voice conversation is open", "sesli konuşma açık");
    const k = coordinator.snapshot();
    if (k.busy) return L("the coordinator is working", "koordinatör çalışıyor");
    if (k.lastOutputAt && Date.now() - k.lastOutputAt < LIVE_SILENCE_MS)
      return L("the coordinator just worked", "koordinatör az önce çalıştı");
    // Çalışan üye birazdan koordinatöre yazabilir; yeniden başlarken mesaj kaybolmasın.
    if (team.snapshot().some((u) => u.busy))
      return L("a team member is working", "ekipte çalışan üye var");
    if (runningQueueItem(db)) return L("a task is running in the queue", "kuyrukta süren iş var");
    if (hasActiveWork(db)) return L("a task is in progress", "süren görev var");
    if (approvalProcessing())
      return L("an approved merge is in progress", "onaylı birleştirme sürüyor");
    return null;
  };
  // "Güncelle" düğmesi: ekip terminalleri ayrı süreçte, beklenmez; yalnız bu süreçte kesilecek işler.
  const busyManual = (): string | null => {
    if (openVoiceConnections() > 0) return L("a voice conversation is open", "sesli konuşma açık");
    if (runningQueueItem(db)) return L("a task is running in the queue", "kuyrukta süren iş var");
    if (hasActiveWork(db)) return L("a task is in progress", "süren görev var");
    if (approvalProcessing())
      return L("an approved merge is in progress", "onaylı birleştirme sürüyor");
    return null;
  };
  // Koordinatör oturumlarının süren turu en fazla 2 dk beklenir, sonra kesilir (kesilenler aşağıda).
  const coordinatorBusy = () =>
    coordinator.snapshot().busy ? L("the coordinator is working", "koordinatör çalışıyor") : null;
  /** Yeniden başlatmadan önce: süren turlar ve devam kaydı (yeni koordinatör kaldığı yerden sürdürür). */
  const beforeRestart = (target: string) => {
    try {
      resume.kaydet(target);
    } catch (error) {
      log.error({ err: error }, "could not write the update continuation record");
    }
    try {
      const interrupted = coordinator
        .hepsi()
        .filter((o) => o.snapshot().busy)
        .map((o) => o.project ?? null);
      saveInterrupted(join(teamStatusFolder, INTERRUPTED_FILE), interrupted, target);
      if (interrupted.length)
        log.warn({ kesilen: interrupted }, "live update: interrupting running coordinator turns");
    } catch (error) {
      log.error({ err: error }, "could not write the interrupted-turn record");
    }
  };
  const live = new LiveUpdate({
    git: liveGit,
    ...(rollback ? { running: git.head(), failedTarget: rollback.target } : {}),
    log,
    busy: busyAuto,
    busyManual,
    coordinatorBusy,
    lastRecord: () => lastUpdateRecord(db),
    apply: (request) => {
      recordUpdate(
        db,
        "suruyor",
        pickText(uiLanguage(db), {
          en: "The new version is going live; terminals stay open.",
          tr: "Yeni sürüm canlıya alınıyor; terminaller açık kalıyor.",
        }),
        request.hedef.slice(0, 7),
      );
      beforeRestart(request.hedef);
      startLiveUpdate(request, liveRoot);
    },
  });
  // Sürüm klasörü düzeni (kullanıcı kurulumu, Mensyn Aşama 3): güncelleme etiketten, yalnız elle istekle.
  const coreRoot = dirname(logicalSystemDir(repoRoot));
  const coreOutput = logFile(env.LOG_DIR, "core-update-output.log");
  const coreViewer = isCoreLayout(coreRoot) ? coreView(coreRoot) : null;
  const core = coreViewer
    ? new CoreUpdate({
        log,
        view: coreViewer.view,
        autoFetch: () => updateCheckEnabled(),
        fetch: async () => {
          fetchTags(coreRoot);
          coreViewer.refresh();
        },
        bodies: (from, to) => releaseBodies(coreRoot, from, to),
        busyManual,
        coordinatorBusy,
        integrity: () => checkIntegrity(coreRoot),
        apply: (kind, target) => {
          if (kind === "restore") {
            recordUpdate(
              db,
              "suruyor",
              pickText(uiLanguage(db), {
                en: `Restoring the clean Mensyn ${target}; services restart for a moment.`,
                tr: `Temiz Mensyn ${target} geri yükleniyor; servisler kısa süre yeniden başlıyor.`,
              }),
              target,
            );
            beforeRestart(target);
            startCoreScript(coreRoot, ["restore"], coreOutput);
            return;
          }
          recordUpdate(
            db,
            "suruyor",
            pickText(uiLanguage(db), {
              en: `Mensyn ${target} is being prepared; the current version keeps running.`,
              tr: `Mensyn ${target} hazırlanıyor; çalışan sürüm devam ediyor.`,
            }),
            target,
          );
          beforeRestart(target);
          startCoreScript(
            coreRoot,
            ["update", ...(kind === "rollback" ? ["--rollback"] : ["--to", target])],
            coreOutput,
          );
        },
        recover: () => startCoreScript(coreRoot, ["recover", "--restart"], coreOutput),
      })
    : null;
  if (core) log.info({ root: coreRoot }, "core update: version-folder layout");
  // Kurulum tipi (Mensyn): user / developer / maintainer; Ayarlar > Sürüm'de görünür.
  const kind = core ? "user" : installKind(coreRoot);
  const liveTimer = setInterval(() => {
    try {
      if (core) {
        if (takeManualRequest(db)) core.request("update");
        if (deleteSetting(db, CORE_ROLLBACK_REQUEST_KEY)) core.request("rollback");
        if (deleteSetting(db, CORE_RESTORE_REQUEST_KEY)) core.request("restore");
        core.tick();
        writeVersionStatus(db, core.ozet());
        if (gate.acik(GATE_DELAY.devam)) resume.tick();
        return;
      }
      // Geri alınan güncellemenin nedeni koordinatöre bir kez yazılır (oturum hazır olunca).
      if (rollback && !rollbackNotified(rollback)) {
        if (coordinator.submit(rollbackNotice(rollback, uiLanguage(db)), null)) {
          markRollbackNotified(rollback);
          log.info("rollback reason sent to the coordinator");
        }
      }
      if (takeManualRequest(db)) {
        log.info("live update: the owner pressed Update");
        live.request();
      }
      // Kendiliğinden güncelleme kapı açılınca; Güncelle düğmesi (elle istek) arayüzden gelir, beklemez.
      if (gate.acik(GATE_DELAY.canli) || live.ozet().status === "istendi") live.tick();
      if (deleteSetting(db, CORE_RESTORE_REQUEST_KEY))
        log.warn("core restore requested outside a user install; ignored");
      writeVersionStatus(db, { ...live.ozet(), install: { kind } });
      if (gate.acik(GATE_DELAY.devam)) resume.tick();
    } catch (error) {
      log.error({ err: error }, "live update error");
    }
  }, LIVE_TICK_MS);

  // Terminal sunucusu sağlığı: canlı güncelleme sunucuyu yeniden başlatmaz; kodu ya da okuduğu dosyalar
  // eskidiyse ekip boşa çıkınca oturumlar sürdürülerek yenilenir. Açılamayan / uzun kapalı terminal ve
  // ulaşılamayan sunucu genel koordinatöre sağlık uyarısıyla bildirilir (terminal-server-health.ts).
  const serverHealth = new TerminalServerHealth({
    team,
    log,
    notify: (text) => coordinator.session(null).notify(text),
    busy: () => (approvalProcessing() ? "an approved merge is in progress" : null),
    outputLog: logFile(env.LOG_DIR, "terminal-sunucusu.cikti.log"),
  });
  const serverHealthTimer = setInterval(() => {
    if (!gate.acik(GATE_DELAY.refresh)) return;
    try {
      serverHealth.tick();
    } catch (error) {
      log.error({ err: error }, "terminal server health error");
    }
  }, 30_000);

  const shutdown = (signal: string) => {
    log.info({ signal }, "shutting down");
    expectClaudeExit();
    clearInterval(timer);
    clearInterval(commandTimer);
    clearInterval(chatTimer);
    clearInterval(usageTimer);
    clearInterval(backupTimer);
    clearInterval(sweepTimer);
    clearInterval(meetingTimer);
    clearInterval(logSummaryTimer);
    clearInterval(inboxTimer);
    clearInterval(pushTimer);
    clearInterval(refreshTimer);
    clearInterval(fullTestTimer);
    clearInterval(claudeVersionTimer);
    clearInterval(queueTimer);
    clearInterval(activityTimer);
    clearInterval(bekleyenTimer);
    clearInterval(awarenessTimer);
    clearInterval(approvalTimer);
    clearInterval(stallTimer);
    clearInterval(liveTimer);
    clearInterval(serverHealthTimer);
    clearInterval(closingTimer);
    clearInterval(staleTimer);
    clearInterval(limitTimer);
    clearInterval(gateTimer);
    inhibitor.stop();
    terminalServer.close();
    coordinator.stop();
    earlyResponder.kapat();
    // Terminaller terminal sunucusunda sürer; yalnızca bağlantı kapanır.
    team.stop();
    sqlite.close();
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
