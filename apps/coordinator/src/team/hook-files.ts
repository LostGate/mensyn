// Kanca dosyaları (İngilizce adlar, 2026-12-04): yeni ad asıl dosya; eski ad tek satırlık yönlendirme.
// Açık terminallerin Claude Code ayarı eski yolu çağırmaya devam eder (çalışan terminaller canlı
// güncellemede ve soğuk başlangıç taşımasında yeniden kurulmaz); yeni terminaller yeni yolu kullanır.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** Asıl kanca dosyasını ve eski adın yönlendirmesini yazar. */
export function writeHookFile(
  stateDir: string,
  name: string,
  oldName: string,
  content: string,
): void {
  writeFileSync(join(stateDir, name), content);
  writeFileSync(join(stateDir, oldName), `import "./${name}";\n`);
}
