// Ekip atölyesi (/ekip): koordinatörün yazdığı ekip etkinliğini sahnedeki görünümlere çevirir (saf).
// Alanlar @workspace/db TeamActivity ile aynı; eylem/mesajlar/sonTeslim yoksa eski kayıttır.
import { defaultRoleName } from "@workspace/shared";
import { workshopText } from "../strings-lib";
import { activeLanguage } from "../language";

export type ActionType =
  | "dusunuyor"
  | "okuyor"
  | "yaziyor"
  | "komut"
  | "arama"
  | "arastiriyor"
  | "mesaj"
  | "onay"
  | "cevap"
  | "bekliyor"
  | "arkaplan"
  | "test"
  | "belge"
  | "render"
  | "gorsel"
  | "yenileniyor";

export interface MemberActivity {
  open: boolean;
  running: boolean;
  lastOutput: string | null;
  action?: {
    kind: ActionType;
    detail?: string;
    recipient?: string;
    time: string;
    routedTo?: string;
  };
  /** Üyenin koordinatöre son "bitti" bildirimi (ISO). */
  lastDelivery?: string;
  /** Son adımlar (en eski önce): ekip kartındaki canlı akış. */
  steps?: Step[];
  /** Şimdiki iş: son görev mesajından kısa başlık (kartta yüzün üstünde). */
  task?: MemberTask;
  /** Süren turun başladığı an (ISO): kartın çalışma süresi sayacı; boştayken yok. */
  turnStartedAt?: string;
  /** Çalışan yardımcı ajan sayısı (kartın alt ortasındaki işaret), Fable hariç. */
  helpers?: number;
  /** Çalışan Fable yardımcısı sayısı (işarette ayrı nokta). */
  fableHelpers?: number;
  /** Tur bitti ama iş sürüyor: neyi bekliyor (kartta "Test bekleniyor"); yoksa yok. */
  waiting?: MemberWaiting;
  /** Son işini teslim etti, incelemede (kart boşta, küçük "Teslim etti" ibaresi); yoksa yok. */
  delivered?: MemberDelivered;
  /** Tur bitti, açık görev teslim edilmedi (kart boşta, "Görev açık · başlamadı/durdu"); yoksa yok. */
  openTask?: MemberOpenTask;
}

/** Turu bitmiş ama işi sürmekte olan üyenin beklemesi; @workspace/db TeamWaiting ile aynı. */
export interface MemberWaiting {
  kind: "heavy" | "background" | "task";
  job: "test" | "render" | "build" | "helper" | "other";
  detail: string;
  queued?: boolean;
  task?: "open" | "question";
  since: string;
}

/** Boştaki üyenin teslim edilmemiş açık görevi; @workspace/db TeamOpenTask ile aynı. */
export interface MemberOpenTask {
  no: number;
  title: string;
  /** Çalışan ilerleme yazdı mı; yazmadıysa "başlamadı". */
  started: boolean;
  done?: number;
  total?: number;
  since: string;
}

/** Teslim edilmiş, incelemedeki iş (üye boştadır); @workspace/db TeamDelivered ile aynı. */
export interface MemberDelivered {
  no: number;
  title: string;
  since: string;
  /** Onay kartı açık: Yöneticinin onayında. */
  card?: boolean;
}

/** Üyenin şimdiki işi; @workspace/db TeamIs ile aynı. */
export interface MemberTask {
  title: string;
  project?: string;
  /** Görev mesajının geldiği an (ISO). */
  time: string;
}

/** Adım satırının türü (kartta simge ve renk); @workspace/db TeamAdim ile aynı. */
export type StepType =
  "baslangic" | "okuma" | "arama" | "web" | "dosya" | "komut" | "mesaj" | "skill" | "ajan" | "arac";

/** Bir adım: kısa Türkçe metin, düzenlemede +/− satır, bitti mi (✓) sürüyor mu (›). */
export interface Step {
  id: string;
  /** Satırın türü (simge ve renk); eski kayıtta yok. */
  kind?: StepType;
  text: string;
  /** Bitince görünen metin; yoksa metin. */
  doneText?: string;
  /** Kod görünümü: araç adı ve kısa argüman ("Bash", "npm test"); eski kayıtta yok. */
  tool?: string;
  argument?: string;
  /** Birleşen ardışık çağrı sayısı (2+). */
  count?: number;
  added?: number;
  removed?: number;
  done: boolean;
  time: string;
}

export interface TeamMessage {
  id: string;
  sender: string;
  recipient: string;
  time: string;
  summary?: string;
}

export interface TeamActivity {
  updated: string;
  members: Record<string, MemberActivity>;
  messages?: TeamMessage[];
}

export interface WorkshopQueueItem {
  no: number;
  text: string;
  status: "bekliyor" | "suruyor" | "onay_bekliyor" | "takildi";
}

export interface WorkshopDelivery {
  name: string;
  project: string;
  projeAdi: string;
  yol: string;
  time: string;
}

export interface WorkshopData {
  etkinlik: TeamActivity | null;
  kuyruk: WorkshopQueueItem[];
  teslimler: WorkshopDelivery[];
}

/** Sahnedeki robotun hâli. */
export type View = "bilinmiyor" | "kapali" | "bosta" | "calisiyor" | "onay";

/** Kayıt bu süreden eskiyse (koordinatör yazmıyorsa) durum bilinmez. */
export const ACTIVITY_OLD_MS = 30_000;

export function view(activity: TeamActivity | null, id: string, now = Date.now()): View {
  if (!activity || now - new Date(activity.updated).getTime() > ACTIVITY_OLD_MS) {
    return "bilinmiyor";
  }
  const u = activity.members[id];
  if (!u || !u.open) return "kapali";
  // Koordinatöre yönlenen soru kullanıcıyı beklemez: koordinatörün cevabına dek çalışıyor sayılır.
  if (u.action?.kind === "cevap" && u.action.routedTo) return "calisiyor";
  if (u.action?.kind === "onay" || u.action?.kind === "cevap") return "onay";
  if (u.action || u.running) return "calisiyor";
  return "bosta";
}

/** Kartta ve etikette gösterilen "şu an ne yapıyor" satırı. */
export function currentActivity(
  activity: TeamActivity | null,
  id: string,
  now = Date.now(),
  names: Record<string, string> = {},
): string {
  const g = view(activity, id, now);
  if (g === "bilinmiyor") return workshopText.statusUnknown;
  if (g === "kapali") return workshopText.terminalClosed;
  const e = activity?.members[id]?.action;
  if (!e) return g === "calisiyor" ? workshopText.calisiyor : workshopText.bosta;
  if (e.kind === "cevap" && e.routedTo) return workshopText.coordinatorAnswer;
  const base = workshopText.eylem[e.kind];
  if (e.kind === "mesaj" && e.recipient)
    return workshopText.messageTyping(
      names[e.recipient] ?? defaultRoleName(e.recipient, activeLanguage()),
    );
  return e.detail ? `${base}: ${e.detail}` : base;
}

/** Daha önce uçurulmamış mesajlar (id ile). `gorulen` yerinde güncellenir. */
export function newMessages(
  messages: TeamMessage[] | undefined,
  seen: Set<string>,
  valid: ReadonlySet<string>,
): TeamMessage[] {
  const out: TeamMessage[] = [];
  for (const m of messages ?? []) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    if (valid.has(m.sender) && valid.has(m.recipient) && m.sender !== m.recipient) out.push(m);
  }
  return out;
}

/** sonTeslim alanı değişen üyeler (ilk yüklemede parıltı yok). */
export function newDeliveries(previous: TeamActivity | null, now: TeamActivity | null): string[] {
  if (!previous || !now) return [];
  return Object.entries(now.members)
    .filter(([id, u]) => u.lastDelivery && u.lastDelivery !== previous.members[id]?.lastDelivery)
    .map(([id]) => id);
}
