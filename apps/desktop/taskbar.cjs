// Görev çubuğu ilerlemesi (2026-11-02, F2 "Arkada ne var"): nazik'te ağır iş çalışırken pencere simgesi
// ilerleme gösterir. Süre tahmini (geçmiş medyanı) varsa dolan çubuk, yoksa belirsiz; iş duraklatıldıysa
// ya da odak açıksa sarı (paused); iş yoksa çubuk kalkar. Veri: /api/nazik/isler (5 sn'de bir).
const INTERVAL_MS = 5_000;

/** /api/nazik/isler verisi → setProgressBar argümanları (saf). */
function progress(v) {
  const worker = Array.isArray(v?.calisan) ? v.calisan : [];
  if (!worker.length) return { ratio: -1, mode: "none" };
  const g = worker[0];
  const stopped = v.odak?.acik || worker.every((x) => x.durum === "duraklatildi");
  const ratio =
    g.tahminMs > 0 && g.sureMs >= 0 ? Math.min(0.97, Math.max(0.02, g.sureMs / g.tahminMs)) : null;
  if (stopped) return { ratio: ratio ?? 1, mode: "paused" };
  return ratio === null ? { ratio: 2, mode: "indeterminate" } : { ratio, mode: "normal" };
}

/** `pencere()` güncel ana pencereyi verir; aynı durum yeniden yazılmaz. */
function setupTaskbar({ window, base, fetchFn = fetch }) {
  let son = "";
  const tur = async () => {
    const win = window();
    if (!win || win.isDestroyed()) return;
    let v = null;
    try {
      const res = await fetchFn(`${base}/api/nazik/isler`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) v = await res.json();
    } catch {
      // servis yeniden başlıyor olabilir: çubuk kalksın
    }
    const d = progress(v);
    const key = `${d.mode}:${d.ratio.toFixed(2)}`;
    if (key === son) return;
    son = key;
    win.setProgressBar(d.ratio, { mode: d.mode });
  };
  const id = setInterval(() => void tur(), INTERVAL_MS);
  void tur();
  return () => clearInterval(id);
}

module.exports = { progress, setupTaskbar };
