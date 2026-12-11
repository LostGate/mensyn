// "Arkada ne var" paneli verisi (2026-11-02, F2): nazik sırasındaki çalışan, sıradaki ve slotu bırakan
// işler; sahibi, projesi, okunur adı, süresi, geçmişten tahmini süre ve sıradakilerin başlama tahmini.
// Sıra dosyalarına yalnız bakar (ölü girişi silmez). Web uç noktası /api/nazik/isler ve masaüstü
// görev çubuğu ilerlemesi bunu kullanır.
import { readHistory, signature, recentFinished, estimates } from "./history.mjs";
import { renderProgress } from "./progress.mjs";
import { readFocus } from "./focus.mjs";
import { configSlot, releasedEntries, entries, readableLabel, queueStatus } from "./queue.mjs";

const isAliveDefault = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

const time = (s) => {
  const t = Date.parse(s ?? "");
  return Number.isFinite(t) ? t : undefined;
};

/**
 * @param {{ dir?: string, historyPath?: string, now?: number, slot?: number,
 *   isAlive?: (pid: number) => boolean, odak?: any,
 *   ilerleme?: (g: any, now: number) => any }} [o]
 */
export function panelData(o = {}) {
  const now = o.now ?? Date.now();
  const slot = o.slot ?? configSlot();
  const isAlive = o.isAlive ?? isAliveDefault;
  const live = entries(o.dir).filter((g) => isAlive(g.pid));
  const history = readHistory(o.historyPath);
  const tah = estimates(history);
  const base = (g) => {
    const label = g.etiket || readableLabel(g.cmd);
    const t = tah.get(signature({ tur: g.tur, proje: g.proje, etiket: label }));
    return {
      pid: g.pid,
      etiket: label,
      // pencere: tam komut, çıktı günlüğü, sahibin kaynağı (ör. "sistem": günlük tam test)
      ...(g.cmd ? { cmd: String(g.cmd) } : {}),
      ...(g.komut ? { komut: String(g.komut) } : {}),
      ...(g.log ? { log: g.log } : {}),
      ...(g.kaynak ? { kaynak: g.kaynak } : {}),
      ...(g.rol ? { rol: g.rol } : {}),
      ...(g.proje ? { proje: g.proje } : {}),
      ...(g.sahip ? { sahip: g.sahip } : {}),
      ...(g.tur ? { tur: g.tur } : {}),
      ...(g.oncelik ? { oncelik: g.oncelik } : {}),
      ...(t
        ? { tahminMs: t.tahminMs, kosu: t.kosu, ...(t.dropped ? { tahminDusen: true } : {}) }
        : {}),
    };
  };
  const status = queueStatus(live, slot);
  const worker = status
    .filter((g) => g.calisiyor)
    .map((g) => {
      const start = time(g.basladi) ?? time(g.sirayaGiris);
      const durationMs = start === undefined ? undefined : Math.max(0, now - start);
      const b = base(g);
      const idleBegan = time(g.bostaBasi);
      // kare dizili render: çıktı klasöründen ilerleme; kalan süre geçmiş tahmininden değil karelerden
      const progress = (o.ilerleme ?? renderProgress)(g, now);
      const remainingMs =
        progress?.kalanMs ??
        (b.tahminMs && durationMs !== undefined && durationMs < b.tahminMs
          ? b.tahminMs - durationMs
          : undefined);
      return {
        ...b,
        durum: g.duraklatildi ? "duraklatildi" : "calisiyor",
        ...(g.duraklatan ? { duraklatan: g.duraklatan } : {}),
        // CPU sıcak: nazik işi duraklattı (ya da testi kıstı), "99 °C"
        ...(g.sicak ? { sicak: g.sicak } : {}),
        ...(start !== undefined ? { basladi: start } : {}),
        ...(durationMs !== undefined ? { sureMs: durationMs } : {}),
        // tahmin aşıldıysa kalan bilinmez (sahte "0 dk" yazılmaz)
        ...(remainingMs !== undefined ? { kalanMs: remainingMs } : {}),
        ...(progress ? { ilerleme: progress } : {}),
        ...(idleBegan !== undefined && !g.duraklatildi ? { bostaMs: now - idleBegan } : {}),
      };
    });
  // Sıradakilerin başlama tahmini (tek slot): önündeki işlerin kalan/tahmini süreleri toplamı;
  // biri bilinmiyorsa yok (arayüz "X'in işinden sonra" yazar).
  let accumulation =
    slot === 1
      ? worker.reduce(
          (a, g) => (a === undefined || g.kalanMs === undefined ? undefined : a + g.kalanMs),
          0,
        )
      : undefined;
  if (slot === 1 && worker.some((g) => g.durum === "duraklatildi")) accumulation = undefined;
  const queued = status
    .filter((g) => !g.calisiyor)
    .map((g) => {
      const b = base(g);
      const enter = time(g.sirayaGiris);
      const out = {
        ...b,
        yer: g.yer,
        ...(enter !== undefined ? { beklemeMs: Math.max(0, now - enter) } : {}),
        ...(accumulation !== undefined ? { basliyorMs: accumulation } : {}),
      };
      accumulation =
        accumulation !== undefined && b.tahminMs ? accumulation + b.tahminMs : undefined;
      return out;
    });
  const released = releasedEntries(live).map((g) => ({
    ...base(g),
    ...(g.birakti ? { birakti: g.birakti } : {}),
    ...(g.bostaMs ? { bostaMs: g.bostaMs } : {}),
    ...(g.sahipOldu ? { sahipOldu: true } : {}),
  }));
  // Son biten işler (pencerenin alt bölümü): sonuç kodu, süre, bitiş, günlük.
  const finished = recentFinished(history, o.finishedCount ?? 6).map((k) => ({
    etiket: k.etiket,
    ...(k.cmd ? { cmd: k.cmd } : {}),
    ...(k.komut ? { komut: k.komut } : {}),
    ...(k.tur ? { tur: k.tur } : {}),
    ...(k.proje ? { proje: k.proje } : {}),
    ...(k.rol ? { rol: k.rol } : {}),
    ...(k.kaynak ? { kaynak: k.kaynak } : {}),
    ...(k.sahip ? { sahip: k.sahip } : {}),
    ...(k.log ? { log: k.log } : {}),
    sureMs: k.sureMs,
    kod: typeof k.kod === "number" ? k.kod : null,
    bitti: Date.parse(k.bitti),
  }));
  return {
    slot,
    calisan: worker,
    sirada: queued,
    birakilan: released,
    biten: finished,
    odak: o.odak ?? readFocus(),
    now,
  };
}
