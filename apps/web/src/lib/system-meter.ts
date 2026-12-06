// Sunucu: başlık çubuğu sistem göstergesinin paylaşılan örnekleyicisi (packages/nazik/olcer.mjs).
// /api/live?sistem=1 bağlantıları abone olur; abone yokken örnekleme yapılmaz.
import { createMeter, type Olcer, type SistemOrnegi } from "@workspace/nazik/meter.mjs";
import { roleLabel } from "@workspace/shared";

// Geliştirmede modül yeniden yüklense de tek örnekleyici (tek PowerShell, tek nvidia-smi).
const g = globalThis as typeof globalThis & { __systemMeter?: Olcer };
export function systemMeter(): Olcer {
  return (g.__systemMeter ??= createMeter());
}

/** Rol kimliğine görünen ad ekler (Arkada ne var paneliyle aynı: "calisan2" → "Byte", kullanıcı → "Sen"). */
export function rename(o: SistemOrnegi): SistemOrnegi {
  if (!o.nazik) return o;
  return {
    ...o,
    nazik: {
      ...o.nazik,
      calisan: o.nazik.calisan.map((c) => ({
        ...c,
        ...(c.sahip === "kullanici"
          ? { sahipAdi: "Sen" }
          : c.rol
            ? { sahipAdi: roleLabel(c.rol) }
            : {}),
      })),
    },
  };
}
