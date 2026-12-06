// Kart halkası: çalışanın bağlamını ölçtürür (2026-12-04). Koordinatörün terminal kanalına
// `{ t: "baglamOlc" }` gider; terminal sunucusu çalışan boştaysa /context'i hemen gönderir, meşgulse
// (çalışıyor, onay/soru bekliyor, giriş kutusunda taslak) boşalınca bir kez gönderir. Karar ve
// arka arkaya gönderme koruması sunucuda (terminals.ts requestContext). /context yerel komuttur:
// model çağrısı yapmaz, kota harcamaz.
import WebSocket from "ws";

export type ContextMeasureResult = "olculuyor" | "bekliyor" | "kapali";

const RESULTS: readonly ContextMeasureResult[] = ["olculuyor", "bekliyor", "kapali"];

/** İstek web sunucusundan gider (yerel köken); cevap ya da zaman aşımı (kapali). */
export function requestContextMeasure(
  role: string,
  webPort: number,
  timeoutMs = 5000,
): Promise<ContextMeasureResult> {
  return new Promise((resolve) => {
    const s = new WebSocket(`ws://127.0.0.1:${webPort + 1}/terminal/${encodeURIComponent(role)}`, {
      origin: `http://127.0.0.1:${webPort}`,
    });
    let done = false;
    const finish = (r: ContextMeasureResult) => {
      if (done) return;
      done = true;
      clearTimeout(time);
      try {
        s.close();
      } catch {
        // zaten kapalı
      }
      resolve(r);
    };
    const time = setTimeout(() => finish("kapali"), timeoutMs);
    s.on("open", () => s.send(JSON.stringify({ t: "baglamOlc" })));
    s.on("message", (data) => {
      // Terminal akışının ekran olayları da gelir; yalnız cevap beklenir.
      try {
        const m = JSON.parse(String(data)) as { t?: string; status?: string; durum?: string };
        // alan 12: eski terminal sunucusu yalnız "durum" yazar
        const status = m.status ?? m.durum;
        if (m.t === "baglamOlcSonuc")
          finish(
            RESULTS.includes(status as ContextMeasureResult)
              ? (status as ContextMeasureResult)
              : "kapali",
          );
      } catch {
        // ekran olayı değilse yok sayılır
      }
    });
    s.on("error", () => finish("kapali"));
    s.on("close", () => finish("kapali"));
  });
}
