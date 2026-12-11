// Çalışanın "bekliyor" hâli (2026-12-04): turu bitti ama işi bitmedi; boşta sayılmaz.
// Kural (öncelik sırasıyla; üye açık, tur sürmüyor, izin/cevap/yenileme beklemiyor):
//   1) heavy: kendi throttle işi çalışıyor ya da sırada (sıra girişinin rolü, süreç canlı)
//   2) background: tur bittikten sonra arka plan komutu ya da yardımcı ajan sürüyor
//      (activity.ts memberAction "arkaplan", turu olmayan "bekliyor")
//   3) task: iş defterinde son görevi koordinatöre soru sormuş ve cevap bekliyor (bekliyor);
//      24 sa'ten eskisi sayılmaz
// Turu bitmiş, hiçbir şey çalışmayan ama açık görevi olan üye (2026-12-11 Pixel) bekliyor sayılmaz:
// terminali boş istemde durur, kart "meşgul" diyordu. Boştadır; `memberOpenTask` kartta "Görev açık ·
// başlamadı/durdu" ibaresini verir (koordinatör ve bayat iş bekçisi bunu görür).
// Teslim edip incelemeyi bekleyen üye bekliyor sayılmaz (2026-12-06: kart "takılı" görünüyordu):
// boştadır, yeni iş alabilir; `memberDelivered` yalnız küçük bir "teslim etti" ibaresi verir.
// `busy` değişmez (oturum sıfırlama, sunucu yenileme gibi güvenlik kararları ona bakar); bekleme ayrı alandır.
import { readableLabel, entries, queueStatus, configSlots } from "@workspace/nazik/queue.mjs";
import type { SiraDurumGirisi } from "@workspace/nazik/queue.mjs";
import type { TeamAction, TeamDelivered, TeamOpenTask, TeamWaiting } from "@workspace/db";
import { processAlive } from "./throttle-queue";
import { readLedger, type TaskRecord } from "./task-ledger";

/** Bundan eski görev kaydı beklemeye sayılmaz (unutulmuş iş çalışanı sonsuza dek tutmasın). */
export const TASK_WAIT_MAX_MS = 24 * 60 * 60_000;
/** Kaynaklar (sıra klasörü, iş defteri) en çok bu sıklıkla okunur; etkinlik 500 ms'de bir yazılır. */
export const WAITING_READ_MS = 2_000;

export interface WaitingMember {
  id: string;
  open: boolean;
  busy: boolean;
  action?: TeamAction;
  /** Süren turun başı; yoksa tur bitmiş. */
  turnStartedAt?: string;
}

export type WaitingTask = Pick<
  TaskRecord,
  | "no"
  | "role"
  | "status"
  | "givenAt"
  | "updatedAt"
  | "topic"
  | "title"
  | "steps"
  | "deliveredAt"
  | "followUpAt"
  | "questionAnsweredAt"
  | "interimStatus"
>;

export interface WaitingInput {
  member: WaitingMember;
  /** Canlı ağır işler (çalışanlar önce). */
  heavy: readonly SiraDurumGirisi[];
  /** Rolün iş defterindeki kayıtları. */
  tasks: readonly WaitingTask[];
  now: number;
}

/** Komut/etiketten iş türü (kart: "Test bekleniyor", "Render bekleniyor"). */
export function jobKind(text: string, tur?: string, havuz?: string): TeamWaiting["job"] {
  if (tur === "test") return "test";
  if (tur === "render" || havuz === "gpu") return "render";
  const s = text.toLowerCase();
  if (
    /\b(?:test|tests|vitest|jest|playwright|typecheck|tsc|work\s+land|calisma\s+teslim|pytest|lint)\b/.test(
      s,
    )
  )
    return "test";
  if (/\b(?:render|blender|remotion|cad\s+run|ffmpeg|comfy)/.test(s)) return "render";
  if (/\b(?:build|compile|package|make|electron-builder|next\s+build)\b/.test(s)) return "build";
  return "other";
}

const iso = (ms: number) => new Date(ms).toISOString();

/** Saf karar: üye bekliyor mu, neyi bekliyor. */
export function memberWaiting(g: WaitingInput): TeamWaiting | undefined {
  const { member: u, now } = g;
  if (!u.open) return undefined;
  const e = u.action;
  if (e && (e.kind === "onay" || e.kind === "cevap" || e.kind === "yenileniyor")) return undefined;
  // Tur bitti ama arka planda iş var: "arkaplan" ya da tursuz "bekliyor" (yardımcı ajan).
  const afterTurn = e?.kind === "arkaplan" || (e?.kind === "bekliyor" && !u.turnStartedAt);
  if (u.busy && !afterTurn) return undefined;

  const own = g.heavy.filter((j) => j.rol === u.id);
  const job = own.find((j) => j.calisiyor) ?? own[0];
  if (job) {
    const label = job.etiket || readableLabel(job.cmd);
    const head = Date.parse(
      job.calisiyor ? (job.basladi ?? job.sirayaGiris ?? "") : (job.sirayaGiris ?? ""),
    );
    return {
      kind: "heavy",
      job: jobKind(`${label} ${job.cmd ?? ""}`, job.tur, job.havuz),
      detail: label,
      ...(job.calisiyor ? {} : { queued: true }),
      since: Number.isFinite(head) ? iso(head) : iso(now),
    };
  }
  if (afterTurn) {
    const helper = e!.kind === "bekliyor";
    return {
      kind: "background",
      job: helper ? "helper" : jobKind(e!.detail ?? ""),
      detail: e!.detail ?? "",
      since: e!.time,
    };
  }

  const last = lastTask(g.tasks, u.id);
  if (!last || now - last.updatedAt > TASK_WAIT_MAX_MS) return undefined;
  // Yalnız cevapsız soru bekleme sayılır; açık görev boştadır (memberOpenTask).
  if (last.status !== "bekliyor" || last.questionAnsweredAt) return undefined;
  const detail = [`#${last.no}`, last.title || last.topic || ""].filter(Boolean).join(" · ");
  return { kind: "task", job: "other", detail, task: "question", since: iso(last.updatedAt) };
}

/** Açık görev (verildi/calisiyor ya da cevabı gelmiş soru). */
const openTask = (t: WaitingTask) =>
  t.status === "verildi" ||
  t.status === "calisiyor" ||
  (t.status === "bekliyor" && Boolean(t.questionAnsweredAt));

/**
 * Saf karar: turu bitmiş, beklemesi olmayan üyenin teslim edilmemiş açık görevi (24 sa'ten yeni).
 * Çalışan, izin/cevap bekleyen ya da `memberWaiting` bekleyen üyede yok: o hâller kendi rozetini taşır.
 */
export function memberOpenTask(g: WaitingInput): TeamOpenTask | undefined {
  const { member: u, now } = g;
  if (!u.open || u.busy || u.action) return undefined;
  if (memberWaiting(g)) return undefined;
  const last = lastTask(g.tasks, u.id);
  if (!last || !openTask(last) || now - last.updatedAt > TASK_WAIT_MAX_MS) return undefined;
  const steps = last.steps ?? [];
  const done = steps.filter((s) => s.status === "bitti").length;
  return {
    no: last.no,
    title: last.title || last.topic || "",
    started: last.status !== "verildi" || Boolean(last.interimStatus) || done > 0,
    ...(steps.length ? { done, total: steps.length } : {}),
    since: iso(last.updatedAt),
  };
}

/** Açık onay kartı (rol ve açılış anı); member-waiting yalnız bunlara bakar. */
export interface OpenCard {
  role: string | null;
  /** Açılış anı (ms). */
  createdAt: number;
}

/** Rolün son görevi (yarıda kalan hariç; en büyük numara). */
function lastTask(tasks: readonly WaitingTask[], role: string): WaitingTask | undefined {
  let last: WaitingTask | undefined;
  for (const t of tasks)
    if (t.role === role && t.status !== "yarida" && (!last || t.no > last.no)) last = t;
  return last;
}

/** Görev için açık onay kartı var mı: aynı rolün, görev verildikten sonra açılmış kartı. */
export function hasOpenCard(
  task: Pick<WaitingTask, "role" | "givenAt">,
  cards: readonly OpenCard[],
): boolean {
  return cards.some((c) => c.role === task.role && c.createdAt >= task.givenAt);
}

/**
 * Saf karar: üyenin son görevi teslim edilmiş ve koordinatörün incelemesinde mi (teslim, devam
 * mesajı gelmemiş, 24 sa'ten yeni). Üyenin o anki hâlinden bağımsızdır; kart yalnız boştayken gösterir.
 */
export function memberDelivered(
  role: string,
  tasks: readonly WaitingTask[],
  cards: readonly OpenCard[],
  now: number,
): TeamDelivered | undefined {
  const last = lastTask(tasks, role);
  if (!last || last.status !== "teslim" || last.followUpAt) return undefined;
  if (now - last.updatedAt > TASK_WAIT_MAX_MS) return undefined;
  const title = last.title || last.topic || "";
  return {
    no: last.no,
    title,
    since: iso(last.deliveredAt ?? last.updatedAt),
    ...(hasOpenCard(last, cards) ? { card: true } : {}),
  };
}

/** Kaynak okuyucu: sıra klasörü + iş defteri, WAITING_READ_MS önbellekli. Okunamayan kaynak boş sayılır. */
export class WaitingReader {
  private cache: {
    at: number;
    heavy: SiraDurumGirisi[];
    tasks: WaitingTask[];
    cards: OpenCard[];
  } | null = null;

  constructor(
    private readonly o: {
      stateDir: string;
      queueDir?: string;
      alive?: (pid: number) => boolean;
      /** Açık onay kartları (veritabanı); verilmezse kart yok sayılır. */
      cards?: () => OpenCard[];
      now?: () => number;
    },
  ) {}

  private sources(now: number): {
    heavy: SiraDurumGirisi[];
    tasks: WaitingTask[];
    cards: OpenCard[];
  } {
    if (this.cache && now - this.cache.at < WAITING_READ_MS) return this.cache;
    let heavy: SiraDurumGirisi[] = [];
    let tasks: WaitingTask[] = [];
    try {
      const alive = this.o.alive ?? processAlive;
      let slot: ReturnType<typeof configSlots> | number = 1;
      try {
        slot = configSlots();
      } catch {
        // bozuk ayar: tek slot
      }
      heavy = queueStatus(
        entries(this.o.queueDir).filter((j) => alive(j.pid)),
        slot,
      );
    } catch {
      // sıra klasörü okunamadı
    }
    try {
      tasks = readLedger(this.o.stateDir).tasks;
    } catch {
      // iş defteri okunamadı
    }
    let cards: OpenCard[] = [];
    try {
      cards = this.o.cards?.() ?? [];
    } catch {
      // veritabanı okunamadı
    }
    this.cache = { at: now, heavy, tasks, cards };
    return this.cache;
  }

  forMember(member: WaitingMember, now = this.o.now?.() ?? Date.now()): TeamWaiting | undefined {
    const s = this.sources(now);
    return memberWaiting({ member, heavy: s.heavy, tasks: s.tasks, now });
  }

  openTask(member: WaitingMember, now = this.o.now?.() ?? Date.now()): TeamOpenTask | undefined {
    const s = this.sources(now);
    return memberOpenTask({ member, heavy: s.heavy, tasks: s.tasks, now });
  }

  delivered(role: string, now = this.o.now?.() ?? Date.now()): TeamDelivered | undefined {
    const s = this.sources(now);
    return memberDelivered(role, s.tasks, s.cards, now);
  }
}
