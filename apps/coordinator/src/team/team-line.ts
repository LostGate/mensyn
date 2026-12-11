// Canlı ekip satırı (2026-12-07): koordinatör her pas öncesi `team status` çalıştırıyordu (her seferinde
// ~1-2k token araç çıktısı). Farkındalık döngüsünün bellekteki son durumundan kısa bir `[Ekip · …]`
// bloğu üretilir ve kullanıcı mesajına gizli eklenir. Yalnız iş dağıtmaya gereken kısım: üye, boşta/meşgul,
// elindeki iş, kuyruk; ağır iş sırası ve uyarı varsa onlar. Sürüm, son olaylar, commit yok.
// Bir önceki turdan beri değişmediyse tek satıra iner: `[Ekip · değişmedi]`.
import { readableLabel } from "@workspace/nazik/queue.mjs";
import { address, roleLabel } from "@workspace/shared";
import { heavyTaskStatus, type HeavyTaskStatus } from "./heavy-job-status";
import type { StatusView } from "./awareness-run";

/** Görev özeti bu kadar karakterde kesilir (tek satır). */
export const TASK_SUMMARY_MAX = 90;
export const TEAM_LINE_UNCHANGED = "[Ekip · değişmedi]";

type Member = StatusView["uyeler"][number];

const STATUS: Record<Member["durum"], string> = {
  calisiyor: "meşgul",
  onay: "meşgul · ONAY BEKLİYOR",
  cevap: "meşgul · CEVAP BEKLİYOR",
  waiting: "meşgul",
  bosta: "boşta",
  kapali: "kapalı",
};

function short(text: string, max = TASK_SUMMARY_MAX): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Bekleme nedeni, süresiz (süre her dakika değişir, "değişmedi" bozulmasın). */
function waitingWhat(u: Member): string | null {
  const w = u.waiting;
  if (!w) return null;
  if (w.kind === "heavy") return w.queued ? "ağır iş sırada" : "ağır iş çalışıyor";
  if (w.kind === "background")
    return w.job === "helper" ? "yardımcılar çalışıyor" : "arka plan işi";
  return w.task === "question" ? "koordinatöre soru sordu" : "açık iş, teslim yok";
}

function memberLine(u: Member): string {
  const parts = [`${u.label} @${u.id}: ${STATUS[u.durum]}`];
  const wait = u.durum === "waiting" ? waitingWhat(u) : null;
  if (wait) parts.push(wait);
  if (u.openTask) {
    const o = u.openTask;
    const steps = o.total ? ` ${o.done ?? 0}/${o.total}` : "";
    parts.push(`#${o.no} görev açık, ${o.started ? "durdu" : "başlamadı"}${steps}, teslim yok`);
  }
  if (u.delivered)
    parts.push(
      `#${u.delivered.no} teslim etti, ${u.delivered.card ? "kart onayda" : "inceleme bekliyor"}`,
    );
  const [current, ...queue] = u.isler;
  if (current) parts.push(`${current.proje ?? "genel"}: ${short(current.ozet || "(özet yok)")}`);
  if (queue.length) parts.push(`kuyruk +${queue.length}`);
  return `- ${parts.join(" · ")}`;
}

function heavyLine(a: HeavyTaskStatus | null): string | null {
  if (!a) return null;
  const running = a.sira.filter((g) => g.calisiyor);
  const waiting = a.sira.length - running.length;
  if (!running.length && !waiting && !a.odak.acik) return null;
  const items = running.map((g) => {
    const owner = g.sahip === "kullanici" ? address() : g.rol ? roleLabel(g.rol) : "?";
    const name = short(g.etiket || readableLabel(g.cmd), 40);
    return `${g.duraklatildi ? "duraklatıldı" : "çalışıyor"} ${name} (${owner}, ${g.proje ?? "?"})`;
  });
  if (waiting) items.push(`${waiting} sırada`);
  if (a.odak.acik) items.push("odak modu açık");
  return `Ağır iş: ${items.join(" · ")}`;
}

/**
 * Satırın gövdesi (saatsiz; karşılaştırma bununla). Durum yoksa null: koordinatör `team status`
 * çalıştırır (döngü henüz tik atmadı ya da durdu).
 */
export function teamLineBody(
  view: StatusView | null,
  heavy: HeavyTaskStatus | null,
): string | null {
  if (!view) return null;
  const lines = view.bagli
    ? view.uyeler.map(memberLine)
    : ["- terminal sunucusuna bağlı değil: üye durumu bilinmiyor (`team status` çalıştır)"];
  if (view.bagli && !lines.length) lines.push("- ekipte çalışan yok");
  const h = heavyLine(heavy);
  if (h) lines.push(h);
  if (view.uyarilar.length)
    lines.push(`Uyarı: ${view.uyarilar.map((x) => short(x, 160)).join(" | ")}`);
  return lines.join("\n");
}

/** Tam blok: başlık + gövde. `hour` "14:05" biçiminde. */
export function teamLineText(body: string, hour: string): string {
  return `[Ekip · ${hour} · canlı durum, \`team status\` gerekmez]\n${body}`;
}

/**
 * Oturuma eklenecek metin ve yeni "son gönderilen" gövde. Gövde öncekiyle aynıysa tek kelime;
 * durum yoksa hiçbir şey eklenmez ve son gönderilen sıfırlanır (bir sonraki tam gider).
 */
export function nextTeamLine(
  body: string | null,
  lastSent: string | null,
  hour: string,
): { text: string | null; lastSent: string | null } {
  if (body === null) return { text: null, lastSent: null };
  if (body === lastSent) return { text: TEAM_LINE_UNCHANGED, lastSent };
  return { text: teamLineText(body, hour), lastSent: body };
}

export function clockText(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Canlı gövde: farkındalık döngüsünün bellekteki durumu + ağır iş sırası (diskten, ucuz).
 * Ağır iş okunamazsa o kısım atlanır; satır yine gider.
 */
export function liveTeamLineBody(
  awareness: { liveView(): StatusView | null } | null,
  log: { warn: (o: object, m: string) => void },
  heavy: () => HeavyTaskStatus = heavyTaskStatus,
): string | null {
  const view = awareness?.liveView() ?? null;
  if (!view) return null;
  let h: HeavyTaskStatus | null = null;
  try {
    h = heavy();
  } catch (err) {
    log.warn({ err }, "could not read the heavy-job queue for the team line");
  }
  return teamLineBody(view, h);
}
