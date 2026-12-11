// İş gidişatı (saf): süren her iş için aşama, şu an ne yapıldığı, süre, dürüst kalan süre tahmini ve
// "şimdi kapatırsam ne olur". Girdiler iş defteri, ekip kartı etkinliği, nazik ağır iş sırası ve
// worktree durumudur; web (/api/ekip/gidisat) ve `ekip durum` aynı hesabı kullanır.
// Tahmin ilkesi: dayanak yoksa sayı yok. Dayanaklar sırasıyla çalışanın yapılacaklar listesi
// (tamamlanan/toplam), benzer geçmiş işlerin süresi ve süren ağır işin kalan süresi; hepsi aralıktır.

import { type TaskStep, stepCount } from "./is-adimlari";

export type TaskLedgerStatus =
  "verildi" | "calisiyor" | "bekliyor" | "teslim" | "onay" | "yarida" | "kapatildi";

export interface CourseTask {
  no: number;
  role: string;
  project: string | null;
  topic: string | null;
  repo: string | null;
  status: TaskLedgerStatus;
  /** ms */
  givenAt: number;
  /** ms */
  updatedAt: number;
  interimStatus: string | null;
  /** Teslim bloğu (teslim/onay) ya da kapanış nedeni; eski kayıtta yok. */
  result?: string | null;
  /** Son teslim anı (ms); eski kayıtta yok (o zaman `guncellendi`). */
  deliveredAt?: number | null;
  /** Koordinatörün yazdığı adımlar (is-adimlari.ts); yoksa çalışanın listesi kullanılır. */
  steps?: TaskStep[];
  /** Görev mesajından çıkan kısa başlık; eski kayıtta yok. */
  title?: string | null;
  /** Kendiliğinden (bayat) yarıda kapandığı an (ms, bayat-is.ts); yoksa yok/null. */
  staleClosedAt?: number | null;
}

export interface CourseMember {
  open: boolean;
  running: boolean;
  action?: { kind: string; detail?: string; routedTo?: string };
  todo?: {
    complete: number;
    total: number;
    ongoing?: string;
    time: string;
    items?: TaskStep[];
  };
  /** Kart iş başlığı (görev mesajından). */
  title?: string;
}

export interface CourseHeavyTask {
  role?: string;
  label: string;
  /** Sırada bekliyorsa true. */
  sirada: boolean;
  kalanMs?: number;
  tahminMs?: number;
  sureMs?: number;
}

export interface CourseWork {
  /** Commit'lenmemiş dosya sayısı. */
  degisik: number;
  /** main'de olmayan commit sayısı. */
  ileride: number;
}

export interface CourseInput {
  tasks: readonly CourseTask[];
  members: Readonly<Record<string, CourseMember | undefined>>;
  agir: readonly CourseHeavyTask[];
  /** rol + depo → worktree durumu; bilinmiyorsa null. */
  calisma: (role: string, repo: string) => CourseWork | null;
  now: number;
}

export interface Estimate {
  altMs: number;
  ustMs: number;
  /** Tahminin neye dayandığı (arayüzde küçük yazıyla gösterilir). */
  dayanak: string;
  /** Yalnız alt sınır bilinir (ör. süren ağır işin kalanı; iş ondan sonra da sürer). */
  enAz?: boolean;
}

export type CloseStatus = "guvenli" | "dikkat" | "yarida";

export interface CloseEffect {
  status: CloseStatus;
  /** Ne yarıda kalır / neye dikkat (boşsa güvenli). */
  items: string[];
  /** Açılınca kendiliğinden sürer mi (kapanış devam mesajı alır). */
  surer: boolean;
}

export interface TaskCourse {
  no: number;
  role: string;
  project: string | null;
  topic: string;
  status: TaskLedgerStatus;
  /**
   * İş bitti, kontrol bekliyor: son kayıt bir sonuç ve üye boşta (tur yok, ağır işi yok). Süre
   * bittiği anda durur; tahmin yoktur; kapatmak bu işi yarıda bırakmaz.
   */
  done: boolean;
  /** Defter iş başladı (ms). */
  basladi: number;
  /** Süren işte şimdiye dek, biten işte bitene dek geçen süre. */
  sureMs: number;
  /** Adım x/y (yapılacaklar listesi) ya da yalnız aşama adı; bilinmiyorsa null. */
  asama: { complete: number | null; total: number | null; name: string | null } | null;
  /**
   * Adım listesi: koordinatörün yazdığı adımlar, yoksa çalışanın bu işte tuttuğu yapılacaklar
   * listesi; ikisi de yoksa null (kart yalnız başlık ve durumu gösterir).
   */
  steps: TaskStep[] | null;
  /** Şu an ne yapıyor (kısa); bilinmiyorsa null. */
  simdi: string | null;
  /** Kalan süre aralığı; dayanak yoksa null. */
  tahmin: Estimate | null;
  /** Tahmin yoksa nedeni. */
  tahminYok?: string;
  kapat: CloseEffect;
}

export interface CourseSummary {
  /** Önce süren işler, sonra bitip kontrol bekleyenler (`bitti`). */
  tasks: TaskCourse[];
  /** Gerçekten süren iş sayısı (biten, kontrol bekleyen sayılmaz). */
  ongoing: number;
  /** Süren işlerin en geç bitişi (yalnız hepsinin tahmini varsa). */
  enGec: { altMs: number; ustMs: number } | null;
  /** Şimdi kapatmak süren her iş için güvenli mi. */
  guvenli: boolean;
  /** Bir işe bağlı olmayan ağır işler (ör. Kullanıcının elle başlattığı). */
  sahipsizAgir: CourseHeavyTask[];
  /** Son YARIDA_GORUNUR_MS içinde kendiliğinden yarıda kapanan işler (en yeni önce). */
  yaridaKalan?: InterruptedTask[];
}

export interface InterruptedTask {
  no: number;
  role: string;
  project: string | null;
  topic: string;
  /** Kapandığı an (ms). */
  time: number;
  /** Deftere yazılan kapanış nedeni. */
  neden: string | null;
}

/** Kendiliğinden yarıda kapanan iş `ekip durum`da bu süre görünür. */
export const HALFWAY_VISIBLE_MS = 24 * 60 * 60_000;

const OPEN: ReadonlySet<TaskLedgerStatus> = new Set(["verildi", "calisiyor", "bekliyor"]);
/** Panelde görünen işler: süren ya da teslim edilip kontrol bekleyen (onaylanan düşer). */
const VISIBLE: ReadonlySet<TaskLedgerStatus> = new Set([...OPEN, "teslim"]);
/** Onaylanan işin son değişikliği onay anıdır (çalışma süresi değil): yalnız teslimler sayılır. */
const CLOSED_COMPLETE: ReadonlySet<TaskLedgerStatus> = new Set(["teslim"]);
/** Bundan uzun "süre" gece bekleyen iştir, çalışma süresi değil: geçmişe katılmaz. */
const HISTORY_MAX_MS = 8 * 60 * 60_000;
/** Geçmiş aralığı bu oranı aşarsa (üst/alt) sayı vermek yanıltır. */
const WIDE_RATIO = 6;
/** Kart/panel metni üst sınırı (ara durum uzun teslim metni olabilir). */
export const SHORT_TEXT = 90;
/** Benzer iş süresi için en az örnek. */
export const HISTORY_MIN_SAMPLES = 4;
const MINUTES = 60_000;

const round = (ms: number) => Math.max(MINUTES, Math.round(ms / MINUTES) * MINUTES);

function percentile(ordered: number[], p: number): number {
  const i = (ordered.length - 1) * p;
  const a = Math.floor(i);
  const b = Math.ceil(i);
  return ordered[a]! + (ordered[b]! - ordered[a]!) * (i - a);
}

/** Bitmiş işlerin süreleri (ms, sıralı): önce aynı proje, yetmezse hepsi. */
export function historyDurations(
  tasks: readonly CourseTask[],
  project: string | null,
): { sureler: number[]; kapsam: "proje" | "tum" } {
  const duration = (k: CourseTask) => (k.deliveredAt ?? k.updatedAt) - k.givenAt;
  const finished = tasks.filter(
    (k) => CLOSED_COMPLETE.has(k.status) && duration(k) > 0 && duration(k) <= HISTORY_MAX_MS,
  );
  const same = finished.filter((k) => k.project === project).map(duration);
  if (same.length >= HISTORY_MIN_SAMPLES)
    return { sureler: same.sort((a, b) => a - b), kapsam: "proje" };
  return { sureler: finished.map(duration).sort((a, b) => a - b), kapsam: "tum" };
}

/** Uzun ara durum metninden ilk cümle (en çok KISA_METIN karakter). */
export function shortText(text: string | null | undefined): string | null {
  const single = (text ?? "").replace(/\s+/g, " ").trim();
  if (!single) return null;
  const sentence = /^(.+?[.!?])(\s|$)/.exec(single)?.[1] ?? single;
  return sentence.length > SHORT_TEXT
    ? `${sentence.slice(0, SHORT_TEXT - 1).trimEnd()}…`
    : sentence;
}

/** Yapılacaklar listesi şimdiki işe aitse (iş verildikten sonra değişmiş) özeti. */
function taskChecklist(task: CourseTask, u: CourseMember | undefined) {
  const y = u?.todo;
  if (!y || y.total <= 0) return null;
  const z = Date.parse(y.time);
  return Number.isFinite(z) && z >= task.givenAt ? y : null;
}

/** Ağır işin kalan süresi: sıradaysa tahmini, sürüyorsa ölçülen kalan ya da tahmin − geçen. */
function heavyRemainder(a: CourseHeavyTask): number | undefined {
  if (a.sirada) return a.tahminMs;
  if (a.kalanMs !== undefined) return a.kalanMs;
  if (a.tahminMs !== undefined && a.sureMs !== undefined) return Math.max(0, a.tahminMs - a.sureMs);
  return undefined;
}

export function estimateTask(
  task: CourseTask,
  u: CourseMember | undefined,
  heavy: CourseHeavyTask | undefined,
  all: readonly CourseTask[],
  now: number,
): { tahmin: Estimate | null; neden?: string } {
  if (task.status === "bekliyor") return { tahmin: null, neden: "cevap bekliyor" };
  const elapsed = Math.max(0, now - task.givenAt);
  const list = taskChecklist(task, u);
  let t: Estimate | null = null;
  let reason = "dayanak yok (adım listesi ya da geçmiş yok)";
  if (list && list.complete >= 1 && list.complete < list.total) {
    // Adım başına ortalama süre × kalan adım; adımlar eşit değildir: geniş aralık.
    const step = elapsed / list.complete;
    const remaining = step * (list.total - list.complete);
    t = {
      altMs: round(remaining * 0.6),
      ustMs: round(remaining * 1.6),
      dayanak: `adım ${list.complete}/${list.total} hızına göre`,
    };
  } else if (list && list.complete >= list.total) {
    t = { altMs: MINUTES, ustMs: 10 * MINUTES, dayanak: "tüm adımlar bitti, teslimde" };
  } else {
    const { sureler: durations, kapsam: scope } = historyDurations(all, task.project);
    if (durations.length >= HISTORY_MIN_SAMPLES) {
      const p25 = percentile(durations, 0.25);
      const p75 = percentile(durations, 0.75);
      const low = round(Math.max(0, p25 - elapsed));
      const upper = round(p75 - elapsed);
      if (elapsed <= p75 && upper > low * WIDE_RATIO && upper > 60 * MINUTES) {
        reason = `benzer işler ${intervalText({ altMs: p25, ustMs: p75 })} sürdü, aralık çok geniş`;
      } else if (elapsed <= p75) {
        t = {
          altMs: low,
          ustMs: upper,
          dayanak: `benzer ${durations.length} ${scope === "proje" ? "proje işinin" : "işin"} süresine göre`,
        };
      } else reason = "benzer işlerden uzun sürüyor";
    }
  }
  // Süren ağır işin kalan süresi alt sınırdır.
  const heavyRemaining = heavy ? heavyRemainder(heavy) : undefined;
  if (heavy && heavyRemaining !== undefined && heavyRemaining > 0) {
    const low = round(heavyRemaining);
    const suffix = `${heavy.sirada ? "sıradaki" : "süren"} ağır iş ~${Math.round(heavyRemaining / MINUTES) || 1} dk`;
    t = t
      ? {
          altMs: Math.max(t.altMs, low),
          ustMs: Math.max(t.ustMs, low),
          dayanak: `${t.dayanak}; ${suffix}`,
        }
      : { altMs: low, ustMs: low, dayanak: `${suffix}; sonrası bilinmiyor`, enAz: true };
  }
  if (!t) return { tahmin: null, neden: reason };
  if (t.ustMs < t.altMs) t.ustMs = t.altMs;
  return { tahmin: t };
}

/**
 * Çalışan üyenin turu kesilir maddesi. Başlık zaten "yarıda kalır" dediği için arayüz bu maddeyi
 * ayrıntıda göstermez; koordinatörün ilerleme metninde (İngilizce) görünür.
 */
export const TURN_CUT_ITEM = "work turn is cut short";
/** Eski kayıtların aynı maddesi (Türkçe). */
export const TURN_CUT_ITEM_OLD = "çalışma turu yarıda kalır";

export function closeEffect(
  task: CourseTask,
  u: CourseMember | undefined,
  heavy: CourseHeavyTask | undefined,
  work: CourseWork | null,
): CloseEffect {
  const items: string[] = [];
  let status: CloseStatus = "guvenli";
  const raise = (d: CloseStatus) => {
    if (d === "yarida" || (d === "dikkat" && status === "guvenli")) status = d;
  };
  const running = u?.running === true;
  if (heavy && !heavy.sirada) {
    items.push(`süren ağır iş kesilir${heavySuffix(heavy)}`);
    raise("yarida");
  } else if (heavy?.sirada) items.push(`sıradaki ağır iş başlamaz${heavySuffix(heavy)}`);
  if (running) {
    items.push(TURN_CUT_ITEM);
    raise("yarida");
  }
  if (work && work.degisik > 0) {
    items.push(`${work.degisik} dosya kaydedilmemiş`);
    raise("dikkat");
  }
  // Kapanış devamı (kapanis.ts) yalnız çalışan üyeye mesaj atar; boştaki uyandırılmaz.
  return { status: status, items: items, surer: running };
}

/** Ağır iş adı eki: tanınmayan ("ağır iş") ad tekrar edilmez. */
function heavySuffix(heavy: CourseHeavyTask, shape: "()" | ": " = "()"): string {
  if (!heavy.label || heavy.label === "ağır iş") return "";
  return shape === "()" ? ` (${heavy.label})` : `: ${heavy.label}`;
}

function nowText(task: CourseTask, u: CourseMember | undefined, heavy?: CourseHeavyTask) {
  if (task.status === "bekliyor")
    return task.interimStatus ? `Soru: ${shortText(task.interimStatus)}` : "Cevap bekliyor";
  if (u && !u.open) return "Terminal kapalı";
  if (u?.action?.kind === "onay") return "İzin bekliyor";
  if (u?.action?.kind === "cevap")
    return u.action.routedTo ? "Koordinatörün cevabını bekliyor" : "Cevabınızı bekliyor";
  if (heavy?.sirada) return `Ağır iş sırasında${heavySuffix(heavy, ": ")}`;
  if (u?.running) return u.todo?.ongoing ?? u.action?.detail ?? "Çalışıyor";
  return "Beklemede";
}

/**
 * İşin son kaydı çalışanın sonucu mu: teslim edildi ya da teslimden sonra yalnız koordinatörün mesajı
 * geldi (eski defterde `[devam]` teslimli işi "verildi"ye çeviriyordu; çalışan o zamandan beri ara
 * durum yazmadı). Ara durum/soru yazıldıysa (calisiyor/bekliyor) iş yeniden sürüyor demektir.
 */
export function resultWaiting(k: CourseTask): boolean {
  return k.status === "teslim" || (k.status === "verildi" && Boolean(k.result?.trim()));
}

const DONE_CLOSE: CloseEffect = { status: "guvenli", items: [], surer: false };

export function courseCompute(g: CourseInput): CourseSummary {
  const visible = g.tasks.filter((k) => VISIBLE.has(k.status));
  // Rol başına en son verilen iş (bir çalışanda tek iş sürer; eski kayıt gösterilmez).
  const lastTask = new Map<string, CourseTask>();
  for (const k of visible) {
    const o = lastTask.get(k.role);
    if (!o || k.givenAt > o.givenAt) lastTask.set(k.role, k);
  }
  const used = new Set<CourseHeavyTask>();
  const heavyFind = (role: string) => {
    const a =
      g.agir.find((x) => x.role === role && !x.sirada) ?? g.agir.find((x) => x.role === role);
    if (a) used.add(a);
    return a;
  };
  const tasks: TaskCourse[] = [...lastTask.values()]
    .sort((a, b) => a.givenAt - b.givenAt)
    .map((task): TaskCourse | null => {
      const u = g.members[task.role];
      const hasHeavy = g.agir.some((x) => x.role === task.role);
      if (resultWaiting(task) && u?.running !== true && !hasHeavy)
        return {
          no: task.no,
          role: task.role,
          project: task.project,
          topic: u?.title ?? task.title ?? task.topic ?? `İş #${task.no}`,
          status: task.status,
          done: true,
          basladi: task.givenAt,
          sureMs: Math.max(0, (task.deliveredAt ?? task.updatedAt) - task.givenAt),
          asama: null,
          steps: task.steps?.length ? task.steps.map((a) => ({ ...a, status: "bitti" })) : null,
          simdi: null,
          tahmin: null,
          kapat: DONE_CLOSE,
        };
      // Teslimli işte üye çalışıyorsa (revize, ağır iş) iş sürüyor sayılır.
      const heavy = heavyFind(task.role);
      const list = taskChecklist(task, u);
      const steps = task.steps?.length ? task.steps : (list?.items ?? null);
      // Koordinatörün adımları varsa oran onlardan: kart ve "adım x/y" aynı sayıyı söyler.
      const number = task.steps?.length ? stepCount(task.steps) : list;
      const stageName =
        (task.steps?.find((a) => a.status === "suruyor")?.text ?? list?.ongoing) ||
        shortText(task.interimStatus);
      const { tahmin: estimate, neden: reason } = estimateTask(task, u, heavy, g.tasks, g.now);
      return {
        no: task.no,
        role: task.role,
        project: task.project,
        topic: u?.title ?? task.title ?? task.topic ?? `İş #${task.no}`,
        status: task.status,
        done: false,
        basladi: task.givenAt,
        sureMs: Math.max(0, g.now - task.givenAt),
        asama:
          number || stageName
            ? { complete: number?.complete ?? null, total: number?.total ?? null, name: stageName }
            : null,
        steps: steps?.length ? steps : null,
        simdi: nowText(task, u, heavy),
        tahmin: estimate,
        ...(estimate ? {} : { tahminYok: reason }),
        kapat: closeEffect(task, u, heavy, task.repo ? g.calisma(task.role, task.repo) : null),
      };
    })
    .filter((i): i is TaskCourse => i !== null);
  const ongoing = tasks.filter((i) => !i.done);
  const finished = tasks.filter((i) => i.done);
  const allEstimated = ongoing.length > 0 && ongoing.every((i) => i.tahmin && !i.tahmin.enAz);
  const latest = allEstimated
    ? {
        altMs: Math.max(...ongoing.map((i) => i.tahmin!.altMs)),
        ustMs: Math.max(...ongoing.map((i) => i.tahmin!.ustMs)),
      }
    : null;
  const orphanHeavy = g.agir.filter((a) => !used.has(a));
  const halfwayRemaining = g.tasks
    .filter(
      (k) =>
        k.status === "yarida" && k.staleClosedAt && g.now - k.staleClosedAt <= HALFWAY_VISIBLE_MS,
    )
    .sort((a, b) => b.staleClosedAt! - a.staleClosedAt!)
    .map((k) => ({
      no: k.no,
      role: k.role,
      project: k.project,
      topic: k.title ?? k.topic ?? `İş #${k.no}`,
      time: k.staleClosedAt!,
      neden: k.result ?? null,
    }));
  return {
    tasks: [...ongoing, ...finished],
    ongoing: ongoing.length,
    enGec: latest,
    guvenli:
      ongoing.every((i) => i.kapat.status === "guvenli") && !orphanHeavy.some((a) => !a.sirada),
    sahipsizAgir: orphanHeavy,
    yaridaKalan: halfwayRemaining,
  };
}

/** "12 dk", "1 sa 5 dk"; aralıkta "10–20 dk". */
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTES));
  if (minutes < 60) return `${minutes} dk`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours} sa ${remaining} dk` : `${hours} sa`;
}

export function intervalText(t: { altMs: number; ustMs: number; enAz?: boolean }): string {
  if (t.enAz) return `en az ${durationText(t.altMs)}`;
  const a = Math.max(1, Math.round(t.altMs / MINUTES));
  const u = Math.max(1, Math.round(t.ustMs / MINUTES));
  if (a === u) return `~${durationText(t.ustMs)}`;
  if (u < 60) return `${a}–${u} dk`;
  return `${durationText(t.altMs)} – ${durationText(t.ustMs)}`;
}
