// Her test dosyasından önce (vitest setupFiles): testler onları saran aracın durumundan etkilenmesin.
// `nazik calistir -- npm test` ve `calisma teslim` kendi değişkenlerini (THROTTLE_SLOT, THROTTLE_CAPACITY,
// LAND_CHECK …) bilerek alt süreçlere geçirir: iç içe nazik sıraya yeniden girmesin, teslim
// testi öncelikli olsun. Testler nazik'i ve teslimi kendileri sınar; miras değerle "slotun altında",
// "meşgul" ya da "teslim kontrolü" sanıyorlardı. Testin istediği değeri kendisi verir.
// Ağır iş sırası da test başına geçici klasördür: gerçek sırada (veri\nazik-sira) testi saran
// `nazik calistir`'ın slotunu bekleyip asılmasınlar.
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, vi } from "vitest";

// %TEMP% uzun yola çevrilir. GitHub runner'ında TEMP 8.3 kısa yol (kullanıcı klasörü RUNNER~1); git ve
// bağlantı hedefleri uzun yolu (runneradmin) döndürünce yol karşılaştırmaları tutmuyor, CI'da
// core-update/work/approval testleri kırılıyordu (2026-12-11, beta.4). Testler geçici klasörü kurulum
// kökü yerine kullanır; gerçek kökler (C:\Workspace, kurulum klasörü) kısa yol değildir.
if (process.platform === "win32") {
  try {
    const uzun = realpathSync.native(tmpdir());
    process.env.TEMP = uzun;
    process.env.TMP = uzun;
  } catch {
    // TEMP yoksa olduğu gibi kalır
  }
}

// Bu dosya her test dosyasından önce koşar; açtığı geçici klasörler dosya bitince silinir. Silinmiyordu:
// 2026-12-06'da %TEMP%'te test-nazik-*/test-claude-surum-/test-kurulum- adlı ~350 bin klasör birikmişti.
const geciciler: string[] = [];
const gecici = (onEk: string) => {
  const d = mkdtempSync(join(tmpdir(), onEk));
  geciciler.push(d);
  return d;
};
afterAll(() => {
  for (const d of geciciler.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // testin bıraktığı süreç tutuyorsa kalır
    }
  }
});

// Güvenlik anahtarları da: canlı kurulumun değeri (ör. auto) testlerin varsayılan beklentisine sızmasın.
const TEMIZLENEN =
  /^(NAZIK_|THROTTLE_|LAND_CHECK$|TESLIM_KONTROLU$|TEST_SLOT|TEST_YUVASI|WORKSPACE_REMOTE_ACCESS$|WORKSPACE_PERMISSION_MODE$)/;

for (const ad of Object.keys(process.env)) {
  if (TEMIZLENEN.test(ad)) delete process.env[ad];
}
process.env.THROTTLE_QUEUE = gecici("test-nazik-sira-");
// Ayar da: testler gerçek nazik ayarını (slot sayısı, CPU sıcaklığı eşiği) okumasın. Sıcaklık koruması
// kapalı: açıkken test içindeki nazik süreçleri makinenin sensörünü okuyup sahte işleri donduruyordu.
process.env.THROTTLE_CONFIG = join(gecici("test-nazik-ayar-"), "nazik.json");
writeFileSync(process.env.THROTTLE_CONFIG, JSON.stringify({ sicaklikEsik: 0 }));
// Odak modu da test başına: sahip gerçek odağı açınca testlerdeki sıra beklemeleri asılmasın.
process.env.THROTTLE_FOCUS = join(gecici("test-nazik-odak-"), "odak.json");
// Süre geçmişi de: testlerin sahte işleri gerçek tahminleri (veri/nazik-gecmis.jsonl) bozmasın.
process.env.THROTTLE_HISTORY = join(gecici("test-nazik-gecmis-"), "gecmis.jsonl");
// Çıktı günlükleri de: testlerin sahte işleri gerçek veri\nazik-log klasörüne yazmasın.
process.env.THROTTLE_LOG = gecici("test-nazik-log-");
// Claude Code sürüm klasörü de: testler gerçek veri\claude-surumleri'ne yazmasın ya da ondan seçmesin.
process.env.WORKSPACE_CLAUDE_VERSIONS = gecici("test-claude-surum-");
// Kurulum ayarı da: testler gerçek veri\kurulum.json'u okumasın. Metin beklentileri bugünkü
// kurulumun değerleriyle yazıldığı için test kurulumu aynı değerleri taşır.
const kurulumVeri = gecici("test-kurulum-");
writeFileSync(
  join(kurulumVeri, "kurulum.json"),
  JSON.stringify({
    durum: "hazir",
    kullanici: { ad: "Ali", unvan: "Proje Direktörü" },
    yollar: { profil: "owner-profile.md" },
    ekip: {
      adlar: {
        calisan1: "Pixel",
        calisan2: "Byte",
        calisan3: "Nova",
        calisan4: "Luna",
        calisan5: "Bolt",
        calisan6: "Mochi",
      },
      zorIsCalisani: "calisan6",
    },
  }),
);
process.env.SETUP_DATA = kurulumVeri;

// next/font derleme sırasında dönüştürülür; test ortamında işlev yoktur. Yazı tipi yükleyen
// bileşen modülleri (chat/font.ts) testte içe aktarılabilsin diye boş karşılık verilir.

vi.mock("next/font/google", () => {
  const bos = () => ({ className: "", variable: "", style: {} });
  return { Source_Serif_4: bos, Hanken_Grotesk: bos, Geist_Mono: bos };
});

// Arayüz dili: metin beklentileri Türkçe yazıldı; testler Türkçe metinle koşar. İngilizceyi sınayan
// test dilAyarla("en") ile kendisi seçer (apps/web/src/lib/dil.ts).
globalThis.__wsDil = "tr";
