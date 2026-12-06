// Başlıktaki "Kapatacağım" düğmesi ve kapanış penceresinin görünüm modeli (saf): /api/team/progress
// cevabından düğme metni, üst durum satırı ve süren işlerin "kapatınca ne olur" satırları. İşlerin
// ilerlemesi (adım, süre, şu an ne yapıyor) burada yok: tek yeri sohbetteki iş paneli
// (lib/is-listeleri.ts). Kapanış hazırlığı sürerken satırlar üye üye hazırlık durumunu taşır.
import type { CourseSummary, TaskCourse, CloseStatus } from "@workspace/shared";
import { TURN_CUT_ITEM, TURN_CUT_ITEM_OLD } from "@workspace/shared";
import type { ShutdownProgress, ShutdownMember } from "@/lib/team-shutdown";
import { texts } from "@/lib/strings";
import { lazy } from "./language";

export interface ProgressData {
  gidisat: CourseSummary & {
    adlar: Record<string, string>;
    simdi: Record<string, string>;
    canli: boolean;
    now: number;
  };
  kapanis: ShutdownProgress | null;
}

export type Tone = "running" | "waiting" | "error" | "done" | "idle";

const t = lazy(() => texts.kapanis);

/** Yarıda kalan ama açılınca kendiliğinden süren iş hata değil, dikkattir (amber). */
function closeTone(d: CloseStatus, lasts: boolean): Tone {
  if (d === "guvenli") return "done";
  return d === "yarida" && !lasts ? "error" : "waiting";
}

/** Başlık zaten "yarıda kalır" diyor: aynı maddeyi ayrıntıda tekrarlama (eski Türkçe biçimi de). */
const TURN_CUT_ITEMS = new Set([TURN_CUT_ITEM, TURN_CUT_ITEM_OLD]);

export interface Line {
  id: string;
  ad: string;
  konu: string | null;
  kapat: { ton: Tone; metin: string; ayrinti: string } | null;
  preparation: { ton: Tone; metin: string; ayrinti: string | null } | null;
}

/** Hazırlık sürüyor mu (dosya "sürüyor" ve süreç yazıyor). */
export const preparationOngoing = (k: ShutdownProgress | null): boolean => k?.asama === "suruyor";

/** Son hazırlık ekranda gösterilecek mi: sürüyor ya da yeni bitti (10 dk içinde). */
export function showPreparation(k: ShutdownProgress | null, now: number): boolean {
  if (!k) return false;
  return k.asama === "suruyor" || now - k.guncellendi < 10 * 60_000;
}

function preparationStatus(u: ShutdownMember): Line["preparation"] {
  const d = u.durum ?? (u.hazir ? "hazir" : "takildi");
  const tone: Tone =
    d === "hazir" ? "done" : d === "bekleniyor" ? "running" : d === "eksik" ? "waiting" : "error";
  const detail = d === "hazir" ? (u.devirNotu === true ? t.hasNote : null) : (u.neden ?? null);
  return { ton: tone, metin: t.member[d], ayrinti: detail };
}

function taskRow(i: TaskCourse, v: ProgressData["gidisat"]): Line {
  return {
    id: i.role,
    ad: v.adlar[i.role] ?? i.role,
    konu: i.topic,
    kapat: {
      ton: closeTone(i.kapat.status, i.kapat.surer),
      metin: t.onClose[i.kapat.status],
      ayrinti: [
        ...i.kapat.items.filter((m) => !TURN_CUT_ITEMS.has(m)),
        i.kapat.surer ? t.surer : t.doesNotLast,
      ].join(" · "),
    },
    preparation: null,
  };
}

export function lines(v: ProgressData, now: number): Line[] {
  // Biten (kontrol bekleyen) iş kapatmaktan etkilenmez: satırı yok.
  const s = v.gidisat.tasks.filter((i) => !i.done).map((i) => taskRow(i, v.gidisat));
  const k = showPreparation(v.kapanis, now) ? v.kapanis : null;
  if (!k || k.asama === "vazgecildi" || k.asama === "hata") return s;
  for (const u of k.uyeler) {
    const existing = s.find((x) => x.id === u.id);
    if (existing) existing.preparation = preparationStatus(u);
    else
      s.push({
        id: u.id,
        ad: u.label,
        konu: null,
        kapat: null,
        preparation: preparationStatus(u),
      });
  }
  return s;
}

/** Üst satır: kapatmak güvenli mi, kaç iş yarıda kalır. */
export function upperStatus(v: ProgressData): { ton: Tone; metin: string } {
  const tasks = v.gidisat.tasks.filter((i) => !i.done);
  const halfway = tasks.filter((i) => i.kapat.status === "yarida").length;
  const attention = tasks.filter((i) => i.kapat.status === "dikkat").length;
  if (halfway) {
    const doesNotLast = tasks.some((i) => i.kapat.status === "yarida" && !i.kapat.surer);
    return { ton: doesNotLast ? "error" : "waiting", metin: t.halfwayStays(halfway) };
  }
  if (attention) return { ton: "waiting", metin: t.dikkat(attention) };
  return { ton: "done", metin: t.guvenli };
}

/** Başlıktaki düğme (telefonda kısa: "1/3", "Hazır"): hazırlıkta "Hazırlanıyor 1/3", bitince "Kapatabilirsiniz", yoksa "Kapatacağım". */
export function pillText(
  v: ProgressData | null,
  now: number,
  short = false,
): { metin: string; ton: Tone } {
  const k = v?.kapanis;
  if (k?.asama === "suruyor") {
    const ready = k.uyeler.filter((u) => u.hazir).length;
    return {
      metin: !k.uyeler.length
        ? short
          ? t.pillPreparingShort
          : t.pillPreparingEmpty
        : short
          ? `${ready}/${k.uyeler.length}`
          : t.pillPreparing(ready, k.uyeler.length),
      ton: "running",
    };
  }
  if (k?.asama === "bitti" && now - k.guncellendi < 10 * 60_000)
    return {
      metin: short ? t.pillReadyShort : t.pillReady,
      ton: k.uyeler.every((u) => u.hazir) ? "done" : "waiting",
    };
  return { metin: t.button, ton: "idle" };
}
