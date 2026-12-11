// Mensyn kurulum tipi metinleri (Türkçe; İngilizcesi strings-install-en.ts): Ayarlar > Sürüm'deki kurulum,
// çekirdek bütünlüğü, hata bildirimleri, katkı ve sürüm çıkarma; kenar çubuğundaki çekirdek uyarısı.
import { withLanguage } from "./language";
import * as en from "./strings-install-en";

const installTextTr = {
  kind: "Kurulum",
  kindUser: "Kullanıcı kurulumu",
  kindUserHint:
    "Çekirdek kilitli, güncellemeler imzalı sürümlerden gelir. Kendi kurallarınız ve eklentileriniz serbest.",
  kindDeveloper: "Geliştirici kurulumu",
  kindDeveloperHint: "Kaynak kodu sizde açık. Değişikliklerinizi Mensyn'e önerebilirsiniz.",
  kindMaintainer: "Geliştirici kurulumu · ana depo",
  kindMaintainerHint: "Mensyn'in ana deposu bu bilgisayarda. Sürümleri buradan çıkarırsınız.",
  core: "Çekirdek",
  coreClean: "Temiz",
  coreCleanHint: "Çalışan dosyalar imzalı sürümle birebir aynı.",
  coreModified: "Değiştirilmiş",
  coreModifiedHint: (n: number) =>
    `${n} dosya imzalı sürümden farklı. Temiz sürüme dönünce bu değişiklikler silinir; projeleriniz ve ayarlarınız korunur.`,
  coreUnsigned: "İmza doğrulanamadı",
  coreUnsignedHint:
    "Çalışan sürümün imzası güvenilen anahtarla doğrulanamadı. İmzalı yeni sürüm gelince güncelleyin.",
  coreChecking: "Denetleniyor…",
  restore: "Temiz sürüme dön",
  restoreConfirm: "Dönmek için tekrar basın",
  restoring: "Temiz sürüme dönülüyor…",
  changedMore: (n: number) => `ve ${n} dosya daha`,
  sidebarModified: "Çekirdek değiştirilmiş",
  sidebarRestore: "Temiz sürüme dön",
  sidebarHint:
    "Mensyn'in çalışan dosyaları imzalı sürümden farklı. Basınca temiz sürüm geri yüklenir; projeleriniz ve ayarlarınız korunur.",
  sidebarRestoring: "Temiz sürüme dönülüyor…",
  reports: "Hata bildirimleri",
  reportsNote:
    "Ekip çekirdekte hata bulursa kod yazmaz; Mensyn'e gidecek bir bildirim hazırlar. Kişisel bilgiler ayıklanır, siz göndermeden hiçbir şey çıkmaz.",
  reportsEmpty: "Bildirim taslağı yok.",
  reportDraft: "Taslak",
  reportSent: "Gönderildi",
  reportShow: "Göster",
  reportHide: "Gizle",
  reportSend: "Gönder",
  reportSendConfirm: "Göndermek için tekrar basın",
  reportSending: "Gönderiliyor…",
  reportOpen: "Aç",
  contrib: "Mensyn'e katkı",
  propose: "Mensyn'e öner",
  proposeHint:
    "Seçtiğiniz daldaki değişiklikler GitHub hesabınızdaki kopyaya gönderilir ve Mensyn'e öneri açılır. Kabul kararı Mensyn'in sahibinde.",
  proposeNone: "Mensyn'den ileride değişikliğiniz yok.",
  proposeTitle: "Önerinin başlığı",
  proposeBranch: "Dal",
  commits: (n: number) => `${n} değişiklik`,
  proposeSend: "Öner",
  proposeConfirm: "Göndermek için tekrar basın",
  proposing: "Gönderiliyor…",
  proposed: "Öneri açıldı",
  sync: "Ana depodan güncelle",
  syncHint: "Mensyn'deki yenilikler sizin değişikliklerinizle birleşir; çakışma olursa ekip çözer.",
  syncBehind: (n: number) => `${n} yeni değişiklik`,
  syncUnknown: "Henüz denetlenmedi",
  syncNow: "Güncelle",
  syncing: "Birleştiriliyor…",
  syncUpToDate: "Ana depoyla güncel",
  syncMerged: (n: number) => `${n} değişiklik birleşti; yeni sürüm canlıya alınıyor.`,
  syncConflict: "Çakışma var; ekibe iş olarak verildi.",
  release: "Sürüm çıkar",
  releaseHint:
    "main'in son hâli açık depoya aktarılır, kişisel iz taranır, yayın deposunda imzalı sürüm olur. Kullanıcı kurulumları yalnız bu imzayla gelen sürümü kurar.",
  releaseLast: (v: string) => `Son sürüm ${v}`,
  releaseNone: "Henüz sürüm yok",
  releaseCommits: (n: number, notes: number) => `${n} değişiklik, ${notes} sürüm notu`,
  releaseBeta: "Beta",
  releasePatch: "Düzeltme",
  releaseMinor: "Yenilik",
  releaseMajor: "Büyük",
  releaseCut: (v: string) => `${v} çıkar`,
  releaseConfirm: "İmzalamak için tekrar basın",
  releasing: "Dışa aktarılıyor, taranıyor, imzalanıyor…",
  releaseDone: (v: string) => `${v} yayın deposunda hazır ve imzalı. GitHub'a gönderilmedi.`,
  releasePush: "Yayımlamak için (onayınızla, PowerShell'de):",
  releaseNoRepo: (p: string) => `Yayın deposu yok: ${p}`,
  releaseNoKey: "Bu bilgisayarda imza anahtarı yok.",
  releaseNothing: "Son sürümden beri değişiklik yok.",
  failed: "Olmadı",
  syncConflictTask: (commits: number, list: string) =>
    `Ana depodan güncelleme (${commits} commit) yerel main ile çakıştı: ${list}. Ekipten biri system deposunda iş açıp \`git merge origin/main\` ile çakışmayı çözsün ve birleştirsin; sonra canlı güncelleme.`,
};

/** Sunucu tarafı (ayara göre dil seçen yollar) için iki dildeki metinler. */
export const installTextByLanguage = { tr: installTextTr, en: en.installText };

export const installText = withLanguage(installTextTr, en.installText);

export interface TurkishInstallTexts {
  installText: typeof installTextTr;
}
