// Farkındalık olaylarının koordinatör oturumlarına teslimi (farkindalik.ts). Gürültü yapmaz:
// - acil olaylar (onayda takılma, dönmeyen/takılı iş, başarısız güncelleme, sağlık uyarısı) kısa bir
//   bekleme içinde birleştirilip oturum başına TEK sistem bildirimi olarak gider (koordinatör uyanır);
// - bilgi olayları (main'e alındı, canlı güncelleme, uyarı kalktı) uyandırmaz: oturumun bir sonraki
//   mesajına gizli bağlam olarak eklenir (ya da bir acil bildirimin altına);
// - rutin olaylar (işe başladı, boşa düştü, sistemin terminal yenilemesi) hiç eklenmez (2026-12-01:
//   her mesaja eklenen satırlar koordinatör bağlamını dolduruyordu); `ekip durum`da görünmeye devam eder.
// Aynı metin tekrar etmez. Üyelere hiçbir şey gönderilmez.
import type { Target, Event, EventTurn } from "./awareness";
import { address } from "@workspace/shared";

/** İlk acil olaydan sonra diğerlerinin birikmesi için bekleme. */
export const MERGING_MS = 20_000;
/** Oturum başına bekleyen bilgi satırı üst sınırı (eskiler düşer). */
export const INFO_MAX = 12;

export interface SubmitDependency {
  /**
   * Oturuma sistem bildirimi (koordinatörü uyandırır). proje null: genel oturum. sessiz: yalnız oturum
   * yaşam döngüsü olayları (terminal yenilendi); okunmamış göstergesi ve sesli bildirim çıkarmaz.
   */
  notify: (project: string | null, text: string, silent?: boolean) => boolean;
  /** Şu an açık proje oturumları ("hepsi" hedefi için). */
  openProjects: () => string[];
}

const key = (p: string | null) => p ?? "";

/** Oturum yaşam döngüsü olayları: yalnız bunlardan oluşan bildirim sessizdir (sohbette görünür). */
const SILENT_EVENTS: ReadonlySet<EventTurn> = new Set(["yenilendi"]);

/** Bilgi olarak gelince koordinatöre hiç iletilmeyen rutin olaylar (acil olan yenileme yine gider). */
export const ROUTINE_EVENTS: ReadonlySet<EventTurn> = new Set(["basladi", "bosta", "yenilendi"]);

export class AwarenessSubmit {
  private acil = new Map<
    string,
    { proje: string | null; lines: string[]; ilk: number; sessiz: boolean }
  >();
  private bilgi = new Map<string, string[]>();

  constructor(private readonly d: SubmitDependency) {}

  private hedefler(h: Target[]): (string | null)[] {
    const out = new Set<string | null>();
    for (const x of h) {
      if (x === "hepsi") {
        out.add(null);
        for (const p of this.d.openProjects()) out.add(p);
      } else out.add(x);
    }
    return [...out];
  }

  ekle(events: Event[]): void {
    for (const o of events) {
      for (const p of this.hedefler(o.target)) {
        const k = key(p);
        if (o.acil) {
          const a = this.acil.get(k) ?? { proje: p, lines: [], ilk: o.zaman, sessiz: true };
          if (!SILENT_EVENTS.has(o.tur)) a.sessiz = false;
          // Beklemeden gidecek olay: birikmiş acillerle birlikte bu tikte gönderilir.
          if (o.hemen) a.ilk = Math.min(a.ilk, o.zaman - MERGING_MS);
          if (!a.lines.includes(o.metin)) a.lines.push(o.metin);
          this.acil.set(k, a);
        } else if (!ROUTINE_EVENTS.has(o.tur)) {
          const b = this.bilgi.get(k) ?? [];
          // Aynı olay (saatten bağımsız aynı metin) blokta bir kez.
          if (!b.some((s) => s.endsWith(` ${o.metin}`))) b.push(`${hour(o.zaman)} ${o.metin}`);
          this.bilgi.set(k, b.slice(-INFO_MAX));
        }
      }
    }
  }

  /** Bekleme dolan acil bildirimleri gönderir; gönderilen oturum sayısı. */
  tick(now: number): number {
    let n = 0;
    for (const [k, a] of this.acil) {
      if (now - a.ilk < MERGING_MS) continue;
      const info = this.bilgi.get(k) ?? [];
      const text =
        a.lines.map((s) => `- ${s}`).join("\n") +
        (info.length ? `\n\nAlso (info):\n${info.map((s) => `- ${s}`).join("\n")}` : "");
      if (this.d.notify(a.proje, text, a.sessiz && info.length === 0)) {
        this.acil.delete(k);
        this.bilgi.delete(k);
        n++;
      }
    }
    return n;
  }

  /** Oturumun bir sonraki mesajına eklenecek gizli bağlam (tüketilir). */
  extraContext(project: string | null): string | null {
    const k = key(project);
    const b = this.bilgi.get(k);
    if (!b?.length) return null;
    this.bilgi.delete(k);
    return `[System · recent team events, not written by ${address()}]\n${b.map((s) => `- ${s}`).join("\n")}`;
  }
}

function hour(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
