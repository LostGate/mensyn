import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { workerThreadLimit } from "./packages/shared/src/makine.mjs";

// Gerçek Windows süreç ağacı, zamanlama ve dosya kilidi testleri (nazik sırası, ayrık süreç, konsol
// kopması, canlı güncelleme betiği, terminal sunucusu, pty, açılış): tam takımın geri kalanıyla aynı
// anda koşunca CPU yükü yüzünden süre ölçütleri kayıyor ve süreçler dosyaları kilitli tutuyor, teslimde
// rastgele düşüyorlardı (2026-12-02: odak ve --kullanici testleri, canli-guncelle-betik EBUSY). Bunlar
// ayrı bir proje: genel takım bittikten sonra (groupOrder 1) tek işçide, sırayla koşar. Yeni bir uçtan
// uca Windows süreç ya da dosya kilidi testi yazılınca buraya eklenir.
const SIRALI = [
  "packages/nazik/nazik.test.ts",
  "apps/coordinator/src/detached-process.test.ts",
  "apps/coordinator/src/team/console-detach.test.ts",
  "apps/coordinator/src/live-update-script.test.ts",
  "apps/coordinator/src/team/shutdown-simulation.test.ts",
  "apps/coordinator/src/team/remote-team.test.ts",
  "apps/coordinator/src/team/session-status-delay.test.ts",
  "apps/coordinator/src/team/role-model.test.ts",
  "apps/coordinator/src/team/detach-pid.test.ts",
  "apps/coordinator/src/pty-close.test.ts",
  "apps/coordinator/src/startup.test.ts",
  "apps/coordinator/src/scripts.test.ts",
];

// Yavaş uçtan uca testler (gerçek git deposu, alt süreç, tsx CLI; dosya başına 20 sn–8 dk): teslimin tam
// koşusunda (çekirdek dosya değişince) atlanır, artımlı koşuda (--changed) değişen dosyalara dayananlar
// koşar; gece tam takımda ve CI'da hep koşar (scripts/test-slot.mjs, docs/ci.md). 2026-12-05 ölçümü:
// genel projenin dosya süresi toplamının ~%85'i bu dosyalardı, land'in tam test aşaması ~18 dk sürüyordu.
// Paralel koşar (sirali gibi tek işçi değil). Yeni yavaş uçtan uca test buraya eklenir.
export const UCTAN_UCA = [
  "packages/nazik/throttle.test.ts",
  "apps/coordinator/src/work.test.ts",
  "apps/coordinator/src/approval.test.ts",
  "apps/coordinator/src/pipeline/decide.test.ts",
  "apps/coordinator/src/fast-merge.test.ts",
  "apps/coordinator/src/pipeline/fast-path-flow.test.ts",
  "apps/coordinator/src/land-lock.test.ts",
  "apps/coordinator/src/land-test-count.test.ts",
  "apps/coordinator/src/team/claude-version-e2e.test.ts",
  "apps/coordinator/src/pipeline/commands.test.ts",
  "apps/coordinator/src/team-check.test.ts",
  "scripts/language-switch.test.mjs",
  "scripts/language-switch-2.test.mjs",
  "scripts/installer/install-e2e.test.mjs",
  "apps/coordinator/src/deps-install.test.ts",
  "scripts/core-update.test.mjs",
];

export default defineConfig({
  // Web'in "@/…" yolu (apps/web/tsconfig.json) — rota modülleri testte doğrudan içe aktarılabilsin.
  resolve: {
    alias: [
      { find: /^@\//, replacement: fileURLToPath(new URL("./apps/web/src/", import.meta.url)) },
    ],
  },
  test: {
    // Saran aracın (nazik, calisma teslim) ortam değişkenleri testlere geçmesin.
    setupFiles: ["./vitest.ortam.mts"],
    // `--changed` (teslimin artımlı koşusu) değişen dosya bunlardan biriyse tam takımı koşar. Vitest'in
    // varsayılanı her package.json'u da sayıyordu: bir alt paketin sürüm/betik satırı tam takımı
    // tetikliyordu. Hangi package.json değişikliğinin tam takım gerektirdiğine teslim karar verir
    // (check-record.ts coreFiles: kök ya da bağımlılık alanı → --changed hiç kullanılmaz).
    forceRerunTriggers: ["**/vitest.config.*/**"],
    // Süre sınırları yalnız takılmayı yakalar. Gerçek git deposu ve süreçle çalışan testler Windows'ta
    // makine yükteyken (ekip çalışırken tam paket) 20–30 sn sürebiliyor; kancalar da depo kurar.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Ajanlar, render ve sunucular da çalışıyor: takım en çok 4 işçi kullanır (makinenin iş parçacığı
    // sınırını, shared/src/makine.mjs, aşmadan).
    maxWorkers: Number(process.env.VITEST_MAX_WORKERS) || Math.min(4, workerThreadLimit()),
    projects: [
      {
        extends: true,
        test: {
          name: "genel",
          include: [
            "packages/**/*.test.ts",
            "apps/coordinator/**/*.test.ts",
            "apps/web/src/**/*.test.ts",
            "apps/desktop/**/*.test.ts",
            "scripts/**/*.test.mjs",
          ],
          exclude: ["**/node_modules/**", "**/dist/**", ...SIRALI, ...UCTAN_UCA],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: "uctan-uca",
          include: UCTAN_UCA,
          // Gerçek git deposu kuran testler bu makinede tek başına da 37–59 sn sürüyor (süreç açılışı
          // 0,3–1,1 sn: Defender + Akıllı Uygulama Denetimi; test başına onlarca git/node süreci).
          // 60 sn sınırı takılmayı değil yükü yakalıyordu: 2026-12-11 gece koşusunda 9 test düştü;
          // core-update testi land yeniden denemesinde tek başına 124 sn sürdü. Sınır yalnız takılma içindir.
          testTimeout: 180_000,
          hookTimeout: 180_000,
          exclude: ["**/node_modules/**", "**/dist/**"],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: "sirali",
          include: SIRALI,
          exclude: ["**/node_modules/**", "**/dist/**"],
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
