// Tüm arayüz metinleri burada tutulur (PLAN bölüm 8). Bu dosya Türkçe; İngilizcesi aynı şekilde
// metinler-en.ts'te. Dışa verilen nesneler o anki dile yönlenir (lib/dil.ts `dilli`).
import { withLanguage } from "./language";
import * as en from "./strings-en";
import {
  FAST_PATH_REASONS,
  activeSetup,
  type ApprovalKind,
  type FastPathReason,
  type RoleCode,
  type RoleState,
  type TaskSize,
  type TaskStatus,
} from "@workspace/shared";

/** Yedek klasörü (`<kök>\depo`); kök kurulumdan. */
const repoFolder = (): string => `${activeSetup().yollar.kok ?? "Workspace"}\\depo`;

/** "Ada, Deniz ve Ece" */
function nameList(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}`;
}

const textsTr = {
  appName: "Mensyn",
  aciklama: "Kişisel yapay zekâ ekibi",

  // Bulunamadı ve beklenmeyen hata sayfaları (app/not-found, error, global-error).
  errorPage: {
    notFound: "Aradığınız sayfa burada yok",
    notFoundDescription: "Bağlantı eski olabilir ya da kayıt kaldırılmış olabilir.",
    noRecord: "Bu kayıt bulunamadı",
    noRecordDescription: "Kapatılmış ya da silinmiş olabilir. Güncel işler Gündem'de.",
    backToAgenda: "Gündem'e dön",
    backToHome: "Ana ekrana dön",
    hata: "Bir şey ters gitti",
    errorDescription:
      "Bu ekran açılırken beklenmeyen bir sorun çıktı. Yeniden denemek çoğu zaman yeter.",
    retry: "Yeniden dene",
    errorCode: (code: string) => `Hata kodu: ${code}`,
  },

  // Arayüz dili seçimi (profil menüsü; dil adları kendi dillerinde, lib/dil.ts DIL_ADLARI).
  languageSelection: {
    baslik: "Dil",
    saveFailed: "Dil kaydedilemedi.",
    invalid: "Geçersiz dil",
  },

  upper: {
    tumu: "Tüm projeler",
    sohbet: "Sohbet",
    toplanti: "Gündem",
    yapilacaklar: "Yapılacaklar",
    durum: "Durum",
    kullanim: "Kullanım",
    thoughtLab: "Video Lab",
    openThoughtLab: "Video Lab uygulamasını aç",
    noThoughtLab: "Video Lab uygulaması kurulu değil.",
    dosyalar: "Dosyalar",
    beyin: "Beyin",
    teslimler: "Teslimler",
    referanslar: "Referanslar",
    kararlar: "Kararlar",
    projeler: "Projeler",
    newProject: "Yeni proje",
    projectOptions: "Proje seçenekleri",
    rename: "Yeniden adlandır",
    moveUp: "Yukarı taşı",
    moveDown: "Aşağı taşı",
    movingHint: "Sırayı değiştirmek için sürükleyin ya da Alt ile yukarı/aşağı ok tuşuna basın.",
    orderChanged: (name: string, order: number, total: number) =>
      `${name}, ${order}. sıraya taşındı (${total} proje).`,
    orderSaveFailed: "Sıra kaydedilemedi.",
    /** Kenar çubuğundaki okunmamış göstergesi (proje adının yanındaki nokta). */
    unread: {
      soru: "Cevabınızı bekleyen soru var",
      yeni: "Yeni mesaj var",
      sonuc: "Sonuç geldi",
    },
    projeAdi: "Proje adı",
    nameSaveFailed: "Ad kaydedilemedi.",
    homePage: "Ana sayfa",
    coordinatorOpen: "Koordinatör çalışıyor",
    coordinatorClosed: "Koordinatör kapalı",
    edgeBar: "Kenar çubuğunu aç/kapat",
    theme: "Tema",
    themeSystem: "Sistem",
    themeOpen: "Açık",
    themeDark: "Koyu",
    themeOled: "OLED Siyah",
    themeNight: "Gece Mavisi",
    themePaper: "Kâğıt",
    themeContrast: "Yüksek Kontrast",
    browsing: "Sayfalar",
    profil: "Profil ve bildirimler",
  },

  onaylar: {
    baslik: "Onaylar",
    aciklama: "Ekibin hazırlayıp sunduğu işler — bakın, tek tıkla karar verin.",
    bekleyen: (n: number) => (n === 0 ? "Bekleyen yok" : `${n} bekleyen`),
    pendingTitle: "Kararınızı bekleyen",
    lastDecisions: "Son kararlar",
    emptyTitle: "Bekleyen onay yok",
    emptyHint:
      "Ekip bir işi hazırlayınca kart burada açılır; birleştirme ve yayın tek tıkla yapılır.",
    selectTitle: "Bir kart seçin",
    ozet: "Özet",
    gerekce: "Neden bu seçenek",
    alternatifler: "Alternatifler",
    noAlternative: "Alternatif yazılmadı",
    onizleme: "Önizleme",
    noPreview: "Önizleme eklenmedi",
    openPreview: "Önizlemeyi aç",
    previewFile: "Dosya",
    dal: "Dal",
    yayinKomutu: "Onayla ile çalışacak yayın komutu",
    acan: (name: string) => `Açan: ${name}`,
    risk: ["Seviye 0", "Seviye 1", "Seviye 2"] as const,
    riskDescription: [
      "Kendiliğinden birleşebilecek iş (bilgi için)",
      "Tasarım, metin ya da yeni özellik",
      "Yayın, harcama, silme ya da dışarıya gönderim — açık onay şart",
    ] as const,
    eylem: { birlestir: "Birleştir", yayinla: "Yayınla", bilgi: "Bilgi" } as Record<string, string>,
    durum: {
      bekliyor: "Bekliyor",
      isleniyor: "İşleniyor",
      onaylandi: "Onaylandı",
      revizede: "Revizede",
      reddedildi: "Reddedildi",
      hata: "Hata",
      yeniden_onay: "Yeniden onay gerekli",
      koordinatorde: "Koordinatör düzeltiyor",
      kapandi: "Kapandı",
    } as Record<string, string>,
    onayla: {
      birlestir: "Onayla",
      yayinla: "Onayla ve yayınla",
      bilgi: "Gördüm",
    } as Record<string, string>,
    /** birincil düğmenin altında: onaylayınca ne olacağı, tek satır */
    approveNote: {
      birlestir: "Onaylayınca değişiklik uygulamaya eklenir.",
      yayinla: "Onaylayınca değişiklik yayına çıkar.",
    } as Record<string, string>,
    duzelt: "Düzelt",
    reddet: "Reddet",
    giveUp: "Vazgeç",
    gonder: "Gönder",
    fixNote: "Ne değişsin? Tek cümle yeter — uzmana iletilir.",
    rejectNote: "Neden olmadı? Profile yazılır, ekip aynı yaklaşımı tekrar sunmaz.",
    isleniyor: {
      birlestir: "Birleştiriliyor — testler çalışıyor…",
      yayinla: "Yayınlanıyor…",
      bilgi: "İşleniyor…",
    } as Record<string, string>,
    errorTitle: "Son deneme başarısız",
    reapprovalTitle: "Onaydan sonra dala commit eklendi",
    reapprovalDescription:
      "Bu commit'ler onayınızda yoktu; birleştirilmedi. Onaylarsanız bunlar da birleşir.",
    atCoordinatorTitle: "Onaylandı; birleşme takıldı, koordinatör düzeltiyor",
    atCoordinatorDescription:
      "Size dönmez. Düzeltme bitince birleşir; eklenen commit'ler burada listelenir.",
    coordinatorCorrection: "Koordinatör düzeltmesi",
    sonuc: "Sonuç",
    once: "Önce",
    later: "Sonra",
    sideBySide: "Yan yana",
    fullScreen: "Büyüt",
    kapat: "Kapat",
    gorsel: (i: number, n: number) => `Görsel ${i + 1} / ${n}`,
    teknik: "Teknik ayrıntı",
    broadcastWarning: "Onaylarsanız bu iş dışarıya yayınlanır.",
    hata: "Karar kaydedilemedi. Tekrar deneyin.",
  },

  sohbet: {
    baslik: "Koordinatör",
    /** Mesaj listesi başındaki oturum ayıracı. */
    oturum: (name: string) => `${name} oturumu`,
    /** Ayıraçtaki bağlam göstergesinin ipucu. */
    newSession: "Yeni oturum",
    newSessionHint: "Tıklayınca sohbet özetlenip yeni oturum açılır.",
    newSessionApproval: "Koordinatör yeni oturumla açılsın mı?",
    newSessionBusy: "Koordinatör çalışıyor; tur bitince yeni oturum açılabilir",
    newSessionOngoing: "Sohbet özetleniyor…",
    genel: "Genel",
    /** Sohbetin en üstü: arşive taşınan eski kısmın özeti ve eski mesajlar. */
    previousSummary: "Önceki konuşmanın özeti",
    showOld: "Eski mesajları göster",
    oldLoading: "Yükleniyor…",
    placeholder: "Koordinatöre yazın…",
    sesli: "Sesle yaz",
    add: "Dosya ekle",
    placeholderProject: (project: string) => `${project} hakkında yazın…`,
    gonder: "Gönder",
    durdur: "Durdur",
    ipucu: "Shift+Enter yeni satır",
    copy: "Kopyala",
    copied: "Kopyalandı",
    /** Yazı kutusu: duruma göre yer tutucular. */
    placeholderCommand: "Komutlar için / yazın",
    placeholderOrder: "Yazın, sıraya eklensin",
    /** `+` menüsü ve öneri listeleri. */
    attachmentMenu: "Ekle",
    addFile: "Dosya ya da fotoğraf ekle",
    komutlar: "Eğik çizgi komutları",
    fileMoment: "Dosya an",
    fileList: "Dosyalar",
    searching: "Aranıyor…",
    noCommand: "Uyan komut yok",
    noFile: "Uyan dosya yok",
    /** Model ve izin kipi seçicileri. */
    selectModel: "Model",
    modelDefault: "Varsayılan (önerilen)",
    modelHint: "Modeli değiştir",
    kip: "İzin kipi",
    modeHint: "İzin kipini değiştir",
    modes: {
      default: {
        ad: "Sor",
        aciklama: "Dosya düzenlemeden ve komut çalıştırmadan önce sorar",
      },
      acceptEdits: {
        ad: "Düzenlemeleri kabul et",
        aciklama: "Dosya düzenlemelerini sormadan yapar, diğer komutlarda sorar",
      },
      plan: { ad: "Plan", aciklama: "Yalnız okur ve plan önerir, dosya değiştirmez" },
      auto: { ad: "Otomatik", aciklama: "Rutin işlerde sormadan çalışır, riskli adımı denetler" },
    },
    /** Mesaj işlemleri. */
    duzenle: "Düzenle",
    editNote: "Sonraki mesajlar silinir, cevap yeniden yazılır.",
    iptal: "İptal",
    regenerate: "Yeniden üret",
    arrivedByVoice: "Sesle",
    uyari: "Koordinatör hata yapabilir. Önemli yanıtları kontrol edin.",
    model: "Opus 5.5",
    hello: (hour: number) =>
      hour < 5
        ? "İyi geceler"
        : hour < 12
          ? "Günaydın"
          : hour < 18
            ? "Tünaydın"
            : hour < 22
              ? "İyi akşamlar"
              : "İyi geceler",
    todayWhat: "Bugün size nasıl yardımcı olabilirim?",
    soru: {
      baslik: "Soru",
      questionNo: "Soru",
      onerilen: "Önerilen",
      coklu: "Birden çok seçebilirsiniz.",
      diger: "Başka bir cevap yazın…",
      forward: "İleri",
      gonder: "Gönder",
      sending: "Gönderiliyor…",
      skip: "Atla",
      skipped: "Atlandı",
      unanswered: "Cevaplanmadı",
    },
    questionWaiting: "Cevabınızı bekliyor",
    yapilacaklar: {
      baslik: "Yapılacaklar",
    },
    isler: {
      baslik: "İşler",
      suruyor: (n: number) => `${n} sürüyor`,
      bitti: (n: number) => `${n} bitti`,
      isSayisi: (n: number) => `${n} iş`,
      bittiEtiket: "bitti",
      cevapBekliyor: "cevap bekliyor",
      ac: (title: string) => `${title}: adımları göster`,
      kalan: (interval: string) => `kalan ${interval}`,
    },
    sonuc: {
      ac: "Aç",
      indir: "İndir",
      buyut: "büyüt",
      acilamadi: "açılamadı",
      kapat: "Kapat",
      onceki: "Önceki görsel",
      sonraki: "Sonraki görsel",
      dosyaSayisi: (n: number) => `${n} dosya`,
      dahaFazla: (n: number) => `+${n} dosya daha`,
    },
    dailySummary: {
      baslik: "Günlük özet",
      oneriler: "Bugün yapılabilecekler",
      bekleyenler: "Kararınızı bekleyenler",
      bitenler: "Dün bitenler",
      noFinished: "Dün biten iş yok.",
      start: "Başlat",
      adding: "Ekleniyor…",
      inQueue: (no?: number) => (no ? `Kuyrukta #${no}` : "Kuyrukta"),
      pay: (used: number | null, limit: number) =>
        used === null
          ? `Öneri payı: ölçülemedi · sınır kotanın %${limit}'si`
          : `Öneri payı: bu hafta %${String(used).replace(".", ",")} / %${limit}`,
      shareFilled: (limit: number) =>
        `Bu haftaki öneri payı doldu (kotanın %${limit}'si). Başlat, haftalık kota yenilenince açılır.`,
      eski: "Yeni günün özeti geldi; bu karttaki öneriler kapandı.",
      onlyOnSelect: "İşler yalnız siz başlatınca kuyruğa girer.",
      ayar: "Günlük özet",
      settingHour: "Özet saati",
      settingDescription: "Dün bitenler ve bugüne öneriler",
      sekme: "Günlük özet",
      loading: "Özet yükleniyor…",
      emptyTitle: "Henüz günlük özet yok",
      emptyDescription: (hour: string) =>
        `İlk özet bugün ya da yarın saat ${hour}'de burada görünür ve telefona bildirim gelir.`,
      kapali: "Günlük özet kapalı. Kenar çubuğundaki menüden açabilirsiniz.",
      hata: "Özet okunamadı. Sayfayı yenileyip tekrar deneyin.",
    },
    goToEnd: "En yeni mesaja git",
    hata: "Mesaj gönderilemedi. Tekrar deneyin.",
    yaziyor: "Düşünüyor…",
    bekliyor: "Mesajınız alındı…",
    stopped: "Durduruldu",
    emptyTitle: "Merhaba.",
    bos: "İş verebilir, durum sorabilir, çalışan işlere müdahale edebilir veya yalnızca konuşabilirsiniz.",
    examples: [
      "Bugün neler bekliyor?",
      "Redüktör raporunda öne çıkanlar ne?",
      "Robot kolu için tork hesabını güncelle",
    ],
    older: "Daha eski mesajlar",
    doneThings: (n: number) => `${n} adım`,
    noCoordinator: "Koordinatör çalışmıyor; mesajlar o açılınca yanıtlanır.",
    ozet: (approval: number, question: number, ongoing: number) =>
      [approval && `${approval} onay`, question && `${question} soru`, ongoing && `${ongoing} süren iş`]
        .filter(Boolean)
        .join(" · ") || "Bekleyen bir şey yok",
    kart: {
      gorev: "Görev",
      dosyalar: "Dosyalar",
      review: "İncele",
      onayla: "Onayla",
      allow: "İzin ver",
      reddet: "Reddet",
      permissionTitle: "Koordinatör izin istiyor",
      permissionStatus: {
        bekliyor: "",
        izin: "İzin verildi",
        ret: "Reddedildi",
        zaman_asimi: "Artık geçerli değil",
      } as Record<string, string>,
      criticalWarning: "Kritik değişiklik: onaylamadan önce inceleyin.",
      reviseOnPage: "Revize notu için İncele'yi açın.",
      saved: "Kaydedildi",
      hata: "İşlem yapılamadı.",
      cancelQuestion:
        "Bu görev iptal edilsin mi? Dal ve çalışma kopyası silinir; ana depoya dokunulmaz.",
      cancel: "İptal et",
      cancelSent: "İptal iletildi",
      otomatik: "Otomatik teslim edildi",
      undo: "Geri al",
      undoQuestion:
        "Bu iş ana daldan geri alınsın mı? Değişiklikler ters commit ile kaldırılır; geçmiş silinmez.",
      undone: "Geri alındı",
      undoSent: "Geri alma iletildi",
      answered: (answer: string) => `Cevaplandı: ${answer}`,
      komut: (kind: string) =>
        ({
          duraklat: "Duraklatma iletildi",
          devam: "Devam iletildi",
          yonlendir: "Talimat iletildi",
          iptal: "İptal iletildi",
          yeniden_dene: "Yeniden deneme iletildi",
          geri_al: "Geri alma iletildi",
          boyut: "Boyut değişikliği iletildi",
          revize: "Geri bildirim iletildi",
        })[kind] ?? "Komut iletildi",
    },
  },

  sections: {
    onaylar: "Onayını bekleyenler",
    sorular: "Sorular",
    continuing: "Devam edenler",
    completed: "Son tamamlananlar",
    emptyApproval: "Onay bekleyen bir şey yok.",
    emptyQuestion: "Cevap bekleyen soru yok.",
    emptyContinue: "Şu an yürüyen bir iş yok.",
    emptyComplete: "Henüz tamamlanan iş yok.",
  },

  approvalType: {
    plan: "Plan onayı",
    teslim: "Teslim",
    sinir: "Sınır onayı",
    kritik: "Kritik değişiklik",
  } satisfies Record<ApprovalKind, string>,

  onay: {
    back: "Geri",
    ozet: "Özet",
    plan: "Plan",
    estimatedDuration: (minutes: number) => `Tahmini süre ~${minutes} dk`,
    planSummary: (step: number, minutes: number) => `${step} adım · tahmini ~${minutes} dk`,
    learningOpportunity: "Öğrenme fırsatı",
    notlar: "Varsayımlar ve riskler",
    changes: "Değişen dosyalar",
    degisiklikYok: "Kodda değişiklik yok.",
    hafiza: "Hafıza değişikliği",
    noMemory: "Hafızada değişiklik yok.",
    requestedOperation: "İstenen işlem",
    limitDescription:
      "Ajan sınırlarınızın dışında bir işlem yapmak istiyor. İzin verirseniz yalnızca bu işlem yapılır; reddederseniz ajan onsuz devam eder.",
    stepSummaries: "Adım özetleri",
    details: "Ayrıntılar",
    teamSummaries: "Ekibin adım özetleri",
    dal: "Git dalı",
    base: "Taban dal",
    onayla: "Onayla",
    allow: "İzin ver",
    revize: "Revize et",
    reddet: "Reddet",
    reviseNote: "Neyin değişmesini istiyorsunuz?",
    rejectionNote: "Gerekçe (isteğe bağlı; yazarsanız kararlar.md'ye eklenir)",
    rejectionNoteLimit: "Gerekçe (isteğe bağlı; ajana iletilir)",
    gonder: "Gönder",
    giveUp: "Vazgeç",
    saving: "Kaydediliyor…",
    decisionMade: "Karar verildi.",
    hata: "Karar kaydedilemedi.",
    notFound: "Onay bulunamadı.",
    alreadyDecided: (status: string) => `Bu onay için karar verilmiş: ${status}`,
    dosyalar: "Teslim dosyaları",
    afterApproval: {
      plan: "Onaylarsanız görev kuyruğa girer.",
      teslim:
        "Onaylarsanız değişiklikler ana dala birleştirilir, GitHub'a gönderilir ve hafıza güncellenir.",
      sinir: "",
      kritik:
        "Onaylarsanız korumalı çekirdek değişikliği ana dala birleştirilir, Mensyn kendini güncelleyip yeniden başlar; sağlık kontrolünden geçemezse otomatik olarak önceki sürüme döner.",
    } satisfies Record<ApprovalKind, string>,
    criticalTitle: "Korumalı çekirdek değişiyor",
    criticalDescription:
      "Bu teslim Mensyn'in onay akışına, sınırlarına veya güvenlik kurallarına dokunuyor. Sistem kendi sınırlarını ancak sizin bu ayrı onayınızla değiştirebilir. Değişen korumalı dosyalar:",
    attempt: "Deneme ortamı",
    attemptPassed: "Geçti",
    attemptFailed: "Geçmedi",
  },

  soru: {
    answerPlaceholder: "Cevabınız…",
    gonder: "Cevapla",
    urgent: "Acil",
    hata: "Cevap kaydedilemedi.",
  },

  gorev: {
    baslik: "Görev",
    back: "Geri",
    plan: "Plan",
    noPlan: "Plan henüz hazır değil.",
    akis: "Canlı akış",
    flowEmpty: "Henüz olay yok.",
    sorular: "Sorular",
    onaylar: "Onaylar",
    details: "Ayrıntılar",
    talep: "Talebiniz",
    dal: "Git dalı",
    workingCopy: "Çalışma kopyası",
    kimlik: "Görev kimliği",
    attempt: "KG turu",
    creation: "Oluşturma",
    update: "Güncelleme",
    hata: "Hata",
    notFound: "Görev bulunamadı.",
    allFlow: "Ayrıntılı günlüğü göster",
    step: (n: number, total: number) => `${n}/${total} adım`,
    goToApproval: "Onay kartını aç",
    dosyalar: "Dosyalar",
    ozet: "Özet",
    noSummary: "İş bitince kısa özeti burada görünür.",
    whatHappened: "Neler oldu",
    technicalLog: "Teknik günlük",
    stepDetail: "Ekibe verilen talimat",
    fastPath: "Hızlı yol",
    fastPathDescription: "Küçük iş: planlama atlandı, tek işçi ve hafif kalite kontrol.",
    fastPathOutput: "Hızlı yoldan çıktı",
  },

  intervention: {
    duraklat: "Duraklat",
    devam: "Devam et",
    yonlendir: "Yönlendir",
    iptal: "İptal",
    cancel: "Görevi iptal et",
    cancelApproval:
      "Görev iptal edilsin mi? Süren adım durdurulur, görev dalı ve çalışma kopyası silinir. Ana depoya dokunulmaz.",
    retry: "Yeniden dene",
    gonder: "Gönder",
    giveUp: "Vazgeç",
    instructionPlaceholder: "Talimatınız… (ör. Testleri de yaz, şu dosyaya dokunma)",
    redirectOngoing: "Süren adım durdurulup talimatla yeniden başlatılır.",
    redirectNext: "Talimat bir sonraki ajan çağrısına eklenir.",
    forwarded: (kind: string) =>
      `${{ duraklat: "Duraklatma", devam: "Devam", yonlendir: "Talimat", iptal: "İptal", yeniden_dene: "Yeniden deneme", geri_al: "Geri alma", boyut: "Boyut değişikliği", revize: "Geri bildirim" }[kind] ?? "Komut"} iletildi, uygulanıyor…`,
    reddedildi: (note: string) => `Komut uygulanamadı: ${note}`,
    hata: "Komut gönderilemedi.",
    sizeTitle: "İş boyutu",
    sizeDescription: "Değiştirirseniz görev yeniden planlanır.",
    sizeLocked: "Yürütme başladığı için boyut artık değişmez.",
  },

  kullanim: {
    tokenTable: {
      baslik: "Çalışan başına token",
      not: "Kaynak: Claude Code oturum kayıtları (bu bilgisayardaki ~/.claude/projects). Token = giriş + önbellek yazma + çıkış; önbellekten okunan token ayrı sütunda, toplama katılmaz. Yardımcı ajanlar sahibinin satırında sayılır, ayrı sütun bu kısmı gösterir. Diğer: Video Lab video hattı, koordinatörün sistem çağrıları, deneme yığınları ve elle açılan oturumlar. claude.ai ve diğer cihazlar dahil değil.",
      pencere: "Zaman aralığı",
      windows: { "5s": "5 saat", hafta: "Hafta", "30g": "30 gün" } as Record<string, string>,
      aciklama: {
        "5s": "Son 5 saat",
        kotaHaftasi: (start: string) => `Kota haftası · başlangıç ${start}`,
        hafta: "Son 7 gün (kota haftası bilinmiyor)",
        "30g": "Son 30 gün",
      },
      kapsam: "önbellek okuma hariç",
      sutun: {
        rol: "Rol",
        token: "Token",
        pay: "Pay",
        okuma: "Önbellek okuma",
        yardimci: "Yardımcı ajan",
      },
      groups: {
        calisan: "Çalışanlar",
        koordinator: "Koordinatörler",
        "arka-plan": "Diğer",
        elle: "Diğer",
      } as Record<string, string>,
      toplam: "Toplam",
      taraniyor: "Oturum kayıtları ilk kez taranıyor…",
      scanned: (ne: string) => `Kayıtlar ${ne} tarandı`,
      updating: "Kayıtlar güncelleniyor…",
    },
    gecmis: {
      baslik: "Token geçmişi",
      subTitle: "Çalışan başına ve toplam, önbellek okuma hariç",
      not: "Kaynak: Claude Code oturum kayıtları. Claude Code kayıtları 30 gün saklar; Mensyn her gün özetini kalıcı arşive yazar, böylece geçmiş 1 yıla kadar birikir. Taralı dilimlerde kayıt eksiktir: o günlerden yalnız silinmemiş oturumlar sayılır ya da hiç kayıt yoktur. Token = giriş + önbellek yazma + çıkış.",
      donem: "Dönem",
      periods: {
        "7g": "1 hafta",
        "30g": "1 ay",
        "3a": "3 ay",
        "6a": "6 ay",
        "1y": "1 yıl",
      } as Record<string, string>,
      periodName: {
        "7g": "Son 7 günde",
        "30g": "Son 30 günde",
        "3a": "Son 3 ayda",
        "6a": "Son 6 ayda",
        "1y": "Son 1 yılda",
      } as Record<string, string>,
      previousName: {
        "7g": "önceki 7 güne göre",
        "30g": "önceki 30 güne göre",
        "3a": "önceki 3 aya göre",
        "6a": "önceki 6 aya göre",
        "1y": "önceki yıla göre",
      } as Record<string, string>,
      gruplama: { gun: "Günlük", hafta: "Haftalık", ay: "Aylık" } as Record<string, string>,
      toplam: "Toplam",
      readingAlso: (n: string) => `Ayrıca ${n} önbellekten okundu`,
      average: "Günlük ortalama",
      averageSub: (n: number) => `${n} eksiksiz günden`,
      enYogun: "En yoğun gün",
      degisim: "Önceki döneme göre",
      noComparison: "Önceki dönemin kaydı eksik",
      finding: (period: string, total: string, who: string, share: number) =>
        `${period} ${total} token; en çok ${who} (%${share})`,
      findingEmpty: "Bu dönemde kayıt yok",
      koordinatorler: "Koordinatörler",
      diger: "Diğer",
      recordMissing: "Kayıt eksik",
      noRecord: "Kayıt yok",
      kismi: "Kısmi kayıt: yalnız silinmemiş oturumlar sayıldı",
      suruyor: "sürüyor",
      kapsam: (day: string) => `Kayıtlar ${day} tarihinden beri eksiksiz`,
      noScope: "Henüz eksiksiz kayıt günü yok",
      kaynak: "Kaynak: Claude Code oturum kayıtları",
      whoHowMuch: "Kim ne kadar",
      whoSub: "Dönem toplamı ve zaman içindeki dağılım",
      modelType: "Model ve token türü",
      modelSub: "Dönem toplamının dağılımı",
      tur: { giris: "Giriş", yazma: "Önbellek yazma", cikis: "Çıkış" } as Record<string, string>,
      okuma: "Önbellek okuma (toplama katılmaz)",
      bos: "Bu dönemde kullanım kaydı yok. Daha kısa bir dönem seçin ya da kayıtların birikmesini bekleyin.",
      loading: "Oturum kayıtları ilk kez taranıyor…",
    },
    baslik: "Kullanım ve maliyet",
    subscriptions: "Abonelikler",
    monthlyTotal: (s: string) => `Aylık ${s}`,
    oturum: "5 saatlik oturum",
    hafta: "Haftalık sınır",
    kalan: (p: number) => `%${100 - p} kaldı`,
    sifirlanma: (when: string) => `Sıfırlanma ${when}`,
    ses: "Ses (konuşma modu)",
    voiceCharacter: "ElevenLabs karakter hakkı",
    voiceRemaining: (remaining: number, limit: number) =>
      `${remaining.toLocaleString("tr-TR")} / ${limit.toLocaleString("tr-TR")} kaldı`,
    voicePlan: (plan: string) => `Plan: ${plan}`,
    voiceUpdate: (when: string) => `güncellendi ${when}`,
    durum: {
      kesin: "",
      son_bilinen: "Son bilinen değer",
      sifirlandi: "Sıfırlandı, yeni değer bekleniyor",
      bilinmiyor: "Bilinmiyor",
    },
    update: (ne: string) => `Güncellendi ${ne}`,
    hata: "Kullanım verisi şu an alınamıyor; son bilinen değer gösteriliyor.",
    kisa: (session: number | null, week: number | null) =>
      [session !== null && `Oturum %${session}`, week !== null && `Hafta %${week}`]
        .filter(Boolean)
        .join(" · "),
    workspace: "Mensyn'in tüketimi · son 7 gün",
    interval: "Tarih aralığı",
    araliklar: { "24s": "24s", "7g": "7g", "30g": "30g" } as Record<string, string>,
    intervalLong: { "24s": "son 24 saat", "7g": "son 7 gün", "30g": "son 30 gün" } as Record<
      string,
      string
    >,
    toPrevious: (a: string) => `önceki ${a.replace("son ", "")} ile karşılaştırma`,
    tokenCard: "Token tüketimi",
    callCard: "Çağrı",
    callSub: (n: number) => `${n.toLocaleString("tr-TR")} çağrı`,
    projectSub: (n: number) => `${n} projede`,
    seri: "Tüketim",
    seriesDescription: (a: string) => `Mensyn çağrılarının ${a} boyunca proje bazında token'ı`,
    distribution: "Proje dağılımı",
    distributionDescription: (a: string) => `${a} · toplam token`,
    diger: "Koordinatör (görevsiz)",
    taskDescription: (a: string) => `${a} · token'a göre ilk 8`,
    emptyTitle: "Bu aralıkta çağrı yok",
    emptyHint: "Ekip bir görev üzerinde çalıştığında token tüketimi burada görünür.",
    emptyTask: "Henüz tüketen görev yok",
    emptyTaskHint: "Kuyruktan bir görev yürüdüğünde en çok tüketenler burada sıralanır.",
    subTitle: "Claude Max kotası, abonelikler, ses kredisi ve yedek",
    bilgi: "Veri kaynağı hakkında",
    used: "% kullanıldı",
    dosya: (n: number) => `· ${n.toLocaleString("tr-TR")} dosya`,
    lastBackup: (ne: string) => `Son yedek ${ne}`,
    projeler: "Projeler",
    tasks: "En çok tüketen görevler",
    token: "token",
    call: (n: number) => `${n} çağrı`,
    bos: "Son 7 günde Mensyn çağrısı yok.",
    yedek: "Büyük dosya yedeği",
    backupSummary: (ne: string, file: number, size: string) =>
      `Son yedek ${ne} · ${file} dosya · ${size}`,
    noBackup: "Henüz yedek alınmadı; koordinatör açıldıktan sonra 10 dakika içinde alınır.",
    backupError: "Son yedekte hata oluştu; ayrıntı koordinatör günlüğünde.",
    backupNote: `Projelerin git dışında tuttuğu dosyalar (CAD, STL, Blender, render) günde bir kez ${repoFolder()} altına kopyalanır; eski sürümler 30 gün saklanır. Aynı diskte olduğu için disk arızasına karşı koruma değildir.`,
    not: "Yüzdeler Claude Code'un /usage verisidir (deneysel SDK yöntemi; alttaki claude.ai uç noktası belgelenmemiş). Kota claude.ai ve diğer cihazlardaki kullanımı da kapsar.",
  },

  refreshAll: {
    button: "Tümünü yenile",
    soru: "Bütün terminaller yenilensin mi?",
    aciklama: "Çalışanlar yeni oturumla açılır; konuşma bağlamları temizlenir.",
    busyWarning: (names: string[]) =>
      `${nameList(names)} şu an çalışıyor. ${names.length > 1 ? "Bunlar" : "Bu üye"} hemen yenilenmez; önce devir notu istenir.`,
    giveUp: "Vazgeç",
    onayla: "Yenile",
    yenileniyor: "Yenileniyor…",
    sonuc: (refreshed: number, handover: string[], skipped: number) =>
      [
        refreshed ? `${refreshed} terminal yenilendi.` : "Yenilenen terminal olmadı.",
        handover.length ? `${nameList(handover)} için devir notu istendi.` : "",
        skipped ? `${skipped} terminal atlandı.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    unreachable: "Sunucuya ulaşılamadı; terminaller yenilenmedi.",
  },
  kapanis: {
    baslik: "Kapanış",
    button: "Kapatacağım",
    pillPreparing: (ready: number, total: number) => `Hazırlanıyor ${ready}/${total}`,
    pillPreparingEmpty: "Hazırlanıyor…",
    pillPreparingShort: "Hazırlık",
    pillReady: "Kapatabilirsiniz",
    pillReadyShort: "Hazır",
    bos: "Süren iş yok.",
    guvenli: "Şimdi kapatmak güvenli",
    halfwayStays: (n: number) => `${n} iş yarıda kalır`,
    dikkat: (n: number) => `${n} işte dikkat`,
    onClose: {
      guvenli: "Kapatınca: sorun yok",
      dikkat: "Kapatınca: dikkat",
      yarida: "Kapatınca: yarıda kalır",
    },
    surer: "açılınca kendiliğinden sürer",
    doesNotLast: "açılınca beklemede kalır",
    heavyJob: (label: string, queued: boolean) => `${queued ? "Sırada" : "Çalışıyor"}: ${label}`,
    heavyJobTitle: "İşe bağlı olmayan ağır iş",
    aciklama:
      "Üyeler işlerini kaydedip kaldıkları yeri not eder; hepsi hazır olunca telefona da bildirim gelir.",
    onayla: "Kapatacağım",
    giveUp: "Vazgeç",
    hazirlaniyor: (ready: number, total: number, seconds: number) =>
      `${ready}/${total} üye hazır · ${seconds} sn`,
    preparingEmpty: (seconds: number) => `Ekip hazırlanıyor · ${seconds} sn`,
    allReady: "Kapatabilirsiniz",
    allReadyDescription: "Açılışta işler kaldığı yerden sürer.",
    partly: (ready: number, total: number) => `${ready}/${total} üye hazır`,
    partlyDescription:
      "Hazır olmayanlar açılışta yarıda kaldıkları yerden devam eder; isterseniz kapatabilirsiniz.",
    givenUp: "Vazgeçildi; üyeler işine döndü.",
    member: {
      bekleniyor: "Toparlıyor…",
      hazir: "Hazır",
      eksik: "Eksik",
      takildi: "Takıldı",
      gonderilemedi: "Ulaşılamadı",
    },
    hasNote: "not yazıldı",
    tamam: "Tamam",
    loading: "Yükleniyor…",
    unreachable: "Sunucuya ulaşılamadı.",
    notification: "Kapatabilirsiniz",
  },
  terminal: {
    run: "Çalıştır",
    runHint: (command: string) => `Terminale yaz ve çalıştır: ${command}`,
    runApproval: (command: string) =>
      `Bu komut dikkat gerektiriyor (silme, gönderim ya da kurulum içerebilir):\n\n${command}\n\nÇalıştırılsın mı?`,
  },

  newProject: {
    baslik: "Yeni proje",
    ad: "Ad",
    namePlaceholder: "ör. yeni-proje",
    whereTo: "Dosyalar nerede dursun?",
    newFolder: "Yeni klasör",
    newFolderNote: "Mensyn projeye ayrı bir klasör açar.",
    existing: "Var olan klasör",
    existingNote: "Bilgisayarınızdaki bir klasörü seçin; içindeki dosyalar değişmez.",
    selectFolder: "Klasör seç…",
    changeFolder: "Değiştir",
    selecting: "Pencere açıldı…",
    folderPlaceholder: "Klasörün tam yolu",
    renk: "Vurgu rengi",
    add: "Ekle",
    adding: "Hazırlanıyor…",
    giveUp: "Vazgeç",
    hata: "Proje eklenemedi.",
  },

  update: {
    planned: "Mensyn güncelleniyor; birkaç dakika içinde yeniden başlayacak.",
    suruyor: "Mensyn güncelleniyor; birkaç dakika içinde yeniden başlayacak.",
    successful: (commit: string) => `Mensyn güncellendi (${commit}).`,
    undone: "Son güncelleme sağlık kontrolünden geçmedi; önceki sürüme dönüldü.",
    failed: "Güncelleme ve geri alma başarısız oldu. Claude Code ile müdahale gerekli.",
  },

  // Başlık çubuğunun ortasındaki sistem göstergesi (system-indicator.tsx): sunucu makinesinin değerleri.
  sistem: {
    etiket: "Sistem durumu",
    cpu: "CPU",
    gpu: "GPU",
    readFailed: "—",
    canli: "2 sn'de bir",
    last60: "Son 60 sn",
    ozet: (ort: number | null, most: number | null) =>
      ort === null ? "Veri bekleniyor" : `ort. %${ort} · en yüksek %${most}`,
    noTemperature: "Sıcaklık okunamıyor",
    noGpu: "GPU okunamıyor",
    slot: "Ağır iş slotu",
    slotEmpty: "Boş",
    sirada: (n: number) => `${n} iş sırada`,
    calisiyor: (who: string, is: string) => `${who} · ${is}`,
    hotStopped: (c: string, calm: number | null) =>
      `CPU sıcak (${c}): duraklatıldı${calm !== null ? `, ${calm} °C altında sürer` : ""}`,
    hotThrottled: (c: string) => `CPU sıcak (${c}): test yavaşlatıldı`,
    duraklatildi: (reason?: string) => (reason ? `Duraklatıldı: ${reason}` : "Duraklatıldı"),
    esik: (warning: number, danger: number) => `${warning} °C uyarı · ${danger} °C'de iş duraklar`,
    aria: (cpu: string, cpuC: string, gpu: string, gpuC: string) =>
      `CPU ${cpu}, ${cpuC}; GPU ${gpu}, ${gpuC}`,
  },

  // Kenar çubuğundaki "Güncelle" düğmesi (update-button.tsx).
  background: {
    baslik: "Arkada ne var",
    pillTask: (n: number) => `Arkada ${n} iş`,
    pillQueued: (n: number) => `${n} sırada`,
    pillEmpty: "Arkada iş yok",
    pillFocus: "Odak açık",
    ozet: (worker: number, queued: number) =>
      [worker ? `${worker} çalışıyor` : "", queued ? `${queued} sırada` : ""]
        .filter(Boolean)
        .join(" · ") || "Arkada iş yok",
    slot: (slot: number) => `aynı anda ${slot} ağır iş`,
    kapat: "Kapat (Esc)",
    section: { simdi: "Şimdi", sirada: "Sırada", biten: "Son bitenler" },
    bos: "Arkada iş yok",
    emptyDescription:
      "Ağır işler (test, derleme, render) ve çalışanların arka plan komutları burada görünür.",
    emptyRight: "Soldan son biten bir işi seçip çıktısına bakabilirsiniz.",
    durum: {
      calisiyor: "Çalışıyor",
      duraklatildi: "Duraklatıldı",
      sirada: "Sırada",
      birakti: "Beklemede",
      sessiz: "Sessiz",
    } as Record<string, string>,
    sonuc: { gecti: "Geçti", dustu: "Düştü", bitti: "Bitti", hata: "Hata verdi" } as Record<
      string,
      string
    >,
    remained: (s: string) => `~${s} kaldı`,
    asti: (s: string) => `tahmini (${s}) aştı`,
    tahmin: (s: string, source: string) => `tahmin ~${s} · ${source}`,
    tahminYok: "tahmin yok",
    once: (s: string) => `${s} önce`,
    pid: "PID",
    pidSearching: "aranıyor…",
    noPid: "bulunamadı",
    basladi: "başladı",
    elapsed: "geçen",
    copy: "Kopyala",
    copied: "Kopyalandı",
    copyHint: "Komutu kopyala",
    ac: "Aç",
    openHint: "Çıktının tamamını yeni sekmede aç",
    durdur: "Durdur",
    stopQuestion: "Bu iş durdurulsun mu?",
    stopDetail: (who: string, duration: string, pid?: number) =>
      [
        `Sahibi ${who}${duration ? `, çalışma süresi ${duration}` : ""}. İş yarıda kesilir.`,
        `Yalnız bu işin süreçleri kapanır${pid ? ` (PID ${pid} ve alt süreçleri)` : ""}.`,
      ].join(" "),
    stopApproval: "Durdur",
    giveUp: "Vazgeç",
    stopping: "Durduruluyor…",
    stopFailed: "Durdurulamadı",
    goToEnd: "Sona git",
    newLine: (n: number) => `${n} yeni satır`,
    canli: "Canlı",
    satir: (n: number) => `${n.toLocaleString("tr-TR")} satır`,
    kesik: "Önceki satırlar kırpıldı; tamamı için Aç",
    noOutput: "Bu işin çıktısı kaydedilmiyor (eski sürümle başlamış).",
    outputWaiting: "Henüz çıktı yok.",
    queuedOutput: "İş sırada; başlayınca çıktısı burada akar.",
    doneNote: "İş bitti; son çıktısı aşağıda.",
    kod: (k: number) => `çıkış kodu ${k}`,
    odak: "Ben test ediyorum",
    focusClosed: "Render'lar duraklar, yeni ağır iş başlamaz · 30 dk sonra kendiliğinden kalkar",
    focusOpen: (remaining: string, hour: string) => `Açık · ${remaining} kaldı · ${hour}'de kalkar`,
    you: "Sen",
    scrollStopped: "Otomatik kaydırma durdu",
    /** Ham komut yerine kullanıcı dili (sistem göstergesi de kullanır). */
    plain: {
      render: "Görüntü oluşturuyor",
      test: "Uygulamayı deniyor",
      build: "Uygulamayı hazırlıyor",
      screen: "Ekran görüntüsü alıyor",
      video: "Video hazırlıyor",
      kurulum: "Gerekli paketleri indiriyor",
      diger: "Arka planda çalışıyor",
    },
  },

  surum: {
    hazir: "Yeni sürüm hazır",
    update: "Güncelle",
    bekliyor: "Güncelleme sırada",
    updating: "Güncelleniyor…",
    failed: "Güncelleme olmadı",
    repeat: "Tekrar dene",
    ipucu: "Arayüz ve koordinatör yeni koda geçer; ekip terminalleri ve süren işler kesilmez.",
    oldRunning: "Eski sürüm çalışmaya devam ediyor.",
    incoming: "Bu güncellemeyle gelenler",
    dahaFazla: (n: number) => `ve ${n} değişiklik daha`,
    innerChange: (n: number) => `${n} iç değişiklik`,
    hazirSurum: (v: string) => `Mensyn ${v} hazır`,
    ipucuSurum: "Yeni sürüm, çalışan sürüm açıkken hazırlanır; açılmazsa kendiliğinden geri dönülür. Ekip terminalleri kesilmez.",
  },

  health: {
    noCoordinator: "Koordinatör kapalı; ekip yeni işlere başlamıyor.",
    restart: "Yeniden başlat",
    starting: "Başlatılıyor…",
    startFailed: "Başlatılamadı. Mensyn uygulamasını kapatıp yeniden açın.",
    noCoordinatorShort: "Koordinatör kapalı",
    canli: "Canlı",
  },
} as const;

const statusLabelTr: Record<TaskStatus, string> = {
  talep: "Talep alındı",
  netlestirme: "Netleştiriliyor",
  planlama: "Planlanıyor",
  plan_onayi: "Plan onayı bekliyor",
  kuyruk: "Kuyrukta",
  yurutme: "Yürütülüyor",
  kalite_kontrol: "Kalite kontrolde",
  teslim: "Teslim hazırlanıyor",
  karar: "Kararınızı bekliyor",
  kapandi: "Tamamlandı",
  duraklatildi: "Duraklatıldı",
  engellendi: "Engellendi",
  kota_bekliyor: "Kota bekliyor",
  iptal: "İptal edildi",
};

/** Hızlı yoldan çıkış nedenlerinin kısa Türkçe karşılıkları (`tasks.fast_path_exit_reason` kodları). */
const fastPathReasonLabelTr: Record<FastPathReason, string> = {
  boyut: "iş küçük değil",
  dosya_sayisi: "birden fazla dosya",
  korumali: "korumalı çekirdek dosyası",
  dis_etki: "dışarıya gönderim veya yayın",
  paket: "paket kurulumu veya paket dosyası",
  satir: "satır sınırı aşıldı",
  ikili: "ikili dosya",
  denetim: "değişiklik denetlenemedi",
};

/** "<kod>: <ayrıntı>" biçimindeki çıkış nedenini okunur metne çevirir. */
export function fastPathExitText(reason: string): string {
  const i = reason.indexOf(":");
  const code = (i === -1 ? reason : reason.slice(0, i)).trim();
  const detail = i === -1 ? "" : reason.slice(i + 1).trim();
  const label = (FAST_PATH_REASONS as readonly string[]).includes(code)
    ? fastPathReasonLabel[code as FastPathReason]
    : code;
  return detail ? `${label} (${detail})` : label;
}

const sizeLabelTr: Record<TaskSize, string> = {
  kucuk: "Küçük",
  orta: "Orta",
  buyuk: "Büyük",
};

const queueTextTr = {
  kuyruk: "Kuyruk",
  baslik: "İş kuyruğu",
  orderNo: (n: number) => `Sırada · ${n}`,
  emptyTitle: "Kuyruk boş",
  emptyHint: "Yukarıya bir görev yazın; ekip boşaldıkça sırayla yürütülür.",
  columnTask: "Görev",
  columnProject: "Proje",
  columnStatus: "Durum",
  columnTime: "Zaman",
  fewer: "Daha az göster",
  kpiOngoing: "Süren işler",
  kpiFinished: "Biten · 7 gün",
  kpiApproval: "Onay bekleyen",
  kpiDelivery: "Teslim · 7 gün",
  queuedCount: (n: number) => `${n} sırada`,
  stuckCount: (n: number) => `${n} takılan`,
  oncekiHafta: "önceki 7 güne göre",
  flowTitle: "Kapanan işler",
  flowDescription: "Son 14 gün · biten ve takılan kuyruk görevleri",
  flowEmpty: "Son 14 günde kapanan görev yok",
  flowEmptyHint: "Kuyruk görevleri bittikçe burada gün gün görünür.",
  deliveryEmpty: "Henüz teslim yok",
  deliveryEmptyHint: "Ekip projelerin teslim klasörüne dosya bıraktıkça burada listelenir.",
  newTask: "Ekibe bırakılacak görevi yazın…",
  add: "Kuyruğa ekle",
  noProject: "Proje seçilmedi",
  otomatik: "Otomatik yürütme",
  autoOpen: "Ekip boşaldıkça sıradaki görev koordinatöre verilir.",
  autoClosed: "Duraklatıldı: kuyruktan yeni görev verilmiyor.",
  suruyor: "Sürüyor",
  next: "Sıradaki",
  approvalPending: "Onay bekleyen",
  stuck: "Takılan",
  biten: "Biten",
  todayFinished: "Bugün biten",
  toplam: (n: number) => `toplam ${n}`,
  calisanSayisi: (n: number, total: number) => `${n}/${total} çalışıyor`,
  emptyOrder: "Kuyrukta bekleyen görev yok.",
  emptyNotLasting: "Şu an kuyruktan yürüyen görev yok.",
  iptal: "İptal et",
  tasi: "Sürükleyerek sırala",
  up: "Yukarı taşı",
  down: "Aşağı taşı",
  ekip: "Ekip",
  teamStatus: {
    calisiyor: "Çalışıyor",
    bosta: "Boşta",
    kapali: "Kapalı",
    bilinmiyor: "Bilinmiyor",
  } as Record<"calisiyor" | "bosta" | "kapali" | "bilinmiyor", string>,
  teamUnknown: "Ekip durumu koordinatörden gelmiyor.",
  lastDeliveries: "Son teslimler",
  allDeliveries: "Tümünü gör",
  emptyDelivery: "Henüz teslim dosyası yok.",
  arsiv: "Eski görev ekranı (arşiv)",
  archiveTitle: "Görev arşivi",
  baslangic: (t: string) => `başladı ${t}`,
  bitis: (t: string) => `${t}`,
  hata: "İşlem yapılamadı",
  dahaFazla: (n: number) => `${n} görev daha`,
};

const deliveryTextTr = {
  baslik: "Teslimler",
  upper: "Ekibin projelerin teslim klasörlerine bıraktığı dosyalar ve projesiz genel çıktılar",
  ozet: { dosya: "Dosya", hafta: "Son 7 gün", bugun: "Bugün", boyut: "Toplam boyut" },
  calendar: {
    thisMonth: "Bu ay",
    son: "Son teslim",
    dosya: (n: number) => (n === 0 ? "Teslim yok" : `${n} dosya`),
    etiket: (h: number) => `Son ${h} haftanın günlük teslim takvimi`,
  },
  projectCount: (n: number) => `${n} projede`,
  oncekiHafta: "önceki 7 güne göre",
  dun: (n: number) => `dün ${n}`,
  average: (s: string) => `dosya başına ${s}`,
  dailyTitle: "Günlük teslimler",
  dailyDescription: "Son 14 gün · projeye göre",
  dailyEmpty: "Son 14 günde teslim yok",
  emptyHint: "Ekip projelerin teslim klasörüne dosya bıraktıkça burada görünür.",
  typeTitle: "Dosya türleri",
  typeDescription: "Tüm teslimler",
  tur: {
    pdf: "PDF",
    gorsel: "Görsel",
    belge: "Belge",
    tablo: "Tablo",
    model: "3B / CAD",
    diger: "Diğer",
  } as Record<"pdf" | "gorsel" | "belge" | "tablo" | "model" | "diger", string>,
  ara: "Dosya ara",
  tumu: "Tümü",
  bos: "Henüz teslim dosyası yok.",
  noResult: "Aramaya uyan dosya yok.",
  yeni: "Yeni",
  indir: "İndir",
  openInFolder: "Klasörde aç",
  ac: "Aç",
  save: "Kaydet",
  shareFailed: "Paylaşılamadı; İndir'i deneyin.",
  pdfMobile: "PDF telefonda tam sayfa görüntüleyicide açılır.",
  openPdf: "PDF'i aç",
  zoomIn: "Yakınlaştır",
  zoomOut: "Uzaklaştır",
  fit: "Sığdır",
  previousPage: "Önceki sayfa",
  nextPage: "Sonraki sayfa",
  sayfa: (n: number) => `Sayfa ${n}`,
  emptyFile: "Dosya boş.",
  lineLimit: (n: number) => `İlk 1000 satır gösteriliyor (toplam ${n}).`,
  copyPath: "Yolu kopyala",
  copied: "Yol kopyalandı",
  copyFailed: "Kopyalanamadı",
  share: "Paylaş",
  fullScreen: "Tam ekran (Enter)",
  backToPanel: "Panele dön (Enter)",
  typeFilter: "Dosya türü",
  allTypes: "Tüm türler",
  sort: "Sıralama",
  sorting: { yeni: "En yeni", eski: "En eski", ad: "Ada göre", boyut: "Boyuta göre" },
  grid: "Izgara",
  liste: "Liste",
  panelSize: "Önizleme panelinin genişliği",
  kisayollar:
    "Oklar: gezin · Boşluk: hızlı önizleme · Enter: tam ekran · Shift/Ctrl+tık: seç · Delete: sil · Esc: kapat",
  del: "Sil",
  mark: "Seç",
  selectedCount: (n: number) => `${n} dosya seçildi`,
  selectAll: "Tümünü seç",
  clearSelection: "Seçimi temizle",
  deleteSelected: "Seçilenleri sil",
  deletable: (n: number, name: string) => (n === 1 ? `“${name}” silinecek` : `${n} dosya silinecek`),
  deleteDescription: "Geri Dönüşüm Kutusu'na taşınır; gerekirse oradan geri alınabilir.",
  giveUp: "Vazgeç",
  deleted: (n: number) =>
    n === 1 ? "Geri Dönüşüm Kutusu'na taşındı" : `${n} dosya Geri Dönüşüm Kutusu'na taşındı`,
  deleteFailed: "Silinemedi; dosyalar yerinde duruyor.",
  summaryLane: "Son 14 gün",
  modelOpenFailed: "3B model açılamadı.",
  modelHint: "Sürükle: döndür · Tekerlek: yakınlaştır · Çift tık: başa dön",
  openFailed: "Klasör açılamadı",
  noPreview: "Bu dosya türü için önizleme yok. İndirip açabilirsiniz.",
  select: "Önizlemek için bir dosya seçin.",
  loading: "Yükleniyor…",
  kapat: "Kapat",
  newDelivery: "Yeni teslim var",
  projeler: "Projeler",
  dosyaSayisi: (n: number) => `${n} dosya`,
  sonTeslim: (date: string) => `son ${date}`,
};

const referenceTextTr = {
  baslik: "Referanslar",
  upper: "Beğendiğiniz işler. Ekip yeni bir işe başlarken kalite çıtası olarak bunlara bakar.",
  tumu: "Tümü",
  sayi: (n: number) => `${n} referans`,
  filter: "Alana göre süz",
  emptyTitle: "Henüz referans yok",
  emptyHint:
    "Bir işi onayladığınızda ya da beğendiğinizi söylediğinizde ekip onu buraya ekler; kare, tarif ve sizin sözünüzle.",
  fieldEmpty: "Bu alanda referans yok.",
  noImage: "Görsel yok",
  medya: (n: number) => `${n} kare`,
  back: "Referanslar",
  neden: "Neden beğenildi",
  noReason: "Neden yazılmamış.",
  tarif: "Tarif",
  recipeMeta: "araç, ayar ve komutlar",
  noRecipe: "Tarif yazılmamış.",
  kaynak: "Kaynağı aç",
  klasor: "Klasör",
  ses: "Ses kaydı",
  notFound: "Referans bulunamadı",
  notFoundHint: "Klasör taşınmış ya da adı değişmiş olabilir.",
  del: "Sil",
  deleteLabel: (title: string) => `${title} referansını sil`,
  deleteQuestion: "Bu referans silinsin mi?",
  deleteDescription: "Klasörü Geri Dönüşüm Kutusu'na gider; birkaç saniye içinde geri alabilirsiniz.",
  giveUp: "Vazgeç",
  deleted: "Referans silindi",
  deleteFailed: "Referans silinemedi",
  undo: "Geri al",
  undone: "Referans geri alındı",
  undoFailed: "Geri alınamadı",
};

const roleShortNameTr: Record<RoleCode, string> = {
  director: "Direktör",
  coordinator: "Koordinatör",
  software_engineer: "Yazılım",
  research_analyst: "Ar-Ge",
  qa_engineer: "KG",
  electronics_engineer: "Elektronik",
  mechanical_engineer: "Mekanik",
  creative_designer: "Kreatif",
  document_manager: "Doküman",
  operations_assistant: "Asistan",
};

const roleStatusLabelTr: Record<RoleState, string> = {
  calisiyor: "Çalışıyor",
  bekliyor: "Bekliyor",
  bosta: "Hazır",
  erisilemez: "Erişilemez",
};

const decisionLabelTr: Record<string, string> = {
  bekliyor: "Bekliyor",
  onaylandi: "Onaylandı",
  revize: "Revize istendi",
  reddedildi: "Reddedildi",
};

/** Toplantı sayfası (2026-10-30): kullanıcıyı bekleyenler, projelerin bugünü, koordinatörlere mesaj. */
/** Toplantı > Güncellemeler: Anthropic yenilikleri ve Workspace önerileri (yalnız okunur). */
const updateTextsTr = {
  sekme: "Güncellemeler",
  kaynak: "Kaynak",
  suggestionTitle: "Bizde neyi daha iyi yaparız",
  ozellik: "Özellik",
  nerede: "Nerede",
  kazanc: "Kazanç",
  noSuggestion: "Mensyn için doğrudan bir öneri yok.",
  apply: "Uygulayalım mı?",
  approvalQuestion: "Koordinatöre iş olarak gönderilsin mi?",
  yes: "Evet",
  giveUp: "Vazgeç",
  sending: "Gönderiliyor…",
  istendi: "İstendi",
  requestedTime: (ne: string) => `Koordinatöre ${ne} gönderildi`,
  requestError: "Koordinatöre ulaşılamadı.",
  hepsi: "Tümü",
  filter: "Kaynağa göre süz",
  sonKontrol: (ne: string) =>
    `Son kontrol ${ne} · Günde bir kez bakılır; yenilik yoksa kayıt eklenmez.`,
  notCheckedYet:
    "Henüz kontrol yapılmadı · Günde bir kez bakılır; ilk kontrolde son 30 gün dolar.",
  unreachable: (k: string) => `Ulaşılamadı: ${k}`,
  emptyTitle: "Henüz kayıt yok",
  emptyDescription:
    "Anthropic'te yeni bir sürüm ya da özellik çıkınca kısa açıklaması ve önerisiyle burada görünür.",
};

/** Gündem (2026-11-24): Toplantı'nın dört sekmesinin yerini alan iki görünüm (Bugün | Geçmiş). */
const agendaTextsTr = {
  bugun: "Bugün",
  gecmis: "Geçmiş",
  odak: {
    etiket: "Odak",
    yok: "Belirgin bir odak yok",
    inference: "Son mesajlarınızdan ve ekibin işlerinden çıkarıldı.",
    duzeltme: "Siz seçtiniz.",
    noneDescription: "Son günlerde öne çıkan bir proje görünmüyor.",
    change: "Değiştir",
    liste: "Odak projesini seçin",
    noFocus: "Belirli bir odak yok",
    free: "Kendiliğinden bulsun",
    hata: "Odak kaydedilemedi. Tekrar deneyin.",
  },
  not: {
    bitti: "Bitti",
    doneDescription: "Bitti, bir daha gösterme",
    ertele: "Yarına ertele",
    closed: "Kapatıldı; bir daha gösterilmeyecek.",
    ertelendi: "Yarına ertelendi.",
    notSuggested: "Bu iş bir daha önerilmeyecek.",
    undo: "Geri al",
    hata: "Kaydedilemedi. Tekrar deneyin.",
  },
  ozet: {
    baslik: "Günün özeti",
    degisiklikYok: "Dünden beri değişen bir şey yok; özet aynı.",
    oneriler: "Yapılabilecekler",
    suggesting: "Bir daha önerme",
    bitenler: "Bitenler",
    noFinished: "Son özetten beri biten iş yok.",
    update: "Anthropic güncellemesi",
    hide: "Gösterme",
  },
  projeler: "Projelerde bugün",
  historyTypes: {
    ozetler: "Özetler",
    kararlar: "Kararlar",
    guncellemeler: "Güncellemeler",
    kapananlar: "Kapattıklarınız",
  },
  historySelection: "Geçmiş türü",
  noSummary: "Henüz kayıtlı özet yok.",
  kapanan: {
    aciklama:
      "Bitti dediğiniz, ertelediğiniz ya da önerilmesini istemediğiniz konular. Geri alırsanız yeniden gösterilir.",
    bos: "Kapattığınız bir konu yok.",
    kapandi: "Kapatıldı",
    ertelendi: (time: string) => `${time} tarihine ertelendi`,
    undo: "Geri al",
  },
  arsiv: "Biten görevlerin arşivi",
};

const meetingTextsTr = {
  baslik: "Gündem",
  aciklama: "Odağınız, sizi bekleyenler ve günün özeti.",
  tabPending: "Bekleyenler",
  bekleyenler: "Sizi bekleyenler",
  reminders: "Hatırlatmalar",
  emptyTitle: "Sizi bekleyen bir şey yok",
  emptyDescription: "Yeni bir soru, izin ya da onay gelince burada görünür ve bildirim gelir.",
  /** Ne zamandan beri bekliyor: "az önce", "12 dakikadır", "3 saattir", "2 gündür". */
  bekleme: (ms: number) => {
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 1) return "az önce geldi";
    if (minutes < 60) return `${minutes} dakikadır bekliyor`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} saattir bekliyor`;
    return `${Math.floor(hours / 24)} gündür bekliyor`;
  },
  tur: {
    izin: "İzin istiyor",
    anket: "Soru soruyor",
    "ekran-anket": "Soru soruyor",
    soru: "Cevabınızı bekliyor",
    "koordinator-anket": "Soru soruyor",
    "koordinator-izin": "İzin istiyor",
    "onay-karti": "Onay bekliyor",
  } as Record<string, string>,
  allow: "İzin ver",
  allowAlways: "İzin ver, bir daha sorma",
  allowSession: "İzin ver, bu oturumda hep",
  allowAuto: "İzin ver, otomatik moda geç",
  reddet: "Reddet",
  promptReading: "İstem terminalden okunuyor…",
  goToTerminal: "Terminale git",
  ayrinti: "Ayrıntı",
  sekmeler: "Gündem görünümleri",
  decisionsDescription: "Ekibin sunduğu işler: kararınızdan sonra süren ve sonuçlanan kartlar.",
  suren: "Sürüyor",
  lastDecisions: "Son kararlar",
  noDecision: "Henüz karar yok",
  noDecisionHint: "Bir onay kartına karar verdiğinizde burada görünür.",
  cardNotFound: (no: string) => `#${no} numaralı kart bulunamadı.`,
  yourAnswer: "Cevabınızı yazın",
  gonder: "Gönder",
  sending: "Gönderiliyor…",
  sent: "Gönderildi, oturum işliyor…",
  showAll: "Tamamını göster",
  shorten: "Kısalt",
  hata: "Gönderilemedi",
  noLongerWaiting: "Bu istek artık beklemiyor.",
  projeler: "Projeler · bugün",
  bitti: "Bitti",
  suruyor: "Sürüyor",
  acik: "Açık",
  commit: (n: number) => `bugün ${n} commit`,
  noMovement: "Bugün hareket olmayanlar",
  projectEmpty: "Bugün kayıt yok.",
  onlyCommit: "Ekip kaydı yok; değişiklikler ana dala girdi.",
  durum: { calisiyor: "çalışıyor", bekliyor: "sizi bekliyor", bosta: "boşta" } as Record<
    string,
    string
  >,
  mesaj: "Koordinatöre yaz",
  messagePlace: (target: string) => `${target} koordinatörüne yazın…`,
  messagePlaceAll: "Bütün koordinatörlere yazın…",
  hepsi: "Hepsi",
  genel: "Genel",
  gone: (n: number, total: number) =>
    total > 1 ? `${n}/${total} koordinatöre gitti.` : "Koordinatöre gitti.",
  allDescription: "Genel oturum ve son 24 saatte konuşulan projeler",
  /** Masaüstü bildirimi: ne beklendiği türe göre; özet yoksa yalnız kim (answer-notification.tsx). */
  notification: {
    izin: (who: string, summary: string | null) =>
      summary ? `${who} izin istiyor: ${summary}` : `${who} izin bekliyor`,
    soru: (who: string, summary: string | null) =>
      summary ? `${who} soruyor: ${summary}` : `${who} cevabınızı bekliyor`,
    onay: (who: string, summary: string | null) =>
      summary ? `${who} onayınızı bekliyor: ${summary}` : `${who} onayınızı bekliyor`,
  },
  badge: (n: number) => `${n} bekleyen`,
  review: "Cevapları gözden geçirin",
  sendAnswers: "Cevapları gönder",
  skip: "Atla",
  questionOrder: (i: number, n: number) => `Soru ${i}/${n}`,
};

/** Yapılacaklar panosu (2026-11-14). */
const todoTextTr = {
  /** Projesiz kartların etiketi (Yapılacaklar panosu). */
  personal: "Kişisel",
  baslik: "Yapılacaklar",
  aciklama: "Neyden devam edeceğiniz, neyin beklediği, ne kaldığı.",
  sutun: {
    yapilacak: "Yapılacak",
    suruyor: "Sürüyor",
    bekliyor: "Bekliyor",
    yapildi: "Yapıldı",
  },
  columnDescription: {
    yapilacak: "Sırada bekleyen işler",
    suruyor: "Şu an üzerinde olduklarınız",
    bekliyor: "Başkasından cevap ya da dış süreç",
    yapildi: "Son 7 günde bitenler",
  },
  filter: "Görünüm",
  tumu: "Tümü",
  thisWeek: "Bu hafta",
  thisWeekHint: "Tarihi bu hafta ya da geçmiş işler ve bu hafta bitenler",
  addPlace: "İş ekle…",
  addHint: "Enter ile ekle",
  add: "Ekle",
  noLabel: "Etiket yok",
  noDate: "Tarih yok",
  tarih: "Tarih",
  etiket: "Proje etiketi",
  notePlace: "Kısa not (isteğe bağlı)",
  titleLabel: "Başlık",
  save: "Kaydet",
  giveUp: "Vazgeç",
  del: "Sil",
  deleteApproval: "Silinsin mi?",
  yesDelete: "Evet, sil",
  tasi: "Sütun",
  markDone: (b: string) => `"${b}" yapıldı olarak işaretle`,
  undo: (b: string) => `"${b}" yapılmadı olarak geri al`,
  duzenle: (b: string) => `"${b}" kartını düzenle`,
  emptyColumn: "Kart yok",
  emptyWeek: "Bu hafta için kart yok",
  release: "Buraya bırakın",
  olds: (n: number) => `Eskiler (${n})`,
  hideOld: "Eskileri gizle",
  bugun: "Bugün",
  tomorrow: "Yarın",
  dun: "Dün",
  delayed: "Gecikti",
  saveFailed: "Değişiklik kaydedilemedi; pano yenilendi.",
  moved: (b: string, s: string) => `${b}, ${s} sütununa taşındı.`,
  dragHint: "Sürükleyerek taşıyın; telefonda basılı tutun.",
  columns: "Pano sütunları",
};

/** Telefon uygulaması: ana ekrana ekleme ve bildirim daveti, bağlantı şeridi (mobile-strips.tsx). */
const phoneTextsTr = {
  addTitle: "Uygulama olarak kullanın",
  addDescription:
    "Safari'de Paylaş düğmesine, sonra “Ana Ekrana Ekle”ye dokunun. Tam ekran açılır ve bildirim gelir.",
  notificationTitle: "Bildirimleri açın",
  notificationDescription: "Onay bekleyen işler ve sonuçlar telefona bildirim olarak gelsin.",
  openNotification: "Aç",
  notificationOpening: "Açılıyor…",
  notificationBlocked:
    "Bildirim izni kapalı. iPhone Ayarlar › Bildirimler › Mensyn'den açabilirsiniz.",
  notificationError: "Bildirim açılamadı. Bağlantıyı kontrol edip yeniden deneyin.",
  kapat: "Kapat",
  noConnection: "Bağlantı yok. Gelince kaldığı yerden devam eder.",
};

/** Sohbet kutusundaki dikte (konuşmayı yazıya çevirme; components/dictation). */
const dictationTextsTr = {
  button: "Sesle yaz",
  ipucu: "Sesle yaz · tıklayın ya da Ctrl+Shift+Boşluk'u basılı tutun",
  finish: "Kaydı bitir (Esc)",
  converting: "Yazıya çevriliyor…",
  noPermission: "Mikrofon izni verilmedi; ayarlardan mikrofona izin verin.",
  noMicrophone: "Mikrofon bulunamadı.",
  microphoneBusy: "Mikrofon başka bir uygulamada kullanılıyor.",
  unsafe: "Bu adreste mikrofon kullanılamıyor; https adresinden açın.",
  noService: "Yazıya çevirme servisi kullanılamıyor.",
  creditExhausted: "Yazıya çevirme kredisi bitti.",
  unreachable: "Yazıya çevirme servisine ulaşılamadı.",
  notUnderstood: "Ses anlaşılamadı; yeniden deneyin.",
};

/** Gündem komuta merkezi (2026-12-03, #129): gelen kutusu, projeler, ekip. */
const commandCenterTextsTr = {
  baslik: "Gündem",
  gecmis: "Geçmiş",
  gelen: "Gelen kutusu",
  sekme: { tumu: "Tümü", karar: "Karar", bilgi: "Bilgi" },
  bos: "Her şey yolunda",
  emptyTab: "Bu sekmede bir şey yok",
  ipucu: { browse: "gez", onayla: "onayla", ertele: "ertele", kapat: "kapat" },
  eylem: {
    onayla: "Onayla",
    duzelt: "Düzelt",
    ertele: "Ertele",
    kapat: "Kapat",
    ac: "Aç",
  },
  actionError: "İşlem yapılamadı. Yeniden deneyin.",
  resultLoading: "Sonuç kartı yükleniyor…",
  resultError: "Sonuç kartı açılamadı.",
  projeler: "Projeler",
  projectsSub: "Yol haritası ilerlemesi",
  interval: { 28: "Son 4 hafta", 56: "Son 8 hafta", 84: "Son 12 hafta" } as Record<number, string>,
  intervalLabel: "Grafik aralığı",
  chartEmpty: "Henüz yol haritası olan proje yok",
  todayLabel: "Bugün",
  kart: { asama: "Aşama", ilerleme: "İlerleme", madde: "madde" },
  onay: {
    dosya: (n: number) => `${n} dosya`,
    teslim: (name: string) => `${name} teslim etti`,
    devami: "devamı",
    dahaAz: "daha az",
    ayrinti: "Ayrıntı",
    reddet: "Reddet",
    gonder: "Gönder",
    vazgec: "Vazgeç",
    panel: "Onay kartı",
    kapat: "Kapat",
    canliOnizleme: "Canlı önizleme",
    gorselSayisi: (n: number) => `${n} görsel`,
  },
  sutun: {
    proje: "Proje",
    asama: "Şu anki aşama",
    durum: "Durum",
    ilerleme: "İlerleme",
    ekip: "Ekip",
    hareket: "Hareket",
  },
  durum: {
    takildi: "Takıldı",
    karar: "Karar bekliyor",
    yolunda: "Yolunda",
    baslamadi: "Başlamadı",
    yok: "—",
  } as Record<string, string>,
  noMap: "Yol haritası yok",
  drag: "Sırayı değiştirmek için sürükleyin",
  orderError: "Sıra kaydedilemedi.",
  ekip: "Ekip",
  wholeTeam: "Tümü",
  teamStatus: {
    calisiyor: "çalışıyor",
    waiting: "bekliyor",
    bekliyor: "sizi bekliyor",
    bosta: "boşta",
    hata: "takıldı",
    kapali: "kapalı",
  } as Record<string, string>,
  sonTeslim: (duration: string) => `Son iş ${duration} önce teslim edildi`,
  noIs: "İş yok",
  todayTimeline: "Bugün",
  legend: { ran: "çalıştı", waited: "bekledi", hata: "durdu" },
  plan: "Plan kullanımı",
  oturum: "5 saatlik pencere",
  sessionShort: "5 saatlik",
  hafta: "Haftalık",
} as const;

// Dile göre yönlenen nesneler (lib/dil.ts). Türkçe şekil İngilizce dosyanın türünü belirler.
export const texts = withLanguage(textsTr, en.texts);
export const statusLabel = withLanguage(statusLabelTr, en.statusLabel);
export const fastPathReasonLabel = withLanguage(fastPathReasonLabelTr, en.fastPathReasonLabel);
export const sizeLabel = withLanguage(sizeLabelTr, en.sizeLabel);
export const queueText = withLanguage(queueTextTr, en.queueText);
export const deliveryText = withLanguage(deliveryTextTr, en.deliveryText);
export const referenceText = withLanguage(referenceTextTr, en.referenceText);
export const roleShortName = withLanguage(roleShortNameTr, en.roleShortName);
export const roleStatusLabel = withLanguage(roleStatusLabelTr, en.roleStatusLabel);
export const decisionLabel = withLanguage(decisionLabelTr, en.decisionLabel);
export const updateTexts = withLanguage(updateTextsTr, en.updateTexts);
export const agendaTexts = withLanguage(agendaTextsTr, en.agendaTexts);
export const meetingTexts = withLanguage(meetingTextsTr, en.meetingTexts);
export const todoText = withLanguage(todoTextTr, en.todoText);
export const phoneTexts = withLanguage(phoneTextsTr, en.phoneTexts);
export const dictationTexts = withLanguage(dictationTextsTr, en.dictationTexts);
export const commandCenterTexts = withLanguage(commandCenterTextsTr, en.commandCenterTexts);

/** Türkçe metin nesnelerinin şekli (metinler-en.ts bu şekle uyar). */
export interface TurkishTexts {
  texts: typeof textsTr;
  statusLabel: typeof statusLabelTr;
  fastPathReasonLabel: typeof fastPathReasonLabelTr;
  sizeLabel: typeof sizeLabelTr;
  queueText: typeof queueTextTr;
  deliveryText: typeof deliveryTextTr;
  referenceText: typeof referenceTextTr;
  roleShortName: typeof roleShortNameTr;
  roleStatusLabel: typeof roleStatusLabelTr;
  decisionLabel: typeof decisionLabelTr;
  updateTexts: typeof updateTextsTr;
  agendaTexts: typeof agendaTextsTr;
  meetingTexts: typeof meetingTextsTr;
  todoText: typeof todoTextTr;
  phoneTexts: typeof phoneTextsTr;
  dictationTexts: typeof dictationTextsTr;
  commandCenterTexts: typeof commandCenterTextsTr;
}
