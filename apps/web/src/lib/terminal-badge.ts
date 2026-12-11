// Ekip terminali kartının durumu: ekip etkinliği + bağlantı durumu → tür, kısa etiket ve ayrıntı (saf).
// Türler yüz durumlarıyla aynı (components/face/face-state.ts DURUM: aile rengi ve etiket); öncelik
// Hata > Yenileniyor > Onay > Cevap > Bekliyor (tur bitti, iş sürüyor) > araç çağrısı > Yardımcıları
// bekliyor > Düşünüyor > Boşta.
import type {
  ActionType,
  MemberActivity,
  MemberDelivered,
  MemberOpenTask,
  MemberWaiting,
} from "@/lib/workshop/status";
import { STATUS, type FaceStatus } from "@/components/face/face-state";
import { workshopText } from "./strings-lib";

export type BadgeType = Exclude<FaceStatus, "bitti" | "uyku"> | "kapali";

export interface Badge {
  kind: BadgeType;
  /** Başlıktaki kısa durum ("Dosya okuyor", "Test çalıştırıyor"…). */
  label: string;
  /** Ne yaptığı ("team-view.tsx", "3 yardımcı ajan"); yoksa boş. */
  detail: string;
  /** Tek satır özet (telefon görünümü): ayrıntı varsa etiket · ayrıntı, yoksa etiket. */
  text: string;
}

/** Koordinatörün eylem türü → kart durumu. */
const ACTION: Record<ActionType, BadgeType> = {
  dusunuyor: "dusunuyor",
  okuyor: "okuyor",
  arama: "okuyor",
  arastiriyor: "web",
  yaziyor: "duzenliyor",
  komut: "komut",
  test: "test",
  belge: "belge",
  render: "render",
  gorsel: "gorsel",
  mesaj: "mesaj",
  bekliyor: "yardimci",
  arkaplan: "yardimci",
  onay: "onay",
  cevap: "cevap",
  yenileniyor: "yenileniyor",
};

const badge = (type: BadgeType, detail = "", label?: string): Badge => {
  const e = label ?? (type === "kapali" ? workshopText.kapali : STATUS[type].etiket);
  return { kind: type, label: e, detail: detail, text: detail ? `${e} · ${detail}` : e };
};

/** Boştaki kartın teslim ibaresi: "Teslim etti · incelemede", kart açıksa "Onayında". */
export function deliveredLabel(d: MemberDelivered): string {
  return d.card ? workshopText.delivered.card : workshopText.delivered.review;
}

/** Boştaki kartın açık görev ibaresi: "Görev açık · başlamadı" ya da "Görev açık · durdu". */
export function openTaskLabel(o: MemberOpenTask): string {
  return o.started ? workshopText.openTask.stalled : workshopText.openTask.notStarted;
}

/** Bekleme başlığı: "Test bekleniyor", "Sırada bekliyor", "Cevap bekliyor". */
export function waitingLabel(w: MemberWaiting): string {
  const t = workshopText.waiting;
  if (w.kind === "task") return t[w.task ?? "open"];
  if (w.queued) return t.queued;
  return t[w.job];
}

/**
 * baglanti: terminalin kendi WebSocket durumu ("kopuk"/"kapali" önce gelir); `yenileniyor`: bağlı
 * olduktan sonra yeniden bağlanıyor (ilk açılış sayılmaz).
 * uye: koordinatörün ekip etkinliği; bayatsa undefined verilir.
 */
export function terminalBadge(
  connection: "baglaniyor" | "acik" | "kapali" | "kopuk",
  member: Pick<MemberActivity, "running" | "action" | "waiting" | "openTask"> | undefined,
  refreshing = false,
): Badge {
  if (connection === "kopuk") return badge("kapali", "", workshopText.noConnection);
  if (connection === "kapali") return badge("kapali");
  if (connection === "baglaniyor" && refreshing) return badge("yenileniyor");
  const e = member?.action;
  // Tur bitti ama iş sürüyor: koordinatör izin/cevap beklerken beklemeyi yazmaz, yine de önce onlar.
  if (member?.waiting && e?.kind !== "onay" && e?.kind !== "cevap" && e?.kind !== "yenileniyor")
    return badge("waiting", member.waiting.detail, waitingLabel(member.waiting));
  // Koordinatöre yönlenen soru (2026-12-07): kullanıcıyı değil koordinatörü bekliyor.
  // Üst satırdaki etiket kısa (dar kartta kesilmesin), gövde metni uzun.
  if (e?.kind === "cevap" && e.routedTo)
    return {
      ...badge("waiting", "", workshopText.coordinatorAnswerShort),
      text: workshopText.coordinatorAnswer,
    };
  if (e) {
    const type = ACTION[e.kind] ?? "dusunuyor";
    if (type === "mesaj") return badge(type, e.recipient ? `@${e.recipient}` : "");
    // Yalnız arka plan komutu: bekleme yüzü aynı, etiket yardımcı demez.
    if (e.kind === "arkaplan") return badge(type, e.detail ?? "", workshopText.arkaplan);
    return badge(
      type,
      type === "dusunuyor" || type === "onay" || type === "cevap" ? "" : (e.detail ?? ""),
    );
  }
  // Tur sürüyor ama araç bilgisi yok: Düşünüyor.
  if (member?.running) return badge("dusunuyor");
  // Tur bitti, açık görev teslim edilmedi: boştur (yüz boşta), etiket görevin hâlini söyler.
  if (member?.openTask)
    return badge("bosta", `#${member.openTask.no}`, openTaskLabel(member.openTask));
  return badge("bosta");
}
