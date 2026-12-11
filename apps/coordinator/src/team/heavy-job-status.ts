// `ekip durum` sonundaki ağır iş bölümü (2026-11-02): nazik sırasında çalışan iş (sahibi, projesi,
// süresi), sıradakiler ve odak modunun durumu. Kullanıcı "arkada ne var" diye sorduğunda koordinatör
// (sesli mod dahil) buradan cevap verir. Sıra dosyalarına yalnız bakar, ölü girişi silmez.
// Slotu uzun süre tutan iş ve boştaki iş (CPU'suz, çıktısız) işaretlenir; boşta kalıp slotu bırakan
// iş (sürüyor ama slot saymaz) ayrı satırda, kapatma komutuyla görünür.
import { progressText, renderProgress, type RenderIlerlemesi } from "@workspace/nazik/progress.mjs";
import { readFocus, durationText, type OdakDurumu } from "@workspace/nazik/focus.mjs";
import {
  configSlot,
  releasedEntries,
  entries,
  readableLabel,
  queueStatus,
  type SiraDurumGirisi,
  type SiraGirisi,
} from "@workspace/nazik/queue.mjs";
import { address, roleLabel } from "@workspace/shared";
import { processAlive } from "./throttle-queue";

/** Slotu bu kadar tutan çalışan iş "uzun süredir" işaretlenir. */
export const LONG_HOLDING_MS = 30 * 60_000;
/** Çalışan iş bu kadar boştaysa (CPU'suz, çıktısız) gösterilir. */
export const IDLE_GOSTER_MS = 60_000;

export interface HeavyTaskStatus {
  sira: (SiraDurumGirisi & { ilerleme?: RenderIlerlemesi })[];
  /** Boşta kalıp slotu bırakan, süren işler. */
  birakilan?: SiraGirisi[];
  slot: number;
  odak: OdakDurumu;
}

/** Canlı sıra (yaşayan girişler, çalışanlar önce) + slot + odak. */
export function heavyTaskStatus(
  o: {
    dir?: string;
    slot?: number;
    odak?: OdakDurumu;
    alive?: (pid: number) => boolean;
    ilerleme?: typeof renderProgress;
  } = {},
): HeavyTaskStatus {
  const alive = o.alive ?? processAlive;
  const slot = o.slot ?? configSlot();
  const live = entries(o.dir).filter((g) => alive(g.pid));
  return {
    // çalışan kare dizili render: çıktı klasöründen biten/toplam kare ve tahmini bitiş
    sira: queueStatus(live, slot).map((g) => {
      const i = g.calisiyor ? (o.ilerleme ?? renderProgress)(g) : undefined;
      return i ? { ...g, ilerleme: i } : g;
    }),
    birakilan: releasedEntries(live),
    slot,
    odak: o.odak ?? readFocus(),
  };
}

/** "çalışan (calisan5)" / "kullanıcı"; rol yoksa "bilinmeyen başlatan". */
function owner(g: SiraGirisi): string {
  if (g.sahip === "kullanici") return address();
  if (!g.rol) return "starter unknown";
  const name = roleLabel(g.rol);
  return name === g.rol ? name : `${name} (${g.rol})`;
}

function line(g: HeavyTaskStatus["sira"][number], now: number): string {
  const name = g.etiket || readableLabel(g.cmd);
  const parts = [owner(g), g.proje ?? "project unknown"];
  if (g.calisiyor) {
    const head = Date.parse(g.basladi ?? g.sirayaGiris ?? "");
    const duration = Number.isFinite(head) ? `for ${durationText(now - head)}` : "duration unknown";
    const status = g.duraklatildi ? `paused${g.duraklatan ? ` (${g.duraklatan})` : ""}` : "running";
    const headEmpty = Date.parse(g.bostaBasi ?? "");
    const additions = [
      Number.isFinite(head) && now - head >= LONG_HOLDING_MS
        ? "has held the slot for a long time"
        : "",
      !g.duraklatildi && Number.isFinite(headEmpty) && now - headEmpty >= IDLE_GOSTER_MS
        ? `${durationText(now - headEmpty)} idle (no CPU, no output)`
        : "",
    ].filter(Boolean);
    const frame = g.ilerleme ? ` · ${progressText(g.ilerleme, durationText)}` : "";
    return `- ${status}: ${name} · ${parts.join(" · ")}${frame} · ${duration}${additions.map((e) => ` · ${e}`).join("")} · PID ${g.pid}`;
  }
  const enter = Date.parse(g.sirayaGiris ?? "");
  const waiting = Number.isFinite(enter) ? `waiting ${durationText(now - enter)}` : "waiting";
  const labels = [g.sahip === "kullanici" ? "top priority" : g.oncelik ? "priority" : ""].filter(
    Boolean,
  );
  return `- #${g.yer} in queue: ${name} · ${parts.join(" · ")} · ${waiting}${labels.length ? ` · ${labels.join(", ")}` : ""} · PID ${g.pid}`;
}

/** `ekip durum` bölümü (saf). */
export function heavyTaskText(a: HeavyTaskStatus, now = Date.now()): string {
  const worker = a.sira.filter((g) => g.calisiyor);
  const bekleyen = a.sira.filter((g) => !g.calisiyor);
  const out = [`Heavy-job queue (slot ${worker.length}/${a.slot}):`];
  if (!a.sira.length) out.push("- empty: no running or waiting heavy job");
  for (const g of worker) out.push(line(g, now));
  for (const g of bekleyen) out.push(line(g, now));
  for (const g of a.birakilan ?? []) {
    const name = g.etiket || readableLabel(g.cmd);
    const t = Date.parse(g.birakti ?? "");
    const what = Number.isFinite(t) ? `${durationText(now - t)} ago` : "";
    const reason = `${g.bostaMs ? `${durationText(g.bostaMs)} ` : ""}used no CPU and produced no output${g.sahipOldu ? ", the session that started it is closed" : ""}`;
    out.push(
      `- released the slot${what ? ` (${what})` : ""}: ${name} · ${owner(g)} · ${g.proje ?? "project unknown"} · ${reason}; job not closed, does not count against the slot · to close it: nazik durdur ${g.pid}`,
    );
  }
  if (a.odak.acik) {
    const end = new Date(a.odak.bitis!).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    out.push(
      `Focus mode: ON · ${durationText(a.odak.kalanMs ?? 0)} left · ends ${end}${a.odak.acan ? ` · opened by: ${a.odak.acan}` : ""} (renders pause, only ${address()}'s job runs)`,
    );
  } else out.push("Focus mode: off");
  return out.join("\n");
}
