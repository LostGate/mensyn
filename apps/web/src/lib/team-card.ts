// Ekip kartının içeriği (saf): kartın hâli, çalışan kartın adım ilerlemesi ve boştaki kartın son işi.
// Hâl görünümü belirler: yalnız çalışan kartta canlı yüz ve kare saatine bağlı gösterge vardır;
// boşta ve kapalı kart durağandır (kare saatine abone olmaz).
import type { TaskStep, TaskCourse } from "@workspace/shared";
import type { MemberActivity } from "@/lib/workshop/status";
import { teamLibText } from "./strings-lib";
import { teamExtraText } from "./strings-extra";
import { deliveredLabel, openTaskLabel, waitingLabel } from "./terminal-badge";

/** Kartın hâli: çalışan (canlı), kullanıcıyı bekleyen, boşta (durağan), kapalı (durağan, koyu). */
export type CardState = "calisiyor" | "bekliyor" | "bosta" | "kapali";

/** Yüz hâli (face-state.ts YuzDurumu) ve bekleyen iş → kart hâli. */
export function cardState(face: string, waiting: boolean): CardState {
  if (waiting) return "bekliyor";
  if (face === "bosta") return "bosta";
  // Kapalı terminal, kopmuş bağlantı ve yenilenen terminal: iş yok, kart durağan.
  if (face === "uyku" || face === "hata" || face === "yenileniyor") return "kapali";
  return "calisiyor";
}

/** Canlı (kare saatine bağlı) gösterge taşıyan hâl mi. */
export const liveState = (h: CardState): boolean => h === "calisiyor" || h === "bekliyor";

export interface Progress {
  /** Biten / toplam adım; adım listesi yoksa null. */
  tamam: number | null;
  toplam: number | null;
  /** Şu anki adımın metni (yoksa ne yaptığı); hiçbiri yoksa null. */
  simdi: string | null;
  adimlar: TaskStep[];
  proje: string | null;
  baslik: string | null;
}

/** Çalışan kartın ana bilgisi: iş gidişatı (defter adımları) varsa ondan, yoksa üyenin son adımından. */
export function progress(is: TaskCourse | undefined, member: MemberActivity | undefined): Progress {
  const steps = is?.steps ?? [];
  const numbered = steps.length > 0;
  const ongoing = steps.find((a) => a.status === "suruyor")?.text ?? null;
  const lastStep = member?.steps?.at(-1);
  const lastStepText = lastStep
    ? lastStep.tool
      ? `${lastStep.tool}${lastStep.argument ? ` · ${lastStep.argument}` : ""}`
      : lastStep.text || null
    : null;
  // Tur bitti, iş sürüyor: şu an olan şey beklemedir. Başlık rozeti "Test bekleniyor" der; gövde
  // neyin beklendiğini ("work land"), ayrıntı yoksa rozetin metnini yazar.
  const w = member?.waiting;
  const waiting = w ? (w.kind !== "task" && w.detail) || waitingLabel(w) : null;
  return {
    tamam: numbered ? steps.filter((a) => a.status === "bitti").length : null,
    toplam: numbered ? steps.length : null,
    simdi: waiting ?? ongoing ?? is?.asama?.name ?? is?.simdi ?? lastStepText,
    adimlar: steps,
    proje: member?.task?.project ?? is?.project ?? null,
    baslik: member?.task?.title ?? is?.topic ?? null,
  };
}

export interface IdleInfo {
  sonIs: string | null;
  proje: string | null;
  /** Boşa düştüğü an (ms): son teslim ya da son adım; bilinmiyorsa null. */
  beri: number | null;
  /** Son iş teslim edildi, incelemede: küçük ikincil ibare ("Teslim etti · incelemede"); yoksa null. */
  teslim: string | null;
  /**
   * Tur bitti, açık görev teslim edilmedi: başlık rozetinin metni ("Görev açık · başlamadı") ve küçük
   * satır ("#244 · 0/5 adım · teslim yok", adımsız kısa hâli `short`); yoksa null. Kartta "Son iş" yerine "Açık görev" yazar.
   */
  acik: { label: string; line: string; short: string } | null;
}

/** Boştaki kartın küçük yazısı: son iş ve ne zamandır boşta. */
export function idleInfo(member: MemberActivity | undefined, is: TaskCourse | undefined): IdleInfo {
  const times = [
    member?.lastDelivery,
    member?.steps?.at(-1)?.time,
    ...(is?.done ? [new Date(is.basladi + is.sureMs).toISOString()] : []),
  ]
    .map((z) => (z ? Date.parse(z) : NaN))
    .filter((n) => Number.isFinite(n));
  return {
    sonIs: member?.task?.title ?? is?.topic ?? null,
    proje: member?.task?.project ?? is?.project ?? null,
    beri: times.length ? Math.max(...times) : null,
    teslim: member?.delivered ? deliveredLabel(member.delivered) : null,
    acik: member?.openTask
      ? {
          label: openTaskLabel(member.openTask),
          line: teamExtraText.openTaskLine(
            member.openTask.no,
            member.openTask.done,
            member.openTask.total,
          ),
          short: teamExtraText.openTaskLine(member.openTask.no),
        }
      : null,
  };
}

/** "az önce", "12 dk", "2 sa", "3 gün" (boşta süresi; dakika ölçeğinde). */
export function idleDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return teamLibText.justNow;
  if (minutes < 60) return teamLibText.dk(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return teamLibText.hours(hours);
  return teamLibText.gun(Math.floor(hours / 24));
}

/** Rol başına iş: süren iş önce, yoksa kontrol bekleyen (bitmiş) son iş. */
export function roleTasks(tasks: readonly TaskCourse[]): Record<string, TaskCourse> {
  const result: Record<string, TaskCourse> = {};
  for (const is of tasks) {
    const o = result[is.role];
    if (!o || (o.done && !is.done) || (o.done === is.done && is.basladi > o.basladi))
      result[is.role] = is;
  }
  return result;
}
