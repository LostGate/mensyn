// Sunucu açılışı: token geçmişinin arka plan taraması (yalnız Node çalışma zamanında).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Arayüz dili: ilk istekten önce kayıtlı dil yüklensin (API ve sunucu metinleri de onu kullanır).
  const { loadServerLanguage: sunucuDiliniYukle } = await import("./lib/language-server");
  sunucuDiliniYukle();
  const { backgroundScan: arkaPlanTaramasi } = await import("./lib/usage-stats/cache");
  arkaPlanTaramasi();
}
