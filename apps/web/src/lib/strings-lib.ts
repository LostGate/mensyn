// lib modüllerinin ürettiği ekran metinleri (araç adımları, arka plan işleri, ajan durumu, terminal
// rozetleri, kullanım satırları…). Türkçe; İngilizcesi metinler-lib-en.ts (lib/dil.ts `dilli`).
import type { ActionType } from "./workshop/status";
import type { IncomingType } from "./command-center-types";
import { withLanguage } from "./language";
import * as en from "./strings-lib-en";

const toolTextTr = {
  read: "Okundu",
  written: "Yazıldı",
  edited: "Düzenlendi",
  searched: "Arandı",
  searchedOnWeb: "Web'de arandı",
  pageRead: "Sayfa okundu",
  mesaj: "Mesaj",
  subTask: "Alt görev",
  beceri: "Beceri",
  fileEdited: (n: number) => `${n} dosya düzenlendi`,
  fileRead: (n: number) => `${n} dosya okundu`,
  commandRan: (n: number) => `${n} komut çalıştırıldı`,
  searchDone: (n: number) => `${n} arama yapıldı`,
  toolUsed: (n: number) => `${n} araç kullanıldı`,
  toolFailed: (n: number) => `${n} başarısız`,
};

const backgroundLibTextTr = {
  image: "Görüntü oluşturma",
  video: "Video hazırlama",
  screen: "Ekran görüntüsü",
  tip: "Tip denetimi",
  lint: "Kod denetimi",
  tests: "Testler",
  build: "Derleme",
  paket: "Paket kurulumu",
  server: "Deneme sunucusu",
  bekleme: "Bekleme",
  komut: "Komut",
  sistem: "Sistem",
  bilinmiyor: "Bilinmiyor",
  cpuHotTest: (s: string) => `CPU sıcak (${s}), yavaşlatıldı`,
  cpuHot: (s: string) => `CPU sıcak (${s})`,
  focusOpen: "Odak modu açık",
  ownerClosed: "ilerlemiyor, başlatan oturum kapalı",
  orderReleased: "ilerlemiyor, sırayı bıraktı",
  sonCikti: (duration: string) => `son çıktı ${duration} önce`,
  sirada: (place?: number) => (place ? `${place}. sırada` : "sırada"),
  remained: (duration: string) => `~${duration} kaldı`,
  estimateExceeded: (duration: string) => `tahmini (${duration}) aştı`,
  fromRun: (n: number, dropped: boolean) => `${n} koşudan${dropped ? " (düşen koşular)" : ""}`,
};

const workshopTextTr = {
  eylem: {
    dusunuyor: "Düşünüyor",
    okuyor: "Okuyor",
    yaziyor: "Yazıyor",
    komut: "Komut çalıştırıyor",
    arama: "Arıyor",
    arastiriyor: "Araştırıyor",
    mesaj: "Mesaj gönderiyor",
    onay: "Onay bekliyor",
    cevap: "Cevabınızı bekliyor",
    bekliyor: "Yardımcıları bekliyor",
    arkaplan: "Arka planda komut çalışıyor",
    test: "Test çalıştırıyor",
    belge: "Belge hazırlıyor",
    render: "Render alıyor",
    gorsel: "Görsel üretiyor",
    yenileniyor: "Terminal yenileniyor",
  } as Record<ActionType, string>,
  statusUnknown: "Durum bilinmiyor",
  coordinatorAnswer: "Koordinatörün cevabını bekliyor",
  coordinatorAnswerShort: "Koordinatörü bekliyor",
  terminalClosed: "Terminal kapalı",
  calisiyor: "Çalışıyor",
  bosta: "Boşta",
  messageTyping: (recipient: string) => `Mesaj yazıyor: ${recipient}`,
  kapali: "Kapalı",
  noConnection: "Bağlantı yok",
  arkaplan: "Arka planda komut çalışıyor",
  /** "Bekliyor" kartının başlığı: tur bitti, neyi bekliyor (coordinator member-waiting.ts). */
  waiting: {
    test: "Test bekleniyor",
    render: "Render bekleniyor",
    build: "Derleme bekleniyor",
    helper: "Yardımcıları bekliyor",
    other: "İş bekleniyor",
    queued: "Sırada bekliyor",
    open: "Görev açık",
    question: "Cevap bekliyor",
  },
  /** Boştaki kartın küçük teslim ibaresi: iş teslim edildi, koordinatörün ya da onay kartının elinde. */
  /** Boştaki kartın açık görev ibaresi: tur bitti, görev teslim edilmedi (coordinator memberOpenTask). */
  openTask: {
    notStarted: "Görev açık · başlamadı",
    stalled: "Görev açık · durdu",
  },
  delivered: {
    review: "Teslim etti · incelemede",
    card: "Onayında",
  },
};

const teamLibTextTr = {
  forward: "İlet",
  alwaysForward: "Her zaman ilet",
  pendingOne: (name: string, permission: boolean) =>
    permission ? `${name} izin istiyor` : `${name} bekliyor`,
  pendingTwo: (a: string, b: string) => `${a} ve ${b} bekliyor`,
  pendingMany: (a: string, b: string, n: number) => `${a}, ${b} +${n} bekliyor`,
  pendingOther: (n: number, approval: boolean) => `${n} ${approval ? "onay" : "bekleyen"}`,
  pendingOtherOnly: (other: string) => `${other} bekliyor`,
  reddet: "Reddet",
  sendAnswers: "Cevapları gönder",
  skip: "Atla",
  justNow: "az önce",
  minutesWaiting: (n: number) => `${n} dk bekliyor`,
  hoursWaiting: (n: number) => `${n} sa bekliyor`,
  dayWaiting: (n: number) => `${n} gün bekliyor`,
  dk: (n: number) => `${n} dk`,
  hours: (n: number) => `${n} sa`,
  gun: (n: number) => `${n} gün`,
  preparationCut: "Hazırlık yarıda kesildi.",
  commandStartFailed: "Komut başlatılamadı.",
  noOngoingPreparation: "Süren hazırlık yok.",
  resultReadFailed: "Komut sonucu okunamadı.",
  commandDidNotRun: "Komut çalışmadı.",
  noDbPath: "DB_PATH tanımlı değil.",
  mainReceived: (topic: string) => `Main'e alındı: ${topic}`,
  fileEdited: (name: string) => `${name} düzenlendi`,
  fileWritten: (name: string) => `${name} yazıldı`,
  ekip: "ekip",
  research: (q: string) => `Araştırma: ${q}`,
  kaynak: (u: string) => `Kaynak: ${u}`,
  subAgent: (d: string) => `Alt ajan: ${d}`,
};

const progressTextTr = {
  heavyJob: "ağır iş",
  deliveryCheck: (repo: string) => `Teslim kontrolü (${repo})`,
  testRun: "test koşusu",
  render: "render",
  typeAudit: "tür denetimi",
  build: "derleme",
  unnamedTask: "adsız iş",
};

const commandCenterLibTextTr = {
  typeSub: {
    onay: "onay kartı",
    soru: "soruyor",
    izin: "izin istiyor",
    karar: "karar bekliyor",
    sonuc: "teslim edildi",
    takildi: "takıldı",
  } as Record<IncomingType, string>,
  isNo: (no: number) => `İş #${no}`,
  taskNoSmall: (no: number) => `iş #${no}`,
  genel: "Genel",
  progressStopped: (name: string) => `${name} · ilerleme durdu`,
};

const usageLibTextTr = {
  genel: "Genel",
  videoLine: "Video hattı",
  sistem: "Sistem çağrıları",
  attempt: "Deneme yığınları",
  elle: "Elle açılan oturumlar",
  unknownModel: "Bilinmeyen",
};

const terminalKeyTextTr = {
  yes: "Evet",
  yesLabel: "Evet (1)",
  no: "Hayır",
  noLabel: "Hayır (Esc)",
  up: "Yukarı ok",
  down: "Aşağı ok",
};

const referenceLibTextTr = {
  alan: {
    render: "Render",
    video: "Video",
    gorsel: "Görsel",
    arayuz: "Arayüz",
    rapor: "Rapor",
    cad: "CAD",
    "3b": "3B",
    ses: "Ses",
  } as Record<string, string>,
};

const taskLibTextTr = {
  step: "Adım",
  stepStarted: (n: string, total: string) => `Adım ${n}/${total} başladı`,
  stepCompleted: (n: string) => `Adım ${n} tamamlandı`,
  correctionCompleted: "Düzeltme tamamlandı",
};

const helperLibTextTr = {
  shared: "Telefondan paylaşıldı.",
  sharedContent: (content: string) => `Telefondan paylaşıldı:\n${content}`,
  coordinatorUnreachable: "Koordinatöre ulaşılamadı",
  terminalUnreachable: "Terminale ulaşılamadı",
  noTerminal: "Terminal bulunamadı",
  invalidOption: "Geçersiz seçenek",
  multiFree: "Çoklu seçimde serbest metin desteklenmiyor",
  selectionPerQuestion: "Her soruda en az bir seçim gerekli",
  singleSelection: "Tek seçimli soruda bir seçim gerekli",
  beforeQuestion: "Önce soruyu cevaplayın",
  review: "Cevaplar gözden geçirme ekranında",
  atLeastOne: "En az bir seçim gerekli",
  fileLarge: "Dosya 50 MB'tan büyük",
  typeNotAccepted: "Bu dosya türü kabul edilmiyor",
  packagingWindows: "Paketleme yalnızca Windows'ta",
};

export const toolText = withLanguage(toolTextTr, en.toolText);
export const backgroundLibText = withLanguage(backgroundLibTextTr, en.backgroundLibText);
export const workshopText = withLanguage(workshopTextTr, en.workshopText);
export const teamLibText = withLanguage(teamLibTextTr, en.teamLibText);
export const progressText = withLanguage(progressTextTr, en.progressText);
export const commandCenterLibText = withLanguage(commandCenterLibTextTr, en.commandCenterLibText);
export const usageLibText = withLanguage(usageLibTextTr, en.usageLibText);
export const terminalKeyText = withLanguage(terminalKeyTextTr, en.terminalKeyText);
export const referenceLibText = withLanguage(referenceLibTextTr, en.referenceLibText);
export const taskLibText = withLanguage(taskLibTextTr, en.taskLibText);
export const helperLibText = withLanguage(helperLibTextTr, en.helperLibText);

export interface TurkishLibTexts {
  toolText: typeof toolTextTr;
  backgroundLibText: typeof backgroundLibTextTr;
  workshopText: typeof workshopTextTr;
  teamLibText: typeof teamLibTextTr;
  progressText: typeof progressTextTr;
  commandCenterLibText: typeof commandCenterLibTextTr;
  usageLibText: typeof usageLibTextTr;
  terminalKeyText: typeof terminalKeyTextTr;
  referenceLibText: typeof referenceLibTextTr;
  taskLibText: typeof taskLibTextTr;
  helperLibText: typeof helperLibTextTr;
}
