// Koordinatör farkındalığı (2026-10-17): ekipte ve sistemde olanları koordinatörün kendiliğinden
// bilmesi için olay üretir. Saf çekirdek: her tikte üyelerin anlık durumu, koordinatörün verdiği işler
// (SendMessage), üyelerin koordinatöre dönüşleri, son güncelleme kaydı, sağlık uyarıları ve main uçları
// verilir; yeni olaylar döner. Durum kalıcıdır (canlı güncellemede koordinatör yeniden başlar).
// Acil olaylar koordinatörü uyandırır; bilgi olayları bir sonraki mesajına gizli bağlam olarak eklenir
// (farkindalik-teslim.ts). Üyelere hiçbir şey gönderilmez.
import type { TeamMessage, TeamPending } from "@workspace/db";
import { address, roleIdentity, type LiveUpdateRecord } from "@workspace/shared";
import { OPEN_STATES, type TaskStatus } from "./task-ledger";
import { questionNotice } from "./worker-question";

/** Boşa düşme bu kadar sürmeden "boşta" sayılmaz (araç arası kısa duraklamalar). */
export const IDLE_DELAY_MS = 60_000;
/** İzin onayında bu kadar bekleyen üye bildirilir. */
export const APPROVAL_STALL_MS = 3 * 60_000;
/** Düz metinle soru sorup bu kadar cevap bekleyen üye bildirilir (onayla aynı süre). */
export const ANSWER_WAITING_MS = APPROVAL_STALL_MS;
/** İşi alan üye çalışıp boşa düştü, bu süre içinde koordinatöre yazmadıysa bildirilir. */
export const NOT_FROZEN_MS = 2 * 60_000;
/** Açık işte bu kadar süredir hiçbir etkinlik yoksa (ya da onayda bekliyorsa) "takılı". */
export const STUCK_MS = 20 * 60_000;
/** Açık iş bu kadar eskiyse kapanır (takip sonsuza dek sürmesin). */
export const TASK_LIFETIME_MS = 24 * 60 * 60_000;
/**
 * Teslim edilmiş iş bu kadar süre incelenmeden (onay kartı açılmadan, onaylanmadan) kalırsa koordinatöre
 * iş başına bir kez hatırlatılır (2026-12-06: kartı açılmayan teslim saatlerce bekledi).
 */
export const REVIEW_REMINDER_MS = 30 * 60_000;
/** Hatırlatılan iş numaralarından en çok bu kadarı tutulur. */
const REMINDED_MAX = 200;
/** Bundan eski atama yeni iş sayılmaz (ilk açılışta oturumdaki eski mesajlar). */
export const ASSIGNMENT_FRESH_MS = 15 * 60_000;
const LAST_EVENT = 30;
const SEEN_MESSAGE = 400;

export type EventTurn =
  | "basladi"
  | "bosta"
  | "onay_takildi"
  | "cevap_bekliyor"
  | "calisan_sorusu"
  | "guncelleme"
  | "saglik"
  | "saglik_kalkti"
  | "birlesti"
  | "donmedi"
  | "takili"
  | "inceleme_bekliyor"
  | "yenilendi";

/**
 * Terminal oturumunu kim yeniledi: kullanıcı arayüzden ya da sistem (150k, `ekip sifirla`, iş değişimi,
 * açılışta sürdürülemeyen oturum). Günlük 05:00 yenilemesi kaldırıldı (2026-12-11).
 */
export type RefreshSource = "kullanici" | "sifirlama" | "acilis" | "ekip_sifirla" | "is_degisimi";

export interface TeamRefresh {
  time: number;
  kaynak: RefreshSource;
}

const REFRESH_TEXT: Record<RefreshSource, () => string> = {
  kullanici: () => address(),
  sifirlama: () => "system: context passed 150k, reset automatically",
  acilis: () => "system: the saved session could not be resumed on startup, a new one was opened",
  ekip_sifirla: () => "system: team reset command",
  is_degisimi: () => "system: reset on switching to a new task",
};

/** Eski kodlu terminal sunucusundan bilinmeyen kaynak gelebilir: metin yine üretilir. */
const refreshText = (k: RefreshSource): string => (REFRESH_TEXT[k] ?? REFRESH_TEXT.kullanici)();

/**
 * Sıfırlamadan önce verilmiş ve hâlâ açık iş (defterde verildi/calisiyor/bekliyor); yoksa null. İş
 * değişimi sıfırlaması sayılmaz: yalnız açık iş yokken olur (task-change.ts), açık iş yeni verilendir.
 */
export function lostOpenTask(
  ledger: LedgerEntry[] | undefined,
  role: string,
  refresh: TeamRefresh,
): LedgerEntry | null {
  if (!ledger || refresh.kaynak === "is_degisimi") return null;
  return (
    ledger
      .filter(
        (k) =>
          k.role === role &&
          OPEN_STATES.has(k.status as TaskStatus) &&
          (k.givenAt ?? k.updatedAt) < refresh.time,
      )
      .sort((a, b) => (b.givenAt ?? b.updatedAt) - (a.givenAt ?? a.updatedAt))[0] ?? null
  );
}

function lostTaskText(label: string, refresh: TeamRefresh, task: LedgerEntry): string {
  const what = [
    task.no != null && `#${task.no}`,
    task.project && `[${task.project}]`,
    task.title ?? task.topic,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    `${label} terminal was reset while it had an open task${what ? ` (${what})` : ""}: ` +
    `${refreshText(refresh.kaynak)}. Its session context is gone and the task will wait; ` +
    `send it a [continue] message with the task details.`
  );
}

/** Hedef: null genel oturum, slug proje oturumu, "hepsi" genel + açık proje oturumları. */
export type Target = string | null | "hepsi";

export interface Event {
  tur: EventTurn;
  metin: string;
  acil: boolean;
  target: Target[];
  zaman: number;
  /** Acil olay birleştirme beklemesi olmadan hemen gider. */
  hemen?: boolean;
}

export interface MemberInput {
  id: string;
  label: string;
  open: boolean;
  busy: boolean;
  /** İzin isteminde bekliyor. */
  onay: boolean;
  /** Kullanıcıya düz metinle soru sorup turu bitirdi (etkinlik.ts eylem "cevap"). */
  cevap?: boolean;
  /**
   * Soru koordinatöre yönlendi (etkinlik.ts questionRoute): işi veren koordinatör oturumu, sorunun
   * kimliği (worker-question.ts questionKey) ve ayrıntısı. Hemen bildirilir; kullanıcıya kart açılmaz.
   */
  question?: { routedTo: string; key: string; pending?: TeamPending };
  lastOutputAt: number;
  /** Son yeni oturum açılışı (terminal yenilendi). */
  yenileme?: TeamRefresh;
  /**
   * Tur bitti ama iş sürüyor (member-waiting.ts): ağır iş, arka plan işi ya da açık görev. Bekleyen
   * üye boşta sayılmaz; "boşta" olayı bekleme bitip gerçekten boşalınca düşer.
   */
  waiting?: "heavy" | "background" | "task";
  /** Turu bitmiş ama teslim edilmemiş açık görevin numarası (boşta sayılır; bildirimde yazılır). */
  openTask?: number;
}

export type UpdateRecord = LiveUpdateRecord;

export interface TickInput {
  now: number;
  uyeler: MemberInput[];
  /** Koordinatör oturumlarının gönderdiği mesajlar (hangi oturumdan). */
  assignments: { proje: string | null; mesaj: TeamMessage }[];
  /** Üyelerin gönderdiği mesajlar (kime: oturum adı, ör. koordinator-workspace). */
  memberMessages: TeamMessage[];
  guncelleme: UpdateRecord | null;
  /** Şu an geçerli sağlık uyarıları (metin = kimlik). */
  uyarilar: string[];
  /**
   * İş defteri (is-defteri.ts): üyenin işi açıkça teslim edilmiş ya da soru bekliyorsa "dönmedi"
   * tahmini yapılmaz. Verilmezse eski davranış.
   */
  ledger?: LedgerEntry[];
  /** Açık onay kartları (rol, açılış ms); verilmezse teslim hatırlatması kartı yok sayar. */
  cards?: { role: string | null; createdAt: number }[];
  /** Depo adı → main ucu ve depoyu kullanan proje oturumu (null: genel); verilmezse denetlenmez. */
  mainler?: Record<string, { sha: string; konu: string; sayi?: number; proje?: string | null }>;
}

/** Farkındalığın iş defterinden okuduğu alanlar (is-defteri.ts TaskRecord). */
export interface LedgerEntry {
  role: string;
  status: string;
  updatedAt: number;
  no?: number;
  givenAt?: number;
  coordinator?: string;
  project?: string | null;
  title?: string | null;
  topic?: string | null;
  deliveredAt?: number | null;
  followUpAt?: number | null;
}

export interface Task {
  uye: string;
  proje: string | null;
  verildi: number;
  ozet: string;
  /** İş verildikten sonra üye çalıştı mı. */
  calisti: boolean;
  bildirildi: ("donmedi" | "takili")[];
}

interface MemberTrace {
  busy: boolean;
  /** Çalışıyor ya da bekliyor (busy || waiting). */
  active: boolean;
  /** Gerçekten boşa düştüğü an (çalışmıyor ve beklemiyor); henüz "boşta" bildirilmediyse. */
  idleSince: number | null;
  /** Turun bittiği an; ağır/arka plan işi sürdükçe ileri kayar ("dönmedi" tahmini buna bakar). */
  turnEnded: number | null;
  idleNotified: boolean;
  approvalSince: number | null;
  approvalNotified: boolean;
  answerSince: number | null;
  answerNotified: boolean;
  /** Koordinatöre bildirilen son sorunun kimliği (aynı soru bir kez). */
  questionKey: string | null;
  /** Görülen son yenileme zamanı (aynı yenileme bir kez bildirilir). */
  yenileme: number | null;
}

export interface PersistentStatus {
  isler: Task[];
  sonGuncelleme: string | null;
  uyarilar: string[];
  mainler: Record<string, string>;
  gorulen: string[];
  sonOlaylar: { tur: EventTurn; metin: string; zaman: number }[];
  /** İncelenmeyen teslimi hatırlatılmış iş numaraları (iş başına tek hatırlatma). */
  reviewReminded: number[];
}

export const EMPTY_STATUS: PersistentStatus = {
  isler: [],
  sonGuncelleme: null,
  uyarilar: [],
  mainler: {},
  gorulen: [],
  sonOlaylar: [],
  reviewReminded: [],
};

/** "koordinator-workspace" → "workspace"; "koordinator" → null; koordinatör değilse undefined. */
export function coordinatorSession(name: string): string | null | undefined {
  if (name === "koordinator") return null;
  const m = /^koordinator-(.+)$/.exec(name);
  return m ? m[1]! : undefined;
}

const min = (ms: number) => Math.max(1, Math.round(ms / 60_000));
const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export class Awareness {
  private s: PersistentStatus;
  private memberTrace = new Map<string, MemberTrace>();
  private ilk = true;

  constructor(start: PersistentStatus = EMPTY_STATUS) {
    this.s = structuredClone(start);
  }

  durum(): PersistentStatus {
    return structuredClone(this.s);
  }

  tick(g: TickInput): Event[] {
    const events: Event[] = [];
    const add = (
      turn: EventTurn,
      text: string,
      urgent: boolean,
      target: Target[],
      immediately = false,
    ) =>
      events.push({
        tur: turn,
        metin: text,
        acil: urgent,
        target: target,
        zaman: g.now,
        ...(immediately ? { hemen: immediately } : {}),
      });
    const name = (id: string) => g.uyeler.find((u) => u.id === id)?.label ?? id;
    const memberTarget = (id: string): Target[] => {
      const p = [...new Set(this.s.isler.filter((i) => i.uye === id).map((i) => i.proje))];
      return p.length ? p : [null];
    };

    // 1) Yeni atamalar ve dönüşler (mesaj penceresi kısa: görülenler kalıcı tutulur).
    const seen = new Set(this.s.gorulen);
    const isNew = (m: TeamMessage) => {
      const k = `${m.id}|${m.sender}|${m.recipient}`;
      if (seen.has(k)) return false;
      seen.add(k);
      this.s.gorulen.push(k);
      return true;
    };
    const memberIds = new Set(g.uyeler.map((u) => u.id));
    for (const { proje: project, mesaj: raw } of g.assignments) {
      // Eski uzman adıyla ("yazilim") verilen iş yeni çalışana (calisan1) sayılır.
      const message = { ...raw, kime: roleIdentity(raw.recipient) };
      if (!isNew(message) || !memberIds.has(message.kime)) continue;
      if (g.now - (Date.parse(message.time) || g.now) > ASSIGNMENT_FRESH_MS) continue;
      // Üyeye yeni iş: eskisi (hangi oturum vermiş olursa olsun) yerine geçer; üyenin tek açık işi ve
      // bildirimlerinin (takıldı, cevap bekliyor…) tek hedefi işi son veren oturumdur (is-sahibi.ts ile aynı
      // kural; eskiden iki koordinatörün işi birden açık kalınca bildirim ikisine de gidiyordu).
      this.s.isler = this.s.isler.filter((i) => i.uye !== message.kime);
      this.s.isler.push({
        uye: message.kime,
        proje: project,
        verildi: Date.parse(message.time) || g.now,
        ozet: short(message.summary ?? ""),
        calisti: false,
        bildirildi: [],
      });
    }
    for (const raw of g.memberMessages) {
      const m = { ...raw, kimden: roleIdentity(raw.sender) };
      if (!isNew(m)) continue;
      const session = coordinatorSession(m.recipient);
      if (session === undefined) continue;
      const t = Date.parse(m.time) || g.now;
      // Dönüş: o oturumun bu üyeye verdiği iş kapanır (oturum adı tam eşleşmezse üyenin tüm işleri).
      const matching = this.s.isler.filter((i) => i.uye === m.kimden && i.verildi <= t);
      const full = matching.filter((i) => i.proje === session);
      const closing = new Set(full.length ? full : matching);
      this.s.isler = this.s.isler.filter((i) => !closing.has(i));
    }
    if (this.s.gorulen.length > SEEN_MESSAGE) this.s.gorulen = this.s.gorulen.slice(-SEEN_MESSAGE);
    this.s.isler = this.s.isler.filter((i) => g.now - i.verildi < TASK_LIFETIME_MS);

    // 2) Üye geçişleri: başladı / boşa düştü / onayda takıldı.
    for (const u of g.uyeler) {
      const trace = this.memberTrace.get(u.id);
      if (!trace) {
        this.memberTrace.set(u.id, {
          busy: u.busy,
          active: u.busy || !!u.waiting,
          idleSince: null,
          turnEnded: null,
          // İlk görülen boştaki üye bildirilmez; çalışırken/beklerken görülen, boşalınca bildirilir.
          idleNotified: !(u.busy || u.waiting),
          approvalSince: u.onay ? g.now : null,
          approvalNotified: false,
          answerSince: u.cevap ? g.now : null,
          answerNotified: false,
          questionKey: null,
          // ilk görülen (koordinatör açılmadan önceki) yenileme bildirilmez
          yenileme: u.yenileme?.time ?? null,
        });
        // ...ama açık görevli üye koordinatör kapalıyken sıfırlandıysa (2026-12-11 05:53: terminal
        // sunucusu yeniden başlarken Luna/Bolt yeni oturumla açıldı) yakın zamanlıysa yine bildirilir.
        if (u.yenileme && g.now - u.yenileme.time < ASSIGNMENT_FRESH_MS) {
          const lost = lostOpenTask(g.ledger, u.id, u.yenileme);
          if (lost) add("yenilendi", lostTaskText(u.label, u.yenileme, lost), true, [null], true);
        }
        continue;
      }
      // Terminal yenilendi (işi veren oturuma): kullanıcınınki hemen (acil), sistemin bilgi olarak.
      if (u.yenileme && u.yenileme.time !== trace.yenileme) {
        trace.yenileme = u.yenileme.time;
        const manual = u.yenileme.kaynak === "kullanici";
        // Açık görevi varken sıfırlandı: bağlam gitti, iş sessizce bekler. Genel koordinatöre hemen.
        const lost = lostOpenTask(g.ledger, u.id, u.yenileme);
        if (lost)
          add(
            "yenilendi",
            lostTaskText(u.label, u.yenileme, lost),
            true,
            [...new Set([null, ...memberTarget(u.id)])],
            true,
          );
        else
          add(
            "yenilendi",
            `${u.label} terminal was refreshed (${refreshText(u.yenileme.kaynak)}).`,
            manual,
            // Kullanıcının elle yenilemesi her zaman genel koordinatöre de gider.
            manual ? [...new Set([null, ...memberTarget(u.id)])] : memberTarget(u.id),
            manual,
          );
      }
      if (u.busy) for (const i of this.s.isler) if (i.uye === u.id) i.calisti = true;
      const active = u.busy || !!u.waiting;
      if (u.busy && !trace.busy) {
        // Kısa bir duraklamadan dönüş bildirilmez; gerçekten boşta bildirildiyse "başladı".
        if (trace.idleNotified) add("basladi", `${u.label} started working.`, false, ["hepsi"]);
        trace.idleNotified = false;
      }
      // Bekleme (ağır iş, arka plan, açık görev) boşta değildir: boşta sayacı bekleme bitince başlar.
      if (active) trace.idleSince = null;
      else if (trace.active) trace.idleSince = g.now;
      if (u.busy || u.waiting === "heavy" || u.waiting === "background") trace.turnEnded = null;
      else if (trace.turnEnded === null && (trace.busy || trace.active)) trace.turnEnded = g.now;
      trace.busy = u.busy;
      trace.active = active;
      // Cevap bekleyen üye boşa düşmüş sayılmaz: onun bildirimi aşağıda (cevap_bekliyor).
      if (!active && trace.idleSince !== null && !trace.idleNotified && !u.cevap) {
        if (g.now - trace.idleSince >= IDLE_DELAY_MS) {
          trace.idleNotified = true;
          add(
            "bosta",
            u.openTask
              ? `${u.label} went idle with open task #${u.openTask} not submitted.`
              : `${u.label} went idle.`,
            false,
            ["hepsi"],
          );
        }
      }
      if (u.onay) {
        trace.approvalSince ??= g.now;
        if (!trace.approvalNotified && g.now - trace.approvalSince >= APPROVAL_STALL_MS) {
          trace.approvalNotified = true;
          add(
            "onay_takildi",
            `${u.label} has been waiting on a permission prompt for ${min(g.now - trace.approvalSince)} min (Yes/No in its terminal).`,
            true,
            memberTarget(u.id),
          );
        }
      } else {
        trace.approvalSince = null;
        trace.approvalNotified = false;
      }
      // Koordinatörün verdiği işte soru: işi veren oturuma hemen, soru metni ve seçenekleriyle.
      if (u.cevap && u.question) {
        if (trace.questionKey !== u.question.key) {
          trace.questionKey = u.question.key;
          const session = coordinatorSession(u.question.routedTo);
          const open = g.ledger
            ?.filter(
              (k) => k.role === u.id && k.no != null && OPEN_STATES.has(k.status as TaskStatus),
            )
            .sort((a, b) => (b.givenAt ?? b.updatedAt) - (a.givenAt ?? a.updatedAt))[0];
          add(
            "calisan_sorusu",
            questionNotice({
              id: u.id,
              label: u.label,
              ...(open?.no != null ? { taskNo: open.no } : {}),
              ...(u.question.pending ? { pending: u.question.pending } : {}),
              user: address(),
            }),
            true,
            session === undefined ? memberTarget(u.id) : [session],
            true,
          );
        }
        // Kullanıcıya yönelik 3 dk'lık "cevap bekliyor" hatırlatması bu soru için gerekmez.
        trace.answerSince ??= g.now;
        trace.answerNotified = true;
      } else if (!u.cevap) trace.questionKey = null;
      if (u.cevap) {
        trace.answerSince ??= g.now;
        if (!trace.answerNotified && g.now - trace.answerSince >= ANSWER_WAITING_MS) {
          trace.answerNotified = true;
          add(
            "cevap_bekliyor",
            `${u.label} has been waiting for ${address()}'s answer for ${min(g.now - trace.answerSince)} min: it asked a plain-text question in its terminal and stopped. Check its terminal and pass the question on to ${address()}.`,
            true,
            memberTarget(u.id),
          );
        }
      } else {
        trace.answerSince = null;
        trace.answerNotified = false;
      }
    }

    // 3) İş takibi: bitirmiş görünüyor ama dönmedi / takılı.
    for (const i of this.s.isler) {
      const u = g.uyeler.find((x) => x.id === i.uye);
      if (!u) continue;
      const trace = this.memberTrace.get(u.id);
      const label = i.ozet ? ` ("${i.ozet}")` : "";
      // Defterde bu işten sonra teslim/soru kaydı var: üye döndü ya da soru sordu, tahmin gereksiz.
      const inLedger = g.ledger?.some(
        (k) =>
          k.role === i.uye &&
          k.updatedAt >= i.verildi &&
          (k.status === "teslim" || k.status === "onay" || k.status === "bekliyor"),
      );
      if (
        !inLedger &&
        !i.bildirildi.includes("donmedi") &&
        i.calisti &&
        !u.busy &&
        !u.cevap &&
        trace?.turnEnded != null &&
        g.now - trace.turnEnded >= NOT_FROZEN_MS
      ) {
        i.bildirildi.push("donmedi");
        add(
          "donmedi",
          `${name(i.uye)} seems to have finished the task${label} but has not reported back to you (turn ended ${min(g.now - trace.turnEnded)} min ago, nothing running). Check its terminal or ask for the result.`,
          true,
          [i.proje],
        );
      }
      const silent = g.now - Math.max(u.lastOutputAt, i.verildi);
      const inApproval = trace?.approvalSince != null ? g.now - trace.approvalSince : 0;
      if (
        !i.bildirildi.includes("takili") &&
        (inApproval >= STUCK_MS || (u.busy && !u.waiting && silent >= STUCK_MS))
      ) {
        i.bildirildi.push("takili");
        add(
          "takili",
          inApproval >= STUCK_MS
            ? `${name(i.uye)} has been stuck for ${min(inApproval)} min: waiting on a permission prompt${label}.`
            : `${name(i.uye)} has been stuck for ${min(silent)} min: looks busy but has produced no output${label}.`,
          true,
          [i.proje],
        );
      }
    }

    // 3a) Dönüş beklemeyen iş (bilgi/iletme mesajı, onaylı işe [devam]): defter bu mesajı gördü ama açık
    // iş açmadı; üye çalışıp boşa düştüyse iş kapanır. Yoksa 24 saat açık kalıp çıkan üyenin kapanışını ve
    // `team reset`i engelliyordu (2026-12-06 Onyx). Defter okunamadı/bu işi görmediyse kapanmaz.
    this.s.isler = this.s.isler.filter((i) => {
      if (!i.calisti || !g.ledger) return true;
      const u = g.uyeler.find((x) => x.id === i.uye);
      const trace = this.memberTrace.get(i.uye);
      if (!u || !trace?.idleNotified || u.busy || u.waiting || u.onay || u.cevap) return true;
      const records = g.ledger.filter((k) => k.role === i.uye);
      if (records.some((k) => OPEN_STATES.has(k.status as TaskStatus))) return true;
      return !records.some((k) => k.updatedAt >= i.verildi);
    });

    // 3b) Teslim edilmiş ama incelenmemiş iş: onay kartı yok, 30 dk geçti → koordinatöre bir kez.
    const reminded = new Set(this.s.reviewReminded);
    for (const k of g.ledger ?? []) {
      if (k.no == null || k.status !== "teslim" || k.followUpAt || reminded.has(k.no)) continue;
      const deliveredAt = k.deliveredAt ?? k.updatedAt;
      const age = g.now - deliveredAt;
      if (age < REVIEW_REMINDER_MS || age > TASK_LIFETIME_MS) continue;
      const card = g.cards?.some(
        (c) =>
          c.role && roleIdentity(c.role) === k.role && c.createdAt >= (k.givenAt ?? deliveredAt),
      );
      if (card) continue;
      reminded.add(k.no);
      this.s.reviewReminded.push(k.no);
      const title = k.title || k.topic;
      const session = k.coordinator ? coordinatorSession(k.coordinator) : undefined;
      add(
        "inceleme_bekliyor",
        `${name(k.role)} delivered task #${k.no}${title ? ` ("${short(title)}")` : ""} ${min(age)} min ago and it is still awaiting your review (no approval card opened). Approve it with \`task approve ${k.no}\`, or for Level 1 work tell the worker to open the card.`,
        true,
        [session !== undefined ? session : (k.project ?? null)],
      );
    }
    if (this.s.reviewReminded.length > REMINDED_MAX)
      this.s.reviewReminded = this.s.reviewReminded.slice(-REMINDED_MAX);

    // 4) Canlı güncelleme sonucu (her kayıt bir kez; ilk açılışta da, önceki süreç bildiremediyse).
    const gk = g.guncelleme;
    if (gk && gk.time !== this.s.sonGuncelleme && !["planlandi", "suruyor"].includes(gk.status)) {
      const firstRecord = this.s.sonGuncelleme === null && this.ilk;
      this.s.sonGuncelleme = gk.time;
      const bad = ["basarisiz", "geri_alindi", "hata"].includes(gk.status);
      // İlk kez kurulan izleyici eski başarılı kaydı bildirmez.
      if (bad || !firstRecord) {
        const result =
          gk.status === "geri_alindi"
            ? "rolled back"
            : bad
              ? "failed"
              : gk.status === "basarili"
                ? "succeeded"
                : gk.status;
        add(
          "guncelleme",
          `Live update ${result}${gk.commit ? ` (${gk.commit.slice(0, 7)})` : ""}${gk.message ? `: ${short(gk.message, 160)}` : "."}` +
            (bad
              ? " Investigate the cause and have it fixed (log: veri\\logs\\guncelleme.log)."
              : ""),
          bad,
          // Workspace sistem olayı: yalnız Genel oturuma (proje oturumları yalnız kendi olaylarını alır).
          [null],
        );
      }
    }

    // 5) Sağlık uyarıları: çıkan acil, kalkan bilgi; Workspace sistem olayı, yalnız Genel oturuma.
    // Aynı anda kapanan birden çok terminal tek uyarıdır (tek tek değil).
    const before = new Set(this.s.uyarilar);
    const now = new Set(g.uyarilar);
    for (const u of warningGroup([...now].filter((u) => !before.has(u))))
      add("saglik", `Health warning: ${u}`, true, [null]);
    for (const u of warningGroup([...before].filter((u) => !now.has(u))))
      add("saglik_kalkti", `Health warning cleared: ${u}`, false, [null]);
    this.s.uyarilar = [...now];

    // 6) main'e birleştirme (ilk görülen uç bildirilmez).
    for (const [repo, end] of Object.entries(g.mainler ?? {})) {
      const old = this.s.mainler[repo];
      this.s.mainler[repo] = end.sha;
      if (old && old !== end.sha) {
        const extra = end.sayi && end.sayi > 1 ? ` (+${end.sayi - 1} more commits)` : "";
        add(
          "birlesti",
          `${repo} merged to main: ${end.sha.slice(0, 7)} ${short(end.konu)}${extra}`,
          false,
          [end.proje ?? null],
        );
      }
    }

    this.ilk = false;
    for (const o of events) this.s.sonOlaylar.push({ tur: o.tur, metin: o.metin, zaman: o.zaman });
    if (this.s.sonOlaylar.length > LAST_EVENT)
      this.s.sonOlaylar = this.s.sonOlaylar.slice(-LAST_EVENT);
    return events;
  }
}

const CLOSED_EKI = " terminal is closed";

/** "X terminali kapalı" uyarılarından iki ve fazlası tek satır olur: "6 terminal kapalı: A, B, …". */
export function warningGroup(warnings: string[]): string[] {
  const closed = warnings.filter((u) => u.endsWith(CLOSED_EKI));
  if (closed.length < 2) return warnings;
  const names = closed.map((u) => u.slice(0, -CLOSED_EKI.length));
  return [
    `${closed.length} terminals closed: ${names.join(", ")}`,
    ...warnings.filter((u) => !u.endsWith(CLOSED_EKI)),
  ];
}
