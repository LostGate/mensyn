// Ortam değişkeni adları İngilizceye taşındı; açık terminaller ve canlı güncelleme sırasında
// eski sürüm kod hâlâ eski adı okuyabilir. Okuyucu yeni adı önce dener, yazıcı ikisini de verir.

/** Yeni ad, yoksa eski ad. Boş dize "yok" sayılmaz (`??`). */
export function envValue(
  newName: string,
  oldName: string,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return env[newName] ?? env[oldName];
}

/** Alt süreç ortamı için: aynı değer hem yeni hem eski adla. */
export function envBoth(newName: string, oldName: string, value: string): Record<string, string> {
  return { [newName]: value, [oldName]: value };
}
