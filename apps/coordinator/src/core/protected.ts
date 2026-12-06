// Korumalı çekirdek (PLAN bölüm 10): onay akışı, sınırlar (9.6) ve güvenlik kuralları.
// Workspace kendi deposunu geliştirirken bu yollara dokunan her teslim `kritik` onaya düşer;
// sistem kendi sınırlarını Direktör'ün ayrı onayı olmadan gevşetemez. Bu dosya da listededir.

/** Depo köküne göre yollar; "/" ile biten klasörün tamamını kapsar. */
export const PROTECTED_PATHS: readonly string[] = [
  "apps/coordinator/src/core/", // durum makinesi, sınır denetimi, bu liste
  "apps/coordinator/src/pipeline/gate.ts", // izin kapısı
  "apps/coordinator/src/pipeline/decide.ts", // onay → birleştirme/push
  "apps/coordinator/src/pipeline/commands.ts", // Direktör müdahaleleri
  "apps/coordinator/src/pipeline/deliver.ts", // teslim ve kritik onay ayrımı
  "apps/coordinator/src/pipeline/staging.ts", // deneme ortamı
  "apps/coordinator/src/pipeline/deploy.ts", // kendi güncellemesi
  "apps/coordinator/src/pipeline/self.ts", // kendi deposunu tanıma
  "apps/coordinator/src/pipeline/qa.ts", // KG ve deneme ortamı zorunluluğu
  "apps/coordinator/src/pipeline/process.ts", // KG'yi atlamadan akış
  "apps/coordinator/src/pipeline/runner.ts", // durdurma semantiği
  "apps/coordinator/src/pipeline/recovery.ts",
  "apps/coordinator/src/index.ts", // API anahtarı denetimi, deneme modu
  "apps/coordinator/src/env.ts",
  "apps/coordinator/src/claude/client.ts", // kimlik (API anahtarı temizliği), izin köprüsü
  "apps/coordinator/src/claude/tools.ts", // ajan araçları
  "apps/coordinator/src/claude/conversation.ts", // sohbet çağrısı (kimlik, izin köprüsü)
  "apps/coordinator/src/chat/", // sohbet araçları, izin kapısı (onay/iptal yalnızca kartla)
  "apps/web/src/app/api/chat/", // sohbet mesajlarının yazıldığı uç
  "apps/web/src/app/api/file/", // teslim dosyalarını sunan uç (yol denetimi)
  "apps/web/src/lib/files.ts",
  "packages/prompts/chat.md", // sohbet kuralları (kararları Koordinatör veremez)
  "apps/web/src/app/api/approvals/", // onay kararlarının yazıldığı uç
  "apps/web/src/app/api/tasks/[id]/command/", // müdahale komutları
  "packages/db/src/schema.ts", // onay ve komut tabloları
  "scripts/", // başlatma, güncelleme, geri alma, uyku, otomatik başlatma
  "CLAUDE.md",
  "PLAN.md",
  ".env.example",
];

function normalize(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isProtectedPath(file: string): boolean {
  const f = normalize(file);
  return PROTECTED_PATHS.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p));
}

/** Değişen dosyalardan korumalı olanlar. */
export function protectedChanges(files: readonly string[]): string[] {
  return files.filter(isProtectedPath);
}
