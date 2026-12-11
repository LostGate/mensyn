// İlk açılış kontrol listesinin metinleri (Türkçe; İngilizcesi strings-checklist-en.ts).
import { withLanguage } from "./language";
import { checklistEn } from "./strings-checklist-en";

const checklistTr = {
  title: "Mensyn hazırlanıyor",
  doneTitle: "Mensyn hazır",
  progress: (ready: number, total: number) => `${ready}/${total} hazır`,
  hide: "Gizle",
  hideHint: "Listeyi gizle. Ayarlar'dan yeniden açabilirsiniz.",
  items: {
    claude: "Claude girişi",
    trust: "Klasör güveni",
    coordinator: "Koordinatör",
    workers: "Çalışan terminalleri",
  },
  state: {
    ready: "Hazır",
    waiting: "Bekliyor",
    stuck: "Takıldı",
  },
  wait: {
    afterSignin: "Girişten sonra",
    granting: "Güveniliyor…",
    starting: "Başlıyor…",
    afterCoordinator: "Sırada",
    opening: "Açılıyor…",
  },
  count: (ready: number, total: number) => `${ready}/${total}`,
  fix: {
    signin: "Açılan pencerede Claude hesabınızla giriş yapın, sonra /exit yazın.",
    trust: "Açılan pencerede “Do you trust the files in this folder?” sorusuna Yes deyin.",
    trustBroken:
      "Claude'un ayar dosyası okunamıyor. Onarmak için Claude'u bir kez açın, sonra güven sorusuna Yes deyin.",
    coordinatorDown: "Koordinatör çalışmıyor. Yeniden başlatın, kendiliğinden bağlanır.",
    coordinatorSlow: "Koordinatörün açılması uzun sürdü. Yeniden başlatın.",
    workersSlow: "Bazı çalışan terminalleri açılmadı. Yeniden başlatın.",
  },
  action: {
    signin: "Girişi aç",
    start: "Yeniden başlat",
    retry: "Yeniden dene",
    busy: "Çalışıyor…",
    opened: "Pencere açıldı",
    failed: "Olmadı. Biraz sonra yeniden deneyin.",
  },
  window: {
    title: "Mensyn - Claude girişi",
    steps: [
      "1. Açılan tarayıcıda kendi Claude hesabınızla oturum açın.",
      "2. “Do you trust the files in this folder?” sorusuna Yes deyin.",
      "3. Claude hazır olunca /exit yazın. Mensyn kendiliğinden güncellenir.",
    ],
  },
  settings: {
    label: "Kurulum listesi",
    hint: "Claude ve ekip hazır olana kadar ana ekranda görünür.",
    show: "Yeniden göster",
    shown: "Ana ekranda",
  },
};

export type ChecklistStrings = typeof checklistTr;
export const checklistText = withLanguage(checklistTr, checklistEn);
