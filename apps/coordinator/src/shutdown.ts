// Bilgisayar kapanınca yarım kalan işin sürmesi (2026-11-24).
// 1) Anlık görüntü: koordinatör birkaç saniyede bir hangi üyenin çalıştığını ve elindeki işi
//    (iş no, proje, worktree) ekip klasörüne atomik yazar; görüntü bağlı olunan terminal sunucusunun
//    kimliğini (pid + açılış anı) taşır.
// 2) Devam: bağlanılan sunucu görüntüdekinden farklıysa (bilgisayar kapandı ya da sunucu çöktü,
//    oturumlar --resume ile boşta açıldı) görüntüde çalışan her üyeye tek "[devam]" mesajı gider
//    (guncelleme-devam.ts ile; üye açılıp sessizleşince). Koordinatör yalnız yeniden başladıysa
//    sunucu aynıdır, oturumlar sürmektedir: hiçbir şey gitmez. Boştaki üye uyandırılmaz.
// 3) Düzgün kapanış işareti (`ekip kapanis`): çalışanlar WIP commit + devir notu bırakıp "hazır"
//    der; işaret hazır olanları yazar, açılışta bunlara devir notundan sürdürme mesajı gider.
// 4) Windows oturum sonu (Electron session-end) yalnız küçük bir işaret bırakır (mesaj metni için).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { stateFile } from "@workspace/shared/yerlesim";
import {
  storedRead,
  storedWrite,
  SHUTDOWN_SNAPSHOT_KEYS,
  SHUTDOWN_MARKER_KEYS,
  CONTINUE_RECORD_KEYS,
  type KeyTable,
} from "@workspace/shared";
import type { TeamAction } from "@workspace/db";
import { OPEN_STATES, type TaskRecord } from "./team/task-ledger";
import type { ContinueRecord, ContinueMember, Member as DevamUye } from "./update-resume";

const COORDINATOR_ROLE = "koordinator";

/** kapanis-windows.json: masaüstü uygulaması yazar (yeniden başlamaz); `zaman` ya da `time`. */
const WINDOWS_MARKER_KEYS: KeyTable = { zaman: "time" };
export const SNAPSHOT_FILE = "kapanis-anlik.json";
export const MARK_FILE = "kapanis-isareti.json";
export const WINDOWS_MARKER = "kapanis-windows.json";
export const CLOSING_CONTINUE_FILE = "kapanis-devam.json";
/** Anlık görüntü yazma aralığı (koordinatörün canlı güncelleme döngüsüyle aynı tikte). */
export const SNAPSHOT_INTERVAL_MS = 5_000;
/** Bundan eski görüntü ya da işaret yok sayılır (bilgisayar günlerce kapalı kaldıysa iş bayattır). */
export const SNAPSHOT_LIFETIME_MS = 12 * 60 * 60_000;
/** Kapanış işareti yazıldı ama sunucu bu süre sonra hâlâ aynıysa kapanış yapılmamıştır: işaret silinir. */
export const MARK_CANCEL_MS = 10 * 60_000;

export interface SnapshotTask {
  no: number;
  proje: string | null;
  konu: string | null;
  koordinator: string;
  depo: string | null;
  worktree: string | null;
}

export interface SnapshotMember {
  id: string;
  /** Tur sürüyor (araç çalışıyor, izin ya da soru kartı bekliyor). */
  calisiyor: boolean;
  eylem: TeamAction["kind"] | null;
  is: SnapshotTask | null;
}

export interface Snapshot {
  surum: 1;
  zaman: number;
  koordinatorPid: number;
  /** Terminal sunucusu kimliği: `<pid>@<açılış ISO>`. */
  sunucu: string;
  uyeler: SnapshotMember[];
}

export interface MarkMember {
  id: string;
  hazir: boolean;
  devirNotu: boolean | null;
}

export interface ClosingMarker {
  zaman: number;
  sunucu: string | null;
  uyeler: MarkMember[];
}

export interface MemberInput {
  id: string;
  busy: boolean;
  action?: { kind: TeamAction["kind"] } | undefined;
}

export const serverIdentity = (b: { pid: number; baslangic: string }): string =>
  `${b.pid}@${b.baslangic}`;

/** Üye çalışıyor sayılır: tur sürüyor ya da tur içinde izin/soru kartında bekliyor. */
export function isRunning(u: MemberInput): boolean {
  return u.busy || u.action?.kind === "onay" || u.action?.kind === "cevap";
}

/** Rolün en son açık işi (defterden). */
export function openTask(tasks: readonly TaskRecord[], role: string): TaskRecord | null {
  let son: TaskRecord | null = null;
  for (const k of tasks)
    if (k.role === role && OPEN_STATES.has(k.status) && (!son || k.givenAt > son.givenAt)) son = k;
  return son;
}

export function generateSnapshot(g: {
  uyeler: readonly MemberInput[];
  isler: readonly TaskRecord[];
  worktree: (role: string, repo: string) => string | null;
  sunucu: string;
  zaman: number;
  pid: number;
}): Snapshot {
  return {
    surum: 1,
    zaman: g.zaman,
    koordinatorPid: g.pid,
    sunucu: g.sunucu,
    uyeler: g.uyeler
      .filter((u) => u.id !== COORDINATOR_ROLE)
      .map((u) => {
        const k = openTask(g.isler, u.id);
        return {
          id: u.id,
          calisiyor: isRunning(u),
          eylem: u.action?.kind ?? null,
          is: k
            ? {
                no: k.no,
                proje: k.project,
                konu: k.topic,
                koordinator: k.coordinator,
                depo: k.repo,
                worktree: k.repo ? g.worktree(u.id, k.repo) : null,
              }
            : null,
        };
      }),
  };
}

/** Geçici dosyaya yazıp yeniden adlandırır: kapanış yazmanın ortasına düşse de dosya bozulmaz. */
export function writeAtomic(file: string, data: unknown, table?: KeyTable): void {
  const temporary = `${file}.${process.pid}.tmp`;
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeFileSync(temporary, JSON.stringify(table ? storedWrite(data, table) : data, null, 2));
  renameSync(temporary, file);
}

export function readJson<T>(file: string, table?: KeyTable): T | null {
  if (!existsSync(file)) return null;
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return (table ? storedRead(raw, table) : raw) as T;
  } catch {
    return null;
  }
}

export type ClosingReason = "planli" | "bilgisayar" | "sunucu";

function isEki(is: SnapshotTask | null): string {
  if (!is) return "";
  const part = [`task #${is.no}`];
  if (is.worktree) part.push(`worktree ${is.worktree}`);
  return ` (${part.join(", ")})`;
}

export function closingMessage(reason: ClosingReason, is: SnapshotTask | null): string {
  const label = is?.proje ? `[${is.proje}] ` : "";
  const son =
    " When you finish, report back to the coordinator; if the task was already finished and you reported the result, do nothing.";
  if (reason === "planli")
    return (
      `${label}[devam] The computer was restarted${isEki(is)}. Before it shut down you left a WIP commit and the ` +
      `.memory\\status.md handoff note: read the note, check your worktree (git status), and ` +
      `resume the task where you left off.${son}`
    );
  const bas =
    reason === "sunucu"
      ? "The terminal server shut down unexpectedly and was restarted"
      : "The computer was shut down";
  return (
    `${label}[devam] ${bas}${isEki(is)}. Check your worktree (git status, a half-done rebase) and any ` +
    `command that may have been cut off, then continue where you left off.${son}`
  );
}

export interface ClosingDecision {
  neden: "planli" | "plansiz";
  uyeler: ContinueMember[];
}

/**
 * Saf: bağlanılan sunucu görüntüdekinden farklıysa devam edecek üyeler. Görüntü yok, aynı sunucu ya da
 * görüntü eskiyse null. `ayniSurec`: görüntüyü bu koordinatör süreci yazdı (yalnız sunucu yeniden açıldı).
 */
export function closingDecision(g: {
  anlik: Snapshot | null;
  isaret: ClosingMarker | null;
  windows: { zaman: number } | null;
  sunucu: string;
  now: number;
  ayniSurec: boolean;
}): ClosingDecision | null {
  const { anlik: snapshot, now } = g;
  if (!snapshot || snapshot.sunucu === g.sunucu) return null;
  if (now - snapshot.zaman > SNAPSHOT_LIFETIME_MS) return null;
  const mark =
    g.isaret && g.isaret.sunucu === snapshot.sunucu && now - g.isaret.zaman <= SNAPSHOT_LIFETIME_MS
      ? g.isaret
      : null;
  // Windows oturum sonu işareti son görüntüden sonra (en fazla bir dakika önce) yazılmış olmalı.
  const windowsFresh = g.windows !== null && g.windows.zaman >= snapshot.zaman - 60_000;
  const unplanned: ClosingReason = g.ayniSurec && !windowsFresh ? "sunucu" : "bilgisayar";
  const ready = new Set(mark?.uyeler.filter((u) => u.hazir).map((u) => u.id) ?? []);
  const marked = new Set(mark?.uyeler.map((u) => u.id) ?? []);
  const members: ContinueMember[] = [];
  for (const u of snapshot.uyeler) {
    if (u.id === COORDINATOR_ROLE) continue;
    // Boştaki üye uyandırılmaz: ne çalışıyordu ne de kapanış komutunda hazırlandı.
    if (!u.calisiyor && !marked.has(u.id)) continue;
    const reason: ClosingReason = ready.has(u.id) && !u.calisiyor ? "planli" : unplanned;
    members.push({
      id: u.id,
      proje: u.is?.proje ?? null,
      isli: u.is !== null,
      mesaj: closingMessage(reason, u.is),
      koordinator: u.is?.koordinator ?? null,
      isNo: u.is?.no ?? null,
    });
  }
  return { neden: mark ? "planli" : "plansiz", uyeler: members };
}

/**
 * Kapanış devamında meşguliyet: kapanmadan kalan yarım tur (çözülmemiş araç çağrısı, soru kartı)
 * yeniden açılan oturumun konuşma kaydında 15 dk'ya dek "çalışıyor" görünür; yalnız kayıt anından (yeni
 * terminal sunucusunun açılışı) sonra başlayan etkinlik sayılır. Ekranda şimdi duran izin istemi her zaman meşguldür.
 */
export function isClosingBusy(u: DevamUye, record: { zaman: number }): boolean {
  if (u.action?.kind === "onay") return true;
  if (!u.busy && u.action?.kind !== "cevap") return false;
  const t = Date.parse(u.action?.time ?? "");
  return !Number.isFinite(t) || t >= record.zaman;
}

/** Koordinatöre giden tek satır. */
export function coordinatorInfo(u: ContinueMember): string {
  const who = `${u.id}${u.isNo ? ` (#${u.isNo})` : ""}`;
  // Kapanıştan önce yazılmış kayıt eski (Türkçe) metni taşıyabilir.
  if (
    u.mesaj?.includes("[devam] The computer was restarted") ||
    u.mesaj?.includes("[devam] Bilgisayar yeniden açıldı")
  )
    return `[devam] ${who} left a handoff note before shutdown; told to resume from the note.`;
  return `[devam] ${who} was cut off when the computer shut down; told to resume where it left off.`;
}

export interface ClosingWatcherDependency {
  stateDir: string;
  ekip: {
    readonly bagli: boolean;
    readonly sunucu: { pid: number; baslangic: string } | null;
    snapshot(): MemberInput[];
  };
  tasks: () => readonly TaskRecord[];
  worktree: (role: string, repo: string) => string | null;
  log: { info(o: object, m: string): void; warn(o: object, m: string): void };
  now?: () => number;
  pid?: number;
}

/** Koordinatörde periyodik: kapanışı fark eder, devam kaydını yazar, görüntüyü tazeler. */
export class ClosingWatcher {
  private checked: string | null = null;

  constructor(private readonly d: ClosingWatcherDependency) {}

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private get pid(): number {
    return this.d.pid ?? process.pid;
  }

  private yol(name: string): string {
    return stateFile(this.d.stateDir, name);
  }

  /** Bir tik: değişen sunucu için devam kaydı (sunucu başına bir kez), ardından yeni görüntü. */
  tick(): ClosingDecision | null {
    const b = this.d.ekip.sunucu;
    // Bağlı değilken görüntü yazılmaz: kopan sunucunun son görüntüsü korunur.
    if (!this.d.ekip.bagli || !b) return null;
    const server = serverIdentity(b);
    let decision: ClosingDecision | null = null;
    if (this.checked !== server) {
      decision = this.check(server);
      this.checked = server;
    }
    this.continueMarker(server);
    writeAtomic(
      this.yol(SNAPSHOT_FILE),
      generateSnapshot({
        uyeler: this.d.ekip.snapshot(),
        isler: this.d.tasks(),
        worktree: this.d.worktree,
        sunucu: server,
        zaman: this.now,
        pid: this.pid,
      }),
      SHUTDOWN_SNAPSHOT_KEYS,
    );
    return decision;
  }

  private check(server: string): ClosingDecision | null {
    const snapshot = readJson<Snapshot>(this.yol(SNAPSHOT_FILE), SHUTDOWN_SNAPSHOT_KEYS);
    if (!snapshot || snapshot.sunucu === server) return null;
    const now = this.now;
    const decision = closingDecision({
      anlik: snapshot,
      isaret: readJson<ClosingMarker>(this.yol(MARK_FILE), SHUTDOWN_MARKER_KEYS),
      windows: readJson<{ zaman: number }>(this.yol(WINDOWS_MARKER), WINDOWS_MARKER_KEYS),
      sunucu: server,
      now,
      ayniSurec: snapshot.koordinatorPid === this.pid,
    });
    // Önce devam kaydı, sonra işaretler silinir; görüntü en son (tick) yenilenir. Arada çökerse bir
    // sonraki açılış aynı kararı yeniden yazar (aynı içerik, tek mesaj).
    if (decision?.uyeler.length) {
      // Kayıt anı yeni sunucunun açılışıdır: ondan önceki tur kapanmadan kalmadır (kapanisMesgulMu).
      const opening = Date.parse(this.d.ekip.sunucu?.baslangic ?? "");
      const record: ContinueRecord = {
        pid: this.pid,
        zaman: Number.isFinite(opening) && opening <= now ? opening : now,
        hedef: `kapanis:${decision.neden}`,
        uyeler: decision.uyeler,
        ayniSurec: true,
      };
      writeAtomic(this.yol(CLOSING_CONTINUE_FILE), record, CONTINUE_RECORD_KEYS);
      this.d.log.info(
        {
          uyeler: decision.uyeler.map((u) => u.id),
          neden: decision.neden,
          eski: snapshot.sunucu,
          yeni: server,
        },
        "shutdown: terminal server changed, working members will resume",
      );
    } else if (!decision) {
      this.d.log.info(
        { age: Math.round((now - snapshot.zaman) / 60_000), eski: snapshot.sunucu },
        "shutdown: old snapshot ignored",
      );
    } else
      this.d.log.info({ eski: snapshot.sunucu }, "shutdown: server changed, no member was working");
    rmSync(this.yol(MARK_FILE), { force: true });
    rmSync(this.yol(WINDOWS_MARKER), { force: true });
    return decision;
  }

  /** Kapanış komutu çalıştı ama bilgisayar kapanmadı: işaret bir süre sonra silinir. */
  private continueMarker(server: string): void {
    const windows = readJson<{ zaman: number }>(this.yol(WINDOWS_MARKER), WINDOWS_MARKER_KEYS);
    if (windows && this.now - windows.zaman > MARK_CANCEL_MS)
      rmSync(this.yol(WINDOWS_MARKER), { force: true });
    const mark = readJson<ClosingMarker>(this.yol(MARK_FILE), SHUTDOWN_MARKER_KEYS);
    if (!mark) return;
    if (mark.sunucu !== server || this.now - mark.zaman > MARK_CANCEL_MS) {
      if (mark.sunucu === server)
        this.d.log.info(
          {},
          "shutdown: computer did not shut down after the marker, marker removed",
        );
      rmSync(this.yol(MARK_FILE), { force: true });
    }
  }
}
