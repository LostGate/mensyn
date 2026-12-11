// İş değişiminde oturum sıfırlama (2026-10-19): koordinatör (genel ya da proje) bir çalışana yeni iş
// gönderirken, çalışanın önceki işi bittiyse ve yeni iş başka bir proje ya da başka bir işse, mesaj
// teslim edilmeden önce çalışandan kısa devir notu istenir, oturumu yeni oturumla açılır, mesaj ondan
// sonra gider. Bağlam boyutuna bakılmaz: eski işin geçmişi yeni işte her adımda yeniden okunup kullanımı
// yiyordu (oyun-projesi koordinatörü 150k'lık Çalışan 1'e iş verdi, limit doldu).
// Sıfırlama yok: aynı işin devamı ([devam] etiketi, düzelt notu, onay kartı revizesi, aynı konu) ya da
// çalışan meşgul (işin ortası), aynı proje etiketiyle gelen ve konusu değişmeyen mesaj (çalışan o işi
// henüz teslim etmediyse: genel + proje koordinatörü aynı işi takip ederken biri [devam] yazmayı
// unuttu, 02:39 olayı). Teslim = koordinatöre (genel ya da proje) mesaj ya da `calisma teslim`. Gerçekten farklı proje/konu ya da önceki iş
// bilinmiyorsa sıfırlanır. Kanca: koordinator-oturumu.ts (PreToolUse,
// SendMessage); SDK mesajı kanca bitene kadar bekletir.
import { stepsExtract, roleIdentity, isWorkerId } from "@workspace/shared";
import { sessionName } from "./activity";
import { ruleTitle } from "./task-title";
import type { TaskRecord, AssignTaskInput } from "./task-ledger";
import { type TaskOwner, coordinatorProject } from "./task-owner";
import type { MemberStatus } from "./terminal-server";

export interface TaskInfo {
  /** Mesajın başındaki `[<proje>]` etiketi (küçük harf); yoksa null. */
  project: string | null;
  /** `calisma ac <depo> <konu>` içindeki depo ve konu; yoksa null. */
  depo: string | null;
  konu: string | null;
  /** Mesaj aynı işin devamı olduğunu söylüyor mu ([devam], düzelt notu, kart revizesi). */
  devam: boolean;
  /** Mesajın başındaki etiketlerden biri `[devam]` (yalnız metin kalıbı değil, açık etiket). */
  continueLabel: boolean;
}

// "hatayı düzelt" yeni iş olabilir: yalnız açık işaretler (DÜZELTME, düzelt notu, revize, kart no).
// İngilizce karşılıkları da (dil geçişi #142): request changes, fix note, revision, card #n, --card.
const CONTINUE_PATTERN =
  /d[üu]zeltme\b|d[üu]zelt notu|\brevize|\bkart\s*#?\s*\d+|--kart\b|işin devamı|request(?:ed)? changes|\bfix note|\brevision\b|\bcard\s*#\s*\d+|--card\b|continuation of the same task/i;
/**
 * `[devam]` yalnız mesajın başındaki etiketlerden biriyse sayılır (`[proje] [devam] …`,
 * `[Workspace] [devam] …`). Metnin içinde geçen "[devam]" (ör. kurala atıf: "[devam] yazmayı unutma")
 * yeni işi devam sanıp sıfırlamayı atlatıyordu.
 */
const CONTINUE_LABEL = /^\s*(?:\[[^\]\n]*\]\s*)*?\[(?:devam|continue)\]/i;

export function taskInfo(text: string): TaskInfo {
  // `[devam]`/`[devral]` proje değildir; ardından gelen etiket (`[devral] [workspace] …`) projedir.
  // Sistem öneki (`[Mensyn]`; eski oturumlarda `[Workspace]`) çalışanın mesajında proje etiketi değildir.
  const body = text.replace(/^\s*\[mensyn\]\s*/i, "");
  const labels = /^\s*\[([^\]\s]+)\](?:\s*\[([^\]\s]+)\])?/.exec(body);
  const first = labels?.[1]?.toLocaleLowerCase("tr") ?? null;
  const second = labels?.[2]?.toLocaleLowerCase("tr") ?? null;
  const guideline = (e: string | null) =>
    e === "devam" || e === "devral" || e === "continue" || e === "take-over";
  const project = !guideline(first) ? first : second && !guideline(second) ? second : null;
  const open = /(?:calisma\s+ac|work\s+open)\s+(\S+)\s+([A-Za-z0-9._-]+)/.exec(text);
  const continueLabel = CONTINUE_LABEL.test(text);
  return {
    project: project,
    depo: open?.[1]?.toLowerCase() ?? null,
    konu: open?.[2]?.toLowerCase() ?? null,
    devam: continueLabel || CONTINUE_PATTERN.test(text),
    continueLabel: continueLabel,
  };
}

/** Çalışana en son verilen iş (sistemin gördüğü). */
export interface LastTask extends TaskInfo {
  time: number;
}

/** Bu kadar küçük bağlam yeni açılmış oturumdur; sıfırlamaya gerek yok. */
export const FRESH_CONTEXT = 40_000;

export type Decision = { kind: "ilet"; neden: string } | { kind: "sifirla"; neden: string };

/** Saf karar: çalışanın son işi, yeni mesaj ve anlık durumu → ilet ya da önce sıfırla. */
export function taskChangeDecision(
  last: LastTask | null,
  fresh: TaskInfo,
  member: Pick<MemberStatus, "open" | "busy" | "context" | "lastDelivery" | "waiting">,
  /** Mesaj gelmeden önce defterde açık işi (verildi/calisiyor/bekliyor) var mıydı. */
  openTask = false,
): Decision {
  if (!member.open) return { kind: "ilet", neden: "terminal closed" };
  if (member.busy) return { kind: "ilet", neden: "worker busy (mid-task)" };
  // Turu bitti ama ağır/arka plan işi sürüyor: sıfırlama oturumla birlikte işi de kapatırdı.
  if (member.waiting && member.waiting.kind !== "task")
    return { kind: "ilet", neden: "worker waiting on a running job" };
  // Defterde açık iş: turu bitmiş olsa da işin bağlamı oturumda; sıfırlanmaz (2026-12-11, Yönetici
  // kararı: Luna #227 / Bolt #243 boşta sayılıp sıfırlandı, iş 5+ saat bekledi).
  if (openTask) return { kind: "ilet", neden: "open task in the ledger" };
  // Baştaki [devam] koordinatörün açık kararıdır: son kaydın projesi farklı olsa da oturum kalır
  // (çalışan iki projede açık iş tutabilir; 2026-11-16 çalışan: [workspace] [devam] iki kez sıfırladı).
  if (fresh.continueLabel) return { kind: "ilet", neden: "explicit [continue] tag" };
  const sameProject = !last || !fresh.project || !last.project || last.project === fresh.project;
  if (last && sameProject && fresh.konu && last.konu === fresh.konu && last.depo === fresh.depo)
    return { kind: "ilet", neden: "continuation of the same task (same topic)" };
  if (fresh.devam && sameProject && (last || fresh.konu === null))
    return { kind: "ilet", neden: "continuation of the same task" };
  // Aynı proje, konu değişmiyor: çalışan son mesajdan sonra teslim etmediyse (koordinatöre "bitti"
  // ya da `calisma teslim`) iş sürüyor. Teslim edip boşa düştüyse [devam]'sız mesaj yeni iştir.
  if (
    last?.project &&
    fresh.project === last.project &&
    (!fresh.konu || fresh.konu === last.konu)
  ) {
    const submit = member.lastDelivery ? Date.parse(member.lastDelivery) : NaN;
    if (!(submit >= last.time))
      return { kind: "ilet", neden: "same project, task not yet delivered" };
  }
  if (!last && member.context != null && member.context < FRESH_CONTEXT)
    return { kind: "ilet", neden: "fresh session" };
  if (last && !sameProject) return { kind: "sifirla", neden: "different project" };
  if (last && fresh.konu && last.konu !== fresh.konu)
    return { kind: "sifirla", neden: "different task" };
  return {
    kind: "sifirla",
    neden: last ? "new task (not marked as a continuation)" : "previous task unknown",
  };
}

export interface TaskChangeLedger {
  /** Koordinatörden çalışana mesaj: iş açar ya da süren işi tazeler (is-defteri.ts isVer). */
  assignTask(g: AssignTaskInput): { task: TaskRecord; isNew: boolean; closing: number[] };
  /** Devir notu sonucu, yarıda kalan işin kaydına. */
  handoverNote(no: number, written: boolean): void;
  /** Çalışanın başka koordinatöre ait süren işi (is-defteri.ts baskaKoordinatorunIsi); yoksa null. */
  otherTask?(role: string, coordinator: string): TaskRecord | null;
  /** Çalışanın açık işi (task-ledger.ts openTaskOf); yoksa null. Verilmezse bilinmiyor sayılır. */
  openTask?(role: string): TaskRecord | null;
}

/** `[devral]` mesajın başındaki etiketlerden biri: koordinatör başkasının süren işini açıkça devralır. */
const TAKE_OVER_LABEL = /^\s*(?:\[[^\]\n]*\]\s*)*?\[(?:devral|take-over)\]/i;

/** Kısa devir isteği: not worktree'ye, cevap yok. */
export function taskChangeHandoverMessage(): string {
  return (
    `[Mensyn] A new task is coming for you; your session will be reopened as a new session shortly. If anything ` +
    `from your last task needs to carry over, write 2-3 lines to .memory\\status.md in your own worktree's repo ` +
    `and commit it; otherwise do nothing. Do not reply and do not start the new task.`
  );
}

export interface TaskChangeTeam {
  snapshot(): MemberStatus[];
  submit(id: string, text: string): boolean;
  /** Oturumu yeni oturumla açar (kaynak: iş değişimi). */
  newSession(id: string): Promise<boolean> | boolean;
}

export interface TaskChangeSetting {
  /** Devir notu için en çok bu kadar beklenir. */
  handoverWaitMs: number;
  /** Yeni oturumun açılması için en çok bu kadar beklenir. */
  openingWaitMs: number;
  /** Yeni oturum açıldıktan sonra SendMessage adresinin kaydolması için kısa bekleme. */
  readyWaitMs: number;
  pollMs: number;
}

export const TASK_CHANGE_DEFAULT: TaskChangeSetting = {
  handoverWaitMs: 90_000,
  openingWaitMs: 60_000,
  readyWaitMs: 5_000,
  pollMs: 1_000,
};

/** SendMessage `to` alanı → çalışan kimliği (koordinatör ya da tanınmayan ad: null). */
export function workerIdentity(to: string): string | null {
  const name = sessionName(to).toLowerCase();
  const id = roleIdentity(name);
  return isWorkerId(id) ? id : null;
}

export class TaskChangeWatcher {
  private readonly lastTasks = new Map<string, LastTask>();
  private readonly owners = new Map<string, TaskOwner>();
  /** Son mesajla yarıda kapanan işler (devir notu sonucu bunlara yazılır). */
  private readonly kapananlar = new Map<string, number[]>();
  /** Aynı çalışana aynı anda iki sıfırlama başlamasın. */
  private readonly ongoing = new Map<string, Promise<string | null>>();
  readonly kayitlar: { id: string; karar: Decision; time: number }[] = [];

  constructor(
    private readonly team: TaskChangeTeam,
    private readonly opts: {
      ayar?: Partial<TaskChangeSetting>;
      now?: () => number;
      bekle?: (ms: number) => Promise<void>;
      log?: { info: (o: object, m: string) => void; warn?: (o: object, m: string) => void };
      /** İşi veren koordinatör kaydı (yazışma yönlendirmesi; is-sahibi.ts). */
      saveOwner?: (roleId: string, owner: TaskOwner) => void;
      /** İş defteri (is-defteri.ts); yoksa defter tutulmaz. */
      ledger?: TaskChangeLedger;
      /**
       * Devir isteğinden (`sinceMs`, gerçek saat) sonra rolün worktree'lerinde `.memory/status.md`
       * commit'lendi mi? null: bilinmiyor (git okunamadı). Verilmezse doğrulanmaz.
       */
      isHandoverNoteExists?: (roleId: string, sinceMs: number) => boolean | null;
    } = {},
  ) {}

  private get ayar(): TaskChangeSetting {
    return { ...TASK_CHANGE_DEFAULT, ...this.opts.ayar };
  }
  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }
  private bekle(ms: number): Promise<void> {
    return this.opts.bekle?.(ms) ?? new Promise((r) => setTimeout(r, ms));
  }
  private uyar(o: object, m: string): void {
    const l = this.opts.log;
    if (l?.warn) l.warn(o, m);
    else l?.info(o, m);
  }
  private uye(id: string): MemberStatus | undefined {
    return this.team.snapshot().find((u) => u.id === id);
  }

  son(id: string): LastTask | null {
    return this.lastTasks.get(id) ?? null;
  }

  /**
   * Mesaj gitmeden önce: gerekiyorsa devir notu + yeni oturum. Koordinatöre eklenecek bilgi metnini
   * döner (sıfırlama olmadıysa null). Hata olursa mesaj yine gider. `kimden`: gönderen koordinatörün
   * oturum adı; çalışanın bu işle ilgili cevapları ona yönlendirilir.
   */
  async before(to: string, text: string, sender?: string): Promise<string | null> {
    const id = workerIdentity(to);
    if (!id) return null;
    // Defter, bu mesajın açtığı iş yazılmadan (ve eski açık iş yarıda kapanmadan) önce okunur.
    const openTask = this.hasOpenTask(id);
    if (sender) this.writeOwner(id, text, sender);
    const previous = this.ongoing.get(id);
    if (previous) await previous.catch(() => null);
    const task = this.process(id, text, openTask).finally(() => this.ongoing.delete(id));
    this.ongoing.set(id, task);
    return task;
  }

  /**
   * Mesaj gitmeden önce sahiplik denetimi: çalışan başka koordinatörün süren işindeyse ve mesaj
   * `[devam]` ya da `[devral]` değilse SendMessage durdurulur (gerekçe döner). Eskiden mesaj sessizce
   * işi devralıyor, gerçek sahibin işini "yarıda" kapatıyor ve teslim yanlış koordinatöre gidiyordu.
   */
  engel(to: string, text: string, sender: string): string | null {
    const id = workerIdentity(to);
    if (!id || !this.opts.ledger?.otherTask) return null;
    if (taskInfo(text).continueLabel || TAKE_OVER_LABEL.test(text)) return null;
    let task: TaskRecord | null = null;
    try {
      task = this.opts.ledger.otherTask(id, sender);
    } catch (err) {
      this.uyar({ rol: id, err }, "could not check task owner");
      return null;
    }
    if (!task) return null;
    const what = [task.project && `[${task.project}]`, task.topic].filter(Boolean).join(" ");
    return (
      `Mensyn: message not sent. ${id} is currently on a running task of coordinator @${task.coordinator} ` +
      `(#${task.no}${what ? ` ${what}` : ""}). Give the new task to an idle agent (see the [Ekip · …] block or team status). For extra ` +
      "information or a question on the same task, start the message with [continue] (the owner does not " +
      "change, the submission goes back to whoever gave the task). If you really need to take the task " +
      "over, start it with [take-over]: the old task is closed as interrupted and the task moves to you."
    );
  }

  /** Sıfırlamadan önce yazılır: devir sırasında gelen cevap da doğru koordinatöre gitsin. */
  private writeOwner(id: string, text: string, sender: string): void {
    const fresh = taskInfo(text);
    // Aynı koordinatörün etiketsiz ya da [devam] mesajı önceki işin proje/konusunu korur.
    const previous = this.owners.get(id);
    const proceed =
      previous?.coordinator === sender && (fresh.devam || (!fresh.konu && !fresh.project));
    const owner: TaskOwner = {
      coordinator: sender,
      project: fresh.project ?? (proceed ? previous.project : null) ?? coordinatorProject(sender),
      topic: fresh.konu ?? (proceed ? previous.topic : null),
      time: this.now(),
    };
    const save = (): void => {
      this.owners.set(id, owner);
      try {
        this.opts.saveOwner?.(id, owner);
      } catch (err) {
        this.uyar({ rol: id, err }, "could not write task owner");
      }
    };
    save();
    this.kapananlar.delete(id);
    if (!this.opts.ledger) return;
    try {
      const r = this.opts.ledger.assignTask({
        role: id,
        coordinator: sender,
        project: owner.project,
        topic: fresh.konu,
        repo: fresh.depo,
        followUp: fresh.devam,
        continueLabel: fresh.continueLabel,
        steps: stepsExtract(text),
        title: ruleTitle(text) || null,
        time: owner.time,
      });
      if (r.closing.length) this.kapananlar.set(id, r.closing);
      // Defter sahibi korudu (başka koordinatörün süren işine [devam]): yönlendirme kaydı da ona.
      if (r.task.coordinator !== owner.coordinator) {
        owner.coordinator = r.task.coordinator;
        owner.project = r.task.project ?? owner.project;
        save();
      }
      this.opts.log?.info(
        { rol: id, no: r.task.no, yeni: r.isNew, closing: r.closing },
        "task ledger",
      );
    } catch (err) {
      this.uyar({ rol: id, err }, "could not write to task ledger");
    }
  }

  private hasOpenTask(id: string): boolean {
    const read = this.opts.ledger?.openTask;
    if (!read) return false;
    try {
      return read(id) !== null;
    } catch (err) {
      // Defter okunamadı: açık iş olabilir; sıfırlamamak işi kaybetmekten iyidir.
      this.uyar({ rol: id, err }, "could not read open task from ledger");
      return true;
    }
  }

  private async process(id: string, text: string, openTask = false): Promise<string | null> {
    const member = this.uye(id);
    if (!member) return null;
    const fresh = taskInfo(text);
    // Çalışanın oturumu başka yoldan yenilendiyse (kullanıcı, 150k, açılış) son iş bilgisi geçersiz.
    let last = this.son(id);
    if (last && member.yenileme && member.yenileme.time > last.time) last = null;
    const decision = taskChangeDecision(last, fresh, member, openTask);
    this.kayitlar.push({ id, karar: decision, time: this.now() });
    if (this.kayitlar.length > 100) this.kayitlar.shift();
    this.opts.log?.info({ rol: id, karar: decision }, "task switch");
    const save = () =>
      this.lastTasks.set(id, {
        ...fresh,
        // devam mesajı konu/proje taşımıyorsa önceki işin bilgisi korunur
        project: fresh.project ?? last?.project ?? null,
        depo: fresh.depo ?? last?.depo ?? null,
        konu: fresh.konu ?? last?.konu ?? null,
        time: this.now(),
      });
    if (decision.kind === "ilet") {
      save();
      return null;
    }
    const r = await this.sifirla(id);
    save();
    if (!r.ok)
      return `[Mensyn] ${id} session could not be reset (${decision.neden}); the message went to the current session.`;
    const handover =
      r.devirNotu === false
        ? " No handoff note was written (no handoff commit in .memory/status.md); if the previous task was left unfinished, explain it in the new message."
        : "";
    return (
      `[Mensyn] ${id} session was reset on switching to a new task (${decision.neden}); your message went to the new session.${handover} ` +
      `When sending a continuation of the same task, put [continue] after the [<project>] tag at the start of the message.`
    );
  }

  /** Devir isteğinden sonra notun yazıldığını doğrular; sonucu loglar ve deftere yazar. */
  private verifyHandover(id: string, sinceMs: number): boolean | null {
    const check = this.opts.isHandoverNoteExists;
    if (!check) return null;
    let written: boolean | null;
    try {
      written = check(id, sinceMs);
    } catch (err) {
      this.uyar({ rol: id, err }, "could not check handoff note");
      return null;
    }
    if (written === false) this.uyar({ rol: id }, "handoff note was not written");
    else if (written) this.opts.log?.info({ rol: id }, "handoff note written");
    else this.uyar({ rol: id }, "could not check handoff note (git unreadable)");
    if (written !== null && this.opts.ledger) {
      for (const no of this.kapananlar.get(id) ?? []) {
        try {
          this.opts.ledger.handoverNote(no, written);
        } catch (err) {
          this.uyar({ rol: id, no, err }, "could not write handoff note to ledger");
        }
      }
    }
    return written;
  }

  private async sifirla(id: string): Promise<{ ok: boolean; devirNotu: boolean | null }> {
    const a = this.ayar;
    const begin = this.now();
    // git commit zamanı saniye çözünürlüklü gerçek saattir: denetim için ayrı tutulur.
    const beginReal = Date.now();
    if (!this.team.submit(id, taskChangeHandoverMessage())) return { ok: false, devirNotu: null };
    // Devir: üye meşgule geçer, notu yazıp boşa düşer (ya da hiçbir şey yapmaz).
    let busyBecame = false;
    while (this.now() - begin < a.handoverWaitMs) {
      await this.bekle(a.pollMs);
      const u = this.uye(id);
      if (!u?.open) break;
      if (u.busy) busyBecame = true;
      else if (busyBecame || this.now() - begin >= 15_000) break;
    }
    // Not, oturum kapanmadan önce denetlenir.
    const handoverNote = this.verifyHandover(id, beginReal);
    const previousRefresh = this.uye(id)?.yenileme?.time ?? 0;
    const opening = this.now();
    if (!(await this.team.newSession(id))) return { ok: false, devirNotu: handoverNote };
    // Yeni oturum: yenileme zamanı değişir, terminal açık ve boşta.
    while (this.now() - opening < a.openingWaitMs) {
      await this.bekle(a.pollMs);
      const u = this.uye(id);
      if (u?.open && !u.busy && (u.yenileme?.time ?? 0) > previousRefresh) {
        await this.bekle(a.readyWaitMs);
        return { ok: true, devirNotu: handoverNote };
      }
    }
    return { ok: true, devirNotu: handoverNote };
  }
}
