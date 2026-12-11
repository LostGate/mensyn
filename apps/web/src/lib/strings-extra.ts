// Bileşenlerdeki arayüz metinleri (metinler.ts'e sığmayan, bileşen klasörlerine özgü olanlar).
// Bu dosya Türkçe; İngilizcesi aynı şekilde metinler-ek-en.ts'te. Dışa verilen nesneler o anki
// dile yönlenir (lib/dil.ts `dilli`); modül düzeyinde alt nesne saklamayın.
import { withLanguage, number } from "./language";
import * as en from "./strings-extra-en";

const subscriptionTextTr = {
  fee: (v: string, c: string) => `${v} ${c}`,
  saveFailed: "Kaydedilemedi",
  namePlaceholder: "Ad (ör. Claude Max 5x)",
  feePlaceholder: "Ücret",
  monthly: "Aylık",
  yearly: "Yıllık",
  refreshDay: "Yenileme günü",
  save: "Kaydet",
  giveUp: "Vazgeç",
  makePassive: "Pasif yap",
  refresh: (day: string | null) => `Yenileme ${day}`,
  noRefresh: "Yenileme günü girilmedi",
  passive: "Pasif",
  year: "/yıl",
  ay: "/ay",
  add: "Abonelik ekle",
};

const backgroundExtraTextTr = {
  seconds: (n: number | string) => `${n} sn`,
  token: (n: number) => `${number(n)} token`,
  dk: (n: number) => `${n} dk`,
  hours: (n: number) => `${n} sa`,
  minutesSeconds: (minutes: number, seconds: number) => `${minutes} dk ${seconds} sn`,
  hoursMinutes: (hours: number, minutes: number) => `${hours} sa ${minutes} dk`,
  /** İyelik: "Deniz'in"; kullanıcının kendisi için "Senin". */
  possessive: (name: string, you: boolean) => {
    if (you) return "Senin";
    const vowel = [...name.toLowerCase()].reverse().find((c) => "aeıioöuü".includes(c)) ?? "e";
    const extra =
      { a: "ın", ı: "ın", e: "in", i: "in", o: "un", u: "un", ö: "ün", ü: "ün" }[vowel] ?? "in";
    const lastVowel = "aeıioöuü".includes(name.slice(-1).toLowerCase());
    return `${name}'${lastVowel ? "n" : ""}${extra}`;
  },
};

const teamExtraTextTr = {
  idleJustNow: "az önce boşa düştü",
  idleMinutes: (n: number) => `${n} dk boşta`,
  idleHours: (n: number) => `${n} sa boşta`,
  idleDay: (n: number) => `${n} gün boşta`,
  terminalClosed: "Terminal kapalı",
  closeEsc: "Kapat (Esc)",
  sonIs: "Son iş: ",
  /** Boştaki kartta teslim edilmemiş açık görevin başlığından önce. */
  openTaskPrefix: "Açık görev: ",
  /** Açık görevin küçük satırı: "#244 · 0/5 adım · teslim yok". */
  openTaskLine: (no: number, done?: number, total?: number) =>
    [`#${no}`, total ? `${done ?? 0}/${total} adım` : "", "teslim yok"].filter(Boolean).join(" · "),
  taskWaiting: "İş bekliyor",
  contextNotMeasured: "Bağlam ölçülmedi",
  baglamToken: (k: string) => `Bağlam ${k} token; dökümü aç`,
  contextNotMeasuredYet: "Bağlam henüz ölçülmedi",
  baglamDokumu: "Bağlam dökümü",
  showSteps: "Adımları göster",
  stepTotal: (n: number) => `/${n} adım`,
  typeDuration: "Bu turdaki çalışma süresi",
  lastMeasurement: (hour: string) => `son ölçüm ${hour}`,
  currentActivity: "Şu an",
  contextUsed: (p: string) => `${p} kullanıldı`,
  contextUsedUnknown: "Kullanım",
  liveShort: "canlı",
  contextMeasuring: "Ölçülüyor…",
  contextMeasureWhenIdle: "Çalışan boşalınca ölçülecek",
  contextEstimated: "tahmini",
  contextEstimatedHint: "Mesajlar canlı toplamdan; diğer kategoriler son /context ölçümünden.",
  autoCompactAt: "Otomatik özetleme",
  autoCompactAuto: "Otomatik",
  autoCompactHint: "Bağlam bu sınıra gelince Claude eski mesajları özetler.",
  /** Claude Code kategori ve bölüm adları; bilinmeyen ad olduğu gibi. */
  contextCategory: (name: string): string => {
    const deferred = /\s*\(deferred\)$/i;
    const base = name.replace(deferred, "");
    const tr: Record<string, string> = {
      Messages: "Mesajlar",
      "MCP tools": "MCP araçları",
      "System tools": "Sistem araçları",
      Skills: "Beceriler",
      "System prompt": "Sistem istemi",
      "Memory files": "Hafıza dosyaları",
      "MCP server instructions": "MCP sunucu talimatları",
      "Custom agents": "Özel ajanlar",
      Agents: "Ajanlar",
      "Autocompact buffer": "Özetleme payı",
      "Free space": "Boş alan",
    };
    const t = tr[base] ?? base;
    return deferred.test(name) ? `${t} (ertelenmiş)` : t;
  },
  ekip: "Ekip",
  teamTerminals: "Ekip terminalleri",
  kapat: "Kapat",
  approvalWaiting: "Onayınızı bekliyor",
  cevapBekliyor: "Cevabınızı bekliyor",
  openTerminal: "Terminali aç",
  sonuc: {
    izin: "İzin verildi",
    cevap: "Cevap gönderildi",
  },
  review: "Cevapları gözden geçirip gönderin",
  ayrinti: "Ayrıntı",
  multiSelection: "Birden çok seçilebilir",
  devam: "Devam",
  openInTerminal: "Terminalde aç",
  reply: "Yanıtla",
  gonderilemedi: (error: string) => `Gönderilemedi: ${error}`,
  sendFailedRetry: "Gönderilemedi; tekrar deneyin.",
  server: (code: number) => `Sunucu ${code}`,
  yourAnswer: "Cevabınız",
  writeYourAnswer: "Cevabınızı yazın",
  gonder: "Gönder",
  sendEnter: "Gönder (Enter)",
  correctionNote: "Düzeltme notu",
  answerWaitingSmall: "cevabınızı bekliyor",
  approvalWaitingSmall: "onay bekliyor",
  yeni: "Yeni",
  newConversationMobile: (name: string) => `${name} için yeni konuşma başlatılsın mı?`,
  openKeyboard: "Klavyeyi aç",
  openNamedTerminal: (name: string) => `${name} terminalini aç`,
  shrinkEsc: " — Küçült (Esc)",
  expand: "Büyüt",
  leaving: "Çıkıyor",
  leavingHint: "Ekipten çıkıyor: elindeki işi bitirince terminali kapanır.",
  newConversation: "Yeni konuşma başlat",
  newConversationApproval: (name: string) =>
    `${name} için yeni konuşma başlatılsın mı? Mevcut bağlam kapanır.`,
  noConnection: "Bağlantı yok",
  toOpen: "Açmak için tıklayın",
  adimlar: "Adımlar",
  baglam: "Bağlam",
  helperHint: (n: number, f: number) => {
    const fable = f > 1 ? `${f} Fable` : "Fable";
    return `${[n ? `${n} yardımcı ajan` : "", f ? `${fable} yardımcısı` : ""]
      .filter(Boolean)
      .join(" ve ")} arka planda çalışıyor`;
  },
  yardimci: (n: number) => (n > 0 ? " yardımcı" : ""),
  calisiyor: " çalışıyor",
  // Çalışan penceresi (karttan büyüyen pencere: solda bilgiler, sağda terminal)
  windowCurrentTask: "Şimdiki iş",
  windowLastTask: "Son iş",
  /** Boştaki üyenin teslim edilmemiş açık görevi (tur bitti, görev açık). */
  windowOpenTask: "Açık görev",
  windowBranch: "Dal",
  windowBackground: "Arkadaki işleri",
  windowLastActivity: "Son etkinlik",
  windowModel: "Model",
  windowSize: (k: string) => `${k} pencere`,
  windowNow: "şimdi",
  windowAgo: (d: string) => `${d} önce`,
  windowAhead: (n: number) => `${n} commit ileride`,
  windowDirty: (n: number) => `${n} değişik dosya`,
  windowClean: "temiz",
  windowSteps: (done: number, total: number) => `${done}/${total} adım`,
  windowQueued: "sırada",
  windowDetails: "Ayrıntılar",
  windowHideDetails: "Gizle",
  windowNewConversation: "Yeni konuşma",
  windowTerminal: (name: string) => `${name} · terminal`,
};

const shellExtraTextTr = {
  menuWidth: "Menü genişliği",
  chatWidth: "Sohbet genişliği",
  drag: "Sürükleyin · çift tık: varsayılan",
  desktop: "Masaüstü",
  browser: "Tarayıcı",
  openNotifications: "Bildirimleri aç",
  iptal: "İptal",
  completed: "Tamamlandı",
  devam: (ne: string) => `Devam: ${ne}`,
  onceki: "Önceki",
  sonraki: "Sonraki",
  previousQuestion: "Önceki soru",
  sessionContextFull: (y: string) => `Oturum bağlamı ${y} dolu`,
  sessionContext: (k: string) => `Oturum bağlamı: ${k}`,
  nextQuestion: "Sonraki soru",
};

const commandCenterExtraTextTr = {
  simdi: "şimdi",
  dk: (n: number) => `${n} dk`,
  hours: (n: number) => `${n} sa`,
  gun: (n: number) => `${n} g`,
  hoursMinutes: (hours: number, minutes: number) => `${hours} sa ${minutes} dk`,
  basladi: "başladı",
  bitti: "bitti",
};

const coordinatorExtraTextTr = {
  actions: {
    Bash: "Komut çalıştırıyor…",
    PowerShell: "Komut çalıştırıyor…",
    Read: "Dosya okuyor…",
    Write: "Dosya yazıyor…",
    Edit: "Dosya düzenliyor…",
    Glob: "Dosya arıyor…",
    Grep: "Dosyalarda arıyor…",
    WebSearch: "Web'de arıyor…",
    WebFetch: "Sayfa okuyor…",
    SendMessage: "Ekibe yazıyor…",
    ListAgents: "Ekibe bakıyor…",
    Agent: "Alt görev başlatıyor…",
    ToolSearch: "Araç hazırlıyor…",
    AskUserQuestion: "Soru hazırlıyor…",
    TaskCreate: "Yapılacakları yazıyor…",
    TaskUpdate: "Yapılacakları güncelliyor…",
    TodoWrite: "Yapılacakları güncelliyor…",
  } as Record<string, string>,
  memoryFull: (percent: string) => `Sohbet hafızası ${percent} dolu`,
  wantsPermission: (tool: string) => `${tool} kullanmak için izin istiyor`,
  cannotConnect: "Koordinatöre bağlanılamıyor; yeniden deneniyor…",
  connecting: "Bağlanıyor…",
  fakeWord: "Robot kolun durumunu kısaca özetler misin?",
  fakeAnswer:
    "Kıskaç modeli bitti ve montaj kontrolü temiz. BOM'da iki parça stokta yok; Çalışan 6 tedarikçi araştırıyor.",
};

const voiceTextTr = {
  durum: {
    hazirlaniyor: "Hazırlanıyor",
    dinliyor: "Dinliyorum",
    yaziya: "Anlıyorum",
    dusunuyor: "Düşünüyor",
    konusuyor: "Konuşuyor",
  } as Record<string, string>,
  kapat: "Kapat",
  closeEsc: "Kapat (Esc)",
  closeSubtitle: "Altyazıyı kapat",
  openSubtitle: "Altyazıyı aç",
  shrink: "Küçült",
  buyut: "Büyüt",
  speechMode: "Konuşma modu",
  closeSpeechMode: "Konuşma modunu kapat",
  closeSpeechModeEsc: "Konuşma modunu kapat (Esc)",
  speechModeShortcut: "Konuşma modu (Ctrl+Shift+Boşluk)",
  closeKbd: "kapat",
  toggleKbd: "aç / kapat",
  openKbd: "aç",
  kbdGap: "Ctrl Shift Boşluk",
  whileBehind: "Mensyn arkadayken de çalışır",
  creditDetail: (remaining: string, limit: string) => `Ses kredisi ${remaining} / ${limit}`,
  firstVoice: (ms: number) => `İlk ses ${ms} ms`,
  creditDecreased: (remaining: string) => `Ses kredisi azaldı: ${remaining}`,
  sesliMod: "Sesli mod",
  closeVoiceModeEsc: "Sesli modu kapat (Esc)",
  backToChat: "Sohbete dön",
  ayarlar: "Ses ayarları",
  diagnoseMode: "Tanı modu",
  diagnoseDescription:
    "Yazıya dökme hatalarını incelemek için sözlerimin sesini ve metnini bu bilgisayarda kaydet (en fazla 20 tur, 24 saatte silinir). Sonraki sesli modda başlar.",
  durationMinutes: (n: number) => `${n} dk`,
  durationSeconds: (n: number) => `${n} sn`,
  deviceTone: "Cihaz tonu",
  deviceToneDescription: "(filtre, hafif yankı)",
  voiceLevel: "Ses seviyesi",
  closingDuration: "Konuşma olmazsa kapan",
  closingDurationLabel: "Konuşma olmazsa kapanma süresi",
  afterAnswer: "Cevaptan sonra dinleme",
  afterAnswerLabel: "Cevaptan sonra her sözün cevaplandığı süre",
  afterAnswerNote: "Sonrasında yalnız açıkça hitap edilen söz cevaplanır.",
  introduction: {
    sentences: [
      "Merhaba, bugün ekipte neler var, bir özet geçer misin?",
      "Elektronik kartın şematiğini kontrol edip bana kısa bir rapor hazırla.",
      "Yazılım tarafında bekleyen işleri sırala, önce acil olanları göster.",
      "Mekanik montajda vida delikleri üç milimetre kaymış olabilir.",
      "Yarın sabah dokuzda toplantı var, hatırlatma kurar mısın?",
      "Tamamdır, teşekkür ederim; şimdilik bu kadar, görüşürüz.",
    ],
    modelError: (e: string) => `Model yüklenemedi: ${e}`,
    microphoneError: (e: string) => `Mikrofon açılamadı: ${e}`,
    voiceError: (e: string) => `Ses işlenemedi: ${e}`,
    shortSilent: "Çok kısa ya da sessiz; cümleyi yeniden okuyun.",
    baslik: "Sesimi tanıt",
    isleniyor: "İşleniyor…",
    iFinished: "Bitirdim",
    startReading: "Okumaya başla",
    giveUp: "Vazgeç",
    onlyMyVoice: "Yalnızca sesime tepki ver",
    onlyMyVoiceSaved:
      "Müzik, video ya da başka birinin sesi koordinatöre gitmez. Sesin bu cihazda işlenir.",
    onlyMyVoiceUnsaved:
      "Önce sesini tanıt: 6 kısa cümle okursun, ses izi yalnızca bu cihazda saklanır.",
    esik: "Ses eşiği (yüksek = daha seçici)",
    thresholdLabel: "Ses eşiği",
    lastSimilarity: (n: string) => `Son söz benzerliği ${n}`,
    closeFirst: "Önce konuşma modunu kapatın",
    reintroduce: "Yeniden tanıt",
    del: "Sil",
  },
  hata: {
    noService: "Ses servisi yapılandırılmamış (ELEVENLABS_API_KEY yok).",
    verifyModel: (e: string) =>
      `Ses doğrulama modeli yüklenemedi; tüm sesler kabul ediliyor. (${e})`,
    connectionLost: "Koordinatör bağlantısı koptu; yazılı sohbete dönüldü.",
    noPermission: "Mikrofon izni verilmedi.",
    noMicrophone: "Mikrofon bulunamadı.",
    openFailed: (e: string) => `Konuşma modu açılamadı: ${e}`,
  },
};

const chatExtraTextTr = {
  verb: {
    oku: ["Okudu", "Okuyor"],
    yaz: ["Yazdı", "Yazıyor"],
    duzenle: ["Düzenledi", "Düzenliyor"],
    ara: ["Aradı", "Arıyor"],
    "web-ara": ["Web'de aradı", "Web'de arıyor"],
    "web-oku": ["Sayfayı okudu", "Sayfayı okuyor"],
    komut: ["Çalıştırdı", "Çalıştırıyor"],
    mesaj: ["Ekibe yazdı", "Ekibe yazıyor"],
    gorev: ["Alt görev verdi", "Alt görevi yürütüyor"],
    beceri: ["Beceri kullandı", "Beceri kullanıyor"],
    dusun: ["Düşündü", "Düşünüyor"],
    diger: ["Kullandı", "Kullanıyor"],
  } as Record<string, [string, string]>,
  saniye: (n: number) => `${n} sn`,
  ozet: {
    edited: (n: number) => `${n} dosya düzenledi`,
    read: (n: number) => `${n} dosya okudu`,
    komut: (n: number) => `${n} komut çalıştırdı`,
    arama: (n: number) => `${n} arama yaptı`,
    webSearched: "web'de aradı",
    sayfa: (n: number) => `${n} sayfa okudu`,
    teamWrote: "ekibe yazdı",
    subTask: (n: number) => `${n} alt görev verdi`,
    beceri: "beceri kullandı",
    arac: (n: number) => `${n} araç kullandı`,
    failed: (n: number) => `${n} başarısız`,
    thought: "Düşündü",
    /** Özetin ilk harfi büyütülür. */
    buyuk: (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1),
  },
  lineMore: (n: number) => `${n} satır daha · panelde aç`,
  cikti: "Çıktı",
  sonuc: "Sonuç",
  failed: "Başarısız",
  stepOrdinal: (n: number) => `· ${n}. adım`,
  loadFailed: "Yüklenemedi",
  loading: (name: string) => `${name} yükleniyor`,
  removeName: (name: string) => `Kaldır: ${name}`,
  remove: "Kaldır",
  imageName: "görsel.png",
  toplanti: {
    gunluk: "Günlük durum",
    haftalik: "Haftalık özet",
    anlik: "Anlık toplantı",
  } as Record<string, string>,
  teamType: { ara: "ara sonuç", diger: "not", teslim: "bitti", soru: "soru" } as Record<
    string,
    string
  >,
  teamUpdate: (n: number) => `Ekipten ${n} güncelleme`,
  finishedTask: "işi bitirdi",
  asking: "soruyor",
  capitalize: (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1),
  satir: (n: number) => `${n} satır`,
  lineLabel: (n: number) => `· ${n} satır`,
  narrow: "Daralt",
  widen: "Genişlet",
  inPanel: "Panelde aç",
  tablo: "Tablo",
  noPanelType: "Bu dosya türü panelde gösterilemiyor; indirip açabilirsiniz.",
  loadingPanel: "Yükleniyor…",
  readFailed: "Dosya okunamadı.",
  fileEmpty: "Dosya boş.",
  onizleme: "Önizleme",
  kaynak: "Kaynak",
  copy: "Kopyala",
  copied: "Kopyalandı",
  indir: "İndir",
  closePanel: "Paneli kapat",
  closeEsc: "Kapat (Esc)",
};

const dateExtraTextTr = {
  months: [
    "Ocak",
    "Şubat",
    "Mart",
    "Nisan",
    "Mayıs",
    "Haziran",
    "Temmuz",
    "Ağustos",
    "Eylül",
    "Ekim",
    "Kasım",
    "Aralık",
  ],
  gunler: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"],
  weekDays: ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"],
  /** "16 Kasım Pazartesi" */
  dayMonth: (day: number, month: string, weekDay: string) => `${day} ${month} ${weekDay}`,
  /** Takvimdeki gün etiketi: "16 Kasım 2026" */
  fullDate: (day: number, month: string, year: string) => `${day} ${month} ${year}`,
  /** Giriş kutusundaki görünen biçim ve ayrıştırma sırası: gün.ay.yıl */
  display: (g: string, a: string, y: string) => `${g}.${a}.${y}`,
  displayOrder: "gay" as string,
  placeholder: "gg.aa.yyyy",
  openCalendar: "Takvimi aç",
  calendar: "Takvim",
  previousMonth: "Önceki ay",
  nextMonth: "Sonraki ay",
  bugun: "Bugün",
  clear: "Temizle",
};

const deliveryExtraTextTr = {
  arsiv: {
    arsiv: "Arşiv",
    current: "Güncel",
    inArchive: "Arşivde",
    archiveDescription:
      "14 günden uzun süredir değişmeyen teslimler burada durur; 1 yıl sonra Geri Dönüşüm Kutusu'na gider.",
    archiveEmpty: "Arşiv boş.",
    restore: "Geri getir",
    geriGetirildi: "Eski yerine geri getirildi",
    restoreFailed: "Geri getirilemedi",
    sakla: "Sakla",
    hiding: "Saklanıyor",
    keepHint: "Saklanan dosya arşive taşınmaz",
    archiveRemaining: (g: number) =>
      g > 0 ? `${g} gün sonra arşive taşınır` : "Bu gece arşive taşınır",
    arsivlendi: (z: string) => `${z} tarihinde arşive taşındı`,
    immovable: "Arşive taşınmaz",
    copy: (n: number) => `Aynı dosya ${n} yerde daha`,
    dosyaSayisi: (n: number) => `${n} dosya`,
    klasor: "Klasör",
    allDeliveries: "Tüm teslimler",
    back: "Geri",
  },
  indir: "İndir",
  downloadName: (name: string) => `${name} indir`,
  grup: {
    bugun: "Bugün",
    dun: "Dün",
    hafta: "Bu hafta",
    ay: "Bu ay",
    eski: "Daha eski",
  } as Record<string, string>,
  tur: {
    pdf: "PDF",
    gorsel: "Görsel",
    video: "Video",
    sunum: "Sunum",
    tablo: "Tablo",
    belge: "Belge",
    metin: "Metin",
    cad: "3B / CAD",
    arsiv: "Arşiv",
    program: "Program",
    kod: "Kod",
    dosya: "Dosya",
  },
  ozet: {
    sayfa: (n: number) => `${number(n)} sayfa`,
    kelime: (n: number) => `${number(n)} kelime`,
    slayt: (n: number) => `${number(n)} slayt`,
    dosya: (n: number) => `${number(n)} dosya`,
    hucre: (n: number) => `${number(n)} hücre`,
    dahaFazla: (n: number, unit: "dosya" | "slayt" | "hucre") =>
      `ve ${number(n)} ${{ dosya: "dosya", slayt: "slayt", hucre: "hücre" }[unit]} daha`,
    codeText: (code: number, text: number) => `${number(code)} kod, ${number(text)} metin`,
    tur: {
      docx: "Word belgesi",
      pptx: "Sunum",
      xlsx: "Çalışma kitabı",
      zip: "Arşiv",
      ipynb: "Not defteri",
    },
    pageTitle: "Sayfa",
    intervalTitle: "Aralık",
  },
};

const faceTextTr = {
  durum: {
    bosta: "Boşta",
    dusunuyor: "Düşünüyor",
    okuyor: "Dosya okuyor",
    web: "Web'de arıyor",
    duzenliyor: "Düzenliyor",
    komut: "Komut çalıştırıyor",
    test: "Test çalıştırıyor",
    belge: "Belge hazırlıyor",
    render: "Render alıyor",
    gorsel: "Görsel üretiyor",
    mesaj: "Mesaj gönderiyor",
    yardimci: "Yardımcıları bekliyor",
    waiting: "Bekliyor",
    onay: "Onay bekliyor",
    cevap: "Cevabınızı bekliyor",
    hata: "Hata",
    yenileniyor: "Terminal yenileniyor",
    bitti: "Bitti",
    uyku: "Kapalı",
  },
};

export const subscriptionText = withLanguage(subscriptionTextTr, en.subscriptionText);
export const backgroundExtraText = withLanguage(backgroundExtraTextTr, en.backgroundExtraText);
export const teamExtraText = withLanguage(teamExtraTextTr, en.teamExtraText);
export const shellExtraText = withLanguage(shellExtraTextTr, en.shellExtraText);
export const commandCenterExtraText = withLanguage(
  commandCenterExtraTextTr,
  en.commandCenterExtraText,
);
export const coordinatorExtraText = withLanguage(coordinatorExtraTextTr, en.coordinatorExtraText);
export const voiceText = withLanguage(voiceTextTr, en.voiceText);
export const chatExtraText = withLanguage(chatExtraTextTr, en.chatExtraText);
export const dateExtraText = withLanguage(dateExtraTextTr, en.dateExtraText);
export const deliveryExtraText = withLanguage(deliveryExtraTextTr, en.deliveryExtraText);
export const faceText = withLanguage(faceTextTr, en.faceText);

export interface TurkishExtraTexts {
  subscriptionText: typeof subscriptionTextTr;
  backgroundExtraText: typeof backgroundExtraTextTr;
  teamExtraText: typeof teamExtraTextTr;
  shellExtraText: typeof shellExtraTextTr;
  commandCenterExtraText: typeof commandCenterExtraTextTr;
  coordinatorExtraText: typeof coordinatorExtraTextTr;
  voiceText: typeof voiceTextTr;
  chatExtraText: typeof chatExtraTextTr;
  dateExtraText: typeof dateExtraTextTr;
  deliveryExtraText: typeof deliveryExtraTextTr;
  faceText: typeof faceTextTr;
}
