// Sesli konuşma turu (bir /ses bağlantısı): söz → akışlı Scribe → koordinatör (gizli sesli mod
// talimatıyla) → cevap akarken cümle cümle Flash TTS → istemciye PCM. Araya girme ("kes") seslendirmeyi
// keser; koordinatörün süren işi yalnız açık "dur/iptal" sözüyle durur. Beyin mevcut koordinatör SDK oturumudur.
import type { DiagnoseRecord, TurnInfo, TurnRecord } from "./diagnostic-log";
import {
  isInterrupting,
  type VoiceClientMessage,
  type VoiceCredit,
  type VoiceServerMessage,
  type ChatItemType,
  type ChatServerMessage,
} from "@workspace/shared";
import type { Logger } from "../logger";
import {
  SentenceSplitter,
  CLOSE_MARKER,
  type Orientation,
  isStopCommand,
  isCloseCommand,
  isEarlyReplyRepeat,
  voiceText,
  voiceModeInstruction,
  findOrientation,
} from "./sentence";

/** Ön cevap yalnızca söz bitiminden bu kadar sonra hâlâ ses başlamadıysa çalar (boşluğu doldurur). */
export const EARLY_REPLY_DELAY_MS = 700;
/** Bundan uzun sözde ön cevap çalmaz (uzun anlatımdan sonra "Hemen bakıyorum" doğal değil). */
export const EARLY_REPLY_MAX_WORD = 12;
/** Konuşmacı kararı bu sürede gelmezse söz atılır (istemci gömmeyi STT ile paralel hesaplar). */
export const SPEAKER_WAIT_MS = 2500;
/** Kesilen turun yankısı, kesildikten bu kadar sonrasına dek başlayan sözlerde de aranır. */
export const ECHO_MARGIN_MS = 500;
type SpeakerDecision = { uygun: boolean; benzerlik: number | null };
import { VoiceError, type Credit } from "./elevenlabs";
import { isLanguageDrift, languageCorrection, measureLanguage } from "./language";

/** Sesli turu bitiren öğeler: koordinatörün cevabı değil, yeni bir girdi. */
const TUR_SINIRI: ReadonlySet<ChatItemType> = new Set(["kullanici", "ekip", "sistem"]);

/**
 * Sesli bildirim, kapanma sayacını ve takip penceresini (asistan sesi gibi) kullanıcının son sözünden
 * ya da modun açılışından en fazla bu kadar sonrasına dek yeniler. Sonra okunur ama yenilemez: art arda
 * gelen ekip sonuçları modu saatlerce açık tutamaz (en geç son söz + bu süre + kapanma süresi).
 */
export const NOTIFICATION_REFRESH_CEILING_MS = 5 * 60_000;
/** Bu süreden eski bekleyen bildirim okunmaz (yazılısı ekranda). */
export const NOTIFICATION_LIFETIME_MS = 10 * 60_000;
/** Bir seferde en fazla bu kadar bildirim okunur; kalanı tek cümleyle sayılır. */
export const NOTIFICATION_MAX = 3;

/** Dil düzeltme bildirimi en fazla bu sıklıkta gider (art arda İngilizce turlarda yığılmasın). */
export const LANGUAGE_WARNING_INTERVAL_MS = 60_000;

/** Koordinatörden sesli modun kullandığı kısım. */
export interface VoiceBrain {
  gonder(text: string, additions: [], option: { gizli?: string; sesli?: boolean }): void;
  subscribe(fn: (m: ChatServerMessage) => void): () => void;
  stopTurn(): Promise<void>;
  readonly calisiyor: boolean;
  /** Sesli tur süresince hızlı cevap (düşünme kapalı / düşük efor); tur bitince geri alınır. */
  voiceTurn?(isOpen: boolean): Promise<void>;
  /** Koordinatör bu turda konuşmayı bitirdi mi (işaret sohbet metninden temizlenir). */
  isCloseRequested?(): boolean;
  /** Koordinatöre sistem bildirimi (kullanıcı yazmadı); dil kayması düzeltmesi için. */
  notify?(text: string): boolean;
  /** Koordinatör yalnız [[sesli-sessiz]] ile cevap verdi (söz ona yönelik değildi). */
  listenSilent?(fn: () => void): () => void;
  /** Koordinatörün sesli bildirim cümlesi ([[sesli-bildir: …]]; çalışan/sistem mesajına cevaptan). */
  listenNotification?(fn: (text: string) => void): () => void;
  /** Bu sohbette sesli mod bağlantısı açıldı/kapandı. */
  voiceMode?(isOpen: boolean): void;
}

export interface WordLike {
  gonder(pcm: Buffer): void;
  bitir(): Promise<string>;
  kapat(): void;
}

export interface VoiceDependency {
  beyin: VoiceBrain;
  log: Logger;
  sendChunk: (m: VoiceServerMessage) => void;
  sendVoice: (tur: number, pcm: Buffer) => void;
  soz: (partial: (text: string) => void) => WordLike;
  voice: (text: string, part: (pcm: Buffer) => void, signal: AbortSignal) => Promise<number>;
  /** Kredi (önbellekli olabilir); hata durumunda null. */
  kredi: () => Promise<VoiceCredit | null>;
  /** Hızlı ön cevap (Haiku): 2–5 kelime; yoksa ya da süre dolarsa null. */
  earlyReply?: (word: string, orientation: Orientation) => Promise<string | null>;
  /** Ön cevap seslendirmesi (önbellekli); verilmezse `seslendir`. */
  onCevapSeslendir?: (
    text: string,
    part: (pcm: Buffer) => void,
    signal: AbortSignal,
  ) => Promise<number>;
  now?: () => number;
  /** Tanı kaydı (istemci tanı modunu açarsa kullanılır). */
  tani?: DiagnoseRecord;
}

/** Kredi ElevenLabs cevabından. */
export function creditRecord(k: Credit, now = Date.now()): VoiceCredit {
  return { ...k, guncellendi: new Date(now).toISOString() };
}

export class VoiceSession {
  private soz: WordLike | null = null;
  /** Tanı modu açıksa bu sözün ham sesi burada birikir. */
  private turnRecord: TurnRecord | null = null;
  private diagnoseOpen = false;
  /** Konuşmacı doğrulama (istemci tanıtılmış sesle karşılaştırır). */
  private dogrulama = false;
  /** Karar bekleyen sözler (sırayla; istemci kararları aynı sırada yollar). */
  private readonly decisions: ((k: SpeakerDecision) => void)[] = [];
  /** `bitti` ile oluşturulan, sozBitti'nin beklediği karar. */
  private karar: Promise<SpeakerDecision> | null = null;
  /** Konuşurken ara yazıyla önden başlatılan ön cevap (söz bitince hazır olsun). */
  private fromFront: Promise<string | null> | null = null;
  private turNo = 0;
  /** Seslendirilen tur: cevap metni bu tura aittir. */
  private aktif: {
    no: number;
    /** Sesli bildirim turu (söz yok; koordinatörün çalışan/sistem cevabından tek kısa cümle). */
    bildirim?: boolean;
    splitter: SentenceSplitter;
    izlenen: Map<string, number>;
    kuyruk: string[];
    playing: boolean;
    textDone: boolean;
    voiceStarted: boolean;
    /** Koordinatör konuşmayı bitirdi ([[sesli-kapat]]): son sesten sonra mod kapanır. */
    kapat: boolean;
    /** Kuyruğa başa eklenen ön cevap (önbellekli seslendirilir). */
    earlyReply: string | null;
    /** Asıl cevabın ilk (tekrar olmayan) parçası kuyruğa girdi. */
    actualStarted: boolean;
    /** Bu turda seslendirilen metin (yankı denetimi). */
    said: string;
    /** Bu turu başlatan sözün sohbet öğesi (sonraki kullanıcı/ekip öğesi turun sınırıdır). */
    wordId: string | null;
    /** İstemcide çalmanın tahmini bitişi (ms): ses gerçek zamandan hızlı gönderilir. */
    playEnd: number;
    iptal: AbortController;
    olcum: {
      bitti: number;
      soz?: number;
      earlyReply?: number;
      firstPart?: number;
      firstSentence?: number;
      firstVoice?: number;
      /** İlk araç çağrısı (sesten önceyse oyuncu araç bitene kadar sessiz bekler). */
      firstTool?: number;
      /** Hız ayarı (düşünme/efor) koordinatöre uygulanma süresi. */
      speedSetting?: number;
    };
  } | null = null;
  private readonly release: () => void;
  private readonly releaseSilent: () => void;
  /**
   * Biten ya da kesilen son tur: istemcide hâlâ çalıyor olabilir, yankısı STT'den sonradan gelebilir.
   * `bitis`ten önce başlamış sözler bu metinle de yankı denetiminden geçer.
   */
  private lastPlaying: { said: string; bitis: number } | null = null;
  /** Şu anki sözün başladığı an (`basla`). */
  private wordStart = 0;
  /** Şu anki söz takip penceresinde başladı (istemci kararı; bilgi gelmezse içinde). */
  private wordWindow = true;
  /** Son dil düzeltme bildiriminin anı. */
  private lastLanguageWarning = -Infinity;
  /** Bitmiş söz yazıya çevrilip karara bağlanıyor (bu sürede bildirim okunmaz). */
  private wordProcessing = 0;
  /** Okunmayı bekleyen sesli bildirimler (sırayla). */
  private notifications: { metin: string; zaman: number }[] = [];
  /** Kullanıcının son sözünün dili (sezgi); henüz söz yoksa null. */
  private lastLanguage: "tr" | "en" | null = null;
  /** Son sözün açıkça ölçülen dili (varsayılan yok): dil kayması yalnız buna göre sayılır. */
  private spokenLanguage: "tr" | "en" | null = null;
  private notificationTimer: ReturnType<typeof setTimeout> | null = null;
  /** Kullanıcının son kabul edilen sözü (ya da modun açılışı): bildirimin yenileme tavanı buna göre. */
  private lastWord: number;
  private readonly releaseNotification: () => void;

  constructor(private readonly d: VoiceDependency) {
    this.lastWord = this.now;
    this.release = d.beyin.subscribe((m) => this.fromBrain(m));
    this.releaseSilent = d.beyin.listenSilent?.(() => this.silentAnswer()) ?? (() => {});
    this.releaseNotification =
      d.beyin.listenNotification?.((m) => this.notificationArrived(m)) ?? (() => {});
    d.beyin.voiceMode?.(true);
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  async client(m: VoiceClientMessage): Promise<void> {
    if (m.t !== "olcum")
      this.d.log.debug({ t: m.t, suren: this.aktif !== null }, "sesli mod iletisi");
    switch (m.t) {
      case "tani":
        this.diagnoseOpen = m.acik && !!this.d.tani;
        this.d.log.info({ acik: this.diagnoseOpen }, "voice mode diagnostic recording");
        return;
      case "dogrulama":
        this.dogrulama = m.acik;
        this.d.log.info({ acik: m.acik }, "voice mode speaker verification");
        return;
      case "konusmaci":
        this.decisions.shift()?.({ uygun: m.uygun, benzerlik: m.benzerlik });
        return;
      case "basla":
        this.soz?.kapat();
        this.wordStart = this.now;
        this.wordWindow = m.pencere ?? true;
        this.turnRecord = this.diagnoseOpen ? (this.d.tani?.basla() ?? null) : null;
        try {
          this.fromFront = null;
          this.soz = this.d.soz((text) => {
            this.d.sendChunk({ t: "kismi", metin: text });
            // En az 3 kelime duyulunca ön cevap önden istenir.
            if (!this.fromFront && this.d.earlyReply && text.trim().split(/\s+/).length >= 3) {
              this.fromFront = this.d.earlyReply(text, findOrientation(this.wordWindow));
            }
          });
        } catch (err) {
          this.hata(err);
        }
        return;
      case "iptal":
        this.turnRecord = null;
        this.soz?.kapat();
        this.soz = null;
        this.tryNotification();
        return;
      case "kes":
        // Araya girme yalnız seslendirmeyi keser; süren araçlar ve tur sürer (sonraki söz mid-turn gider).
        await this.kes();
        return;
      case "olcum":
        this.d.log.info({ ilkSesMs: Math.round(m.ilkSesMs) }, "sesli mod gecikmesi (istemci)");
        return;
      case "bitti":
        if (this.dogrulama) {
          this.karar = new Promise<SpeakerDecision>((r) => {
            this.decisions.push(r);
            setTimeout(() => {
              const i = this.decisions.indexOf(r);
              if (i >= 0) this.decisions.splice(i, 1);
              r({ uygun: false, benzerlik: null });
            }, SPEAKER_WAIT_MS);
          });
        }
        this.wordProcessing++;
        try {
          await this.wordDone();
        } finally {
          this.wordProcessing--;
          this.tryNotification();
        }
        return;
    }
  }

  /** 16 kHz PCM16 ses parçası (konuşurken). */
  voice(pcm: Buffer): void {
    this.soz?.gonder(pcm);
    this.turnRecord?.voice(pcm);
  }

  private writeDiagnose(info: TurnInfo): void {
    const k = this.turnRecord;
    this.turnRecord = null;
    if (!k) return;
    try {
      const name = k.bitir(info);
      if (name)
        this.d.log.info(
          { kayit: name, metin: info.metin.slice(0, 80) },
          "voice mode diagnostic recording saved",
        );
    } catch (err) {
      this.d.log.warn(
        { hata: (err as Error).message },
        "voice mode diagnostic recording could not be saved",
      );
    }
  }

  private async wordDone(): Promise<void> {
    const word = this.soz;
    this.soz = null;
    if (!word) return;
    const done = this.now;
    // Yazıya çevirme beklenirken yeni söz başlayabilir; pencere bilgisi bu söze aittir.
    const window = this.wordWindow;
    const decision = this.karar;
    this.karar = null;
    // Tur sürerken gelen söz henüz araya girme sayılmaz; durum ancak kabul edilirse değişir.
    if (!this.aktif) this.d.sendChunk({ t: "durum", durum: "yaziya" });
    let text: string;
    try {
      text = await word.bitir();
      // Yazıya çevirme ile konuşmacı kararı paralel yürür; ikisi de gelince devam edilir.
      const k = decision ? await decision : null;
      this.writeDiagnose({ metin: text, sttMs: this.now - done, ...(k ? { konusmaci: k } : {}) });
      if (k && !k.uygun) {
        this.fromFront = null;
        this.d.log.info(
          { metin: text.slice(0, 80), benzerlik: k.benzerlik },
          "voice mode: speaker not verified, speech ignored",
        );
        this.d.sendChunk({ t: "yoksayildi", neden: "konusmaci", benzerlik: k.benzerlik });
        if (!this.aktif) this.d.sendChunk({ t: "durum", durum: "dinliyor" });
        return;
      }
    } catch (err) {
      this.writeDiagnose({ metin: "", sttMs: null, hata: (err as Error).message });
      if (this.aktif) {
        this.d.log.debug(
          { hata: (err as Error).message },
          "voice mode: speech could not be transcribed during a turn",
        );
        return;
      }
      this.hata(err);
      this.d.sendChunk({ t: "durum", durum: "dinliyor" });
      return;
    }
    // Tur sürerken (ya da çalma bitmeden başlamış) söz ancak gerçek bir araya girmeyse işlenir:
    // kulaklıksız kullanımda hoparlörden dönen kendi sesimiz ya da tek hece turu kesmesin. Yankı hem
    // süren turun hem de az önce biten/kesilen turun metniyle karşılaştırılır.
    const echo = this.echoText();
    const stopCommand = isStopCommand(text);
    if (echo !== null && !isCloseCommand(text) && !stopCommand && !isInterrupting(text, echo)) {
      this.d.log.info({ metin: text.slice(0, 80) }, "voice mode: echo/short speech ignored");
      // Tur yoksa istemci "yazıya" durumunda kalmasın (sessizlik sayacı da ancak dinlerken işler).
      if (!this.aktif) this.d.sendChunk({ t: "durum", durum: "dinliyor" });
      return;
    }
    if (this.aktif) this.d.log.info({ metin: text.slice(0, 80) }, "sesli mod: araya girme");
    this.d.sendChunk({ t: "soz", metin: text });
    if (text) {
      this.lastWord = this.now;
      this.updateLanguage(text);
    }
    if (isCloseCommand(text)) {
      await this.kes();
      this.d.sendChunk({ t: "kapat", neden: "komut" });
      return;
    }
    if (stopCommand) {
      // Açık "dur/iptal": koordinatörün süren işi kesilir, yeni tur açılmaz.
      await this.kes();
      if (this.d.beyin.calisiyor) await this.d.beyin.stopTurn();
      this.d.log.info("voice mode: stop command, coordinator stopped");
      this.d.sendChunk({ t: "durum", durum: "dinliyor" });
      return;
    }
    if (!text) {
      this.d.sendChunk({ t: "durum", durum: "dinliyor" });
      return;
    }
    // Önceki tur hâlâ konuşuyorsa sesi kesilir (yeni söz öncelikli); koordinatörün işi sürer.
    await this.kes();
    const orientation = findOrientation(window);
    const no = ++this.turNo;
    const a: NonNullable<VoiceSession["aktif"]> = {
      no,
      splitter: new SentenceSplitter(),
      izlenen: new Map(),
      kuyruk: [],
      playing: false,
      textDone: false,
      voiceStarted: false,
      kapat: false,
      earlyReply: null,
      actualStarted: false,
      said: "",
      wordId: null,
      playEnd: 0,
      iptal: new AbortController(),
      olcum: { bitti: done, soz: this.now },
    };
    this.aktif = a;
    this.d.log.info(
      { tur: no, yonelim: orientation, metin: text.slice(0, 80) },
      "voice turn started",
    );
    this.d.sendChunk({ t: "durum", durum: "dusunuyor" });
    const speedStart = this.now;
    await this.d.beyin.voiceTurn?.(true);
    a.olcum.speedSetting = this.now - speedStart;
    const long = text.trim().split(/\s+/).length > EARLY_REPLY_MAX_WORD;
    const earlyReply = long
      ? null
      : (this.fromFront ?? this.d.earlyReply?.(text, orientation) ?? null);
    this.fromFront = null;
    const earlyReplyPut = (c: string | null) => {
      a.olcum.earlyReply ??= this.now;
      // Gerek yoksa (sohbet, selam) ya da asıl cevap başladıysa atlanır.
      if (!c || this.aktif !== a || a.earlyReply || a.voiceStarted || a.playing || a.kuyruk.length)
        return;
      a.earlyReply = c;
      a.kuyruk.unshift(c);
      void this.cal(a);
    };
    // Söz beklemeden koordinatöre gider. Ön cevap yalnızca söz bitiminden ~700 ms sonra hâlâ ses
    // başlamadıysa çalar; asıl cevabın onu tekrar eden açılışı cumleler()'de atlanır.
    this.d.beyin.gonder(text, [], { gizli: voiceModeInstruction(orientation), sesli: true });
    if (earlyReply) {
      const remaining = Math.max(0, EARLY_REPLY_DELAY_MS - (this.now - done));
      setTimeout(() => void earlyReply.then(earlyReplyPut).catch(() => {}), remaining);
    }
  }

  /** Yankı denetimi metni: tur sürüyorsa ya da söz son çalma bitmeden başladıysa; değilse null. */
  private echoText(): string | null {
    const parts: string[] = [];
    if (this.aktif) parts.push(this.aktif.said);
    if (this.lastPlaying && this.wordStart < this.lastPlaying.bitis)
      parts.push(this.lastPlaying.said);
    return parts.length ? parts.join(" ") : null;
  }

  private fromBrain(m: ChatServerMessage): void {
    const a = this.aktif;
    if (!a) return;
    if (m.t === "mesaj" && TUR_SINIRI.has(m.item.kind)) {
      // Turu başlatan söz (gönderilirken yayımlanır) turun kendisidir. Ondan sonra gelen kullanıcı,
      // ekip ya da sistem öğesi başka bir girdidir; koordinatörün ona cevabı sesli tura ait değil
      // (ör. ekipten gelen rapora yazılı cevap). Tur burada biter, kuyruktaki ses çalınır.
      // Düşünme bloğu, soru ve sonuç kartı koordinatörün kendi cevabının parçasıdır, turu bitirmez.
      if (m.item.kind === "kullanici" && a.wordId === null) {
        a.wordId = m.item.id;
        return;
      }
      if (m.item.id !== a.wordId) this.textFinish(a, `${m.item.kind} girdisi`);
      return;
    }
    if (m.t === "mesaj" && m.item.kind === "arac") a.olcum.firstTool ??= this.now;
    if (a.textDone) return;
    if (m.t === "mesaj" && m.item.kind === "asistan") {
      if (m.item.text.includes(CLOSE_MARKER)) a.kapat = true;
      const previousLength = a.izlenen.get(m.item.id);
      if (m.item.done === false) {
        if (previousLength === undefined) {
          a.izlenen.set(m.item.id, 0);
          this.sentences(a, a.splitter.ekle(m.item.text));
          a.izlenen.set(m.item.id, m.item.text.length);
        }
        return;
      }
      // Tamamlanan blok: akışta gelmeyen kısım eklenir, blok sonu cümle sonudur.
      const remaining = m.item.text.slice(previousLength ?? 0);
      this.sentences(a, [...a.splitter.ekle(remaining), ...a.splitter.bitir()]);
      a.izlenen.set(m.item.id, m.item.text.length);
      // Konuşma bitti işareti ([[sesli-kapat]]; koordinatör sohbet metninden temizler, bayrağı tutar):
      // koordinatör aynı turda arka planda çalışmayı sürdürse de sesli tur burada biter, son ses
      // çalınınca mod kapanır. Aksi hâlde kapanma tur sonuna kalıyor ve araya giren sözle kayboluyordu.
      if (a.kapat || this.d.beyin.isCloseRequested?.()) {
        a.kapat = true;
        this.textFinish(a, "sesli-kapat");
      }
      return;
    }
    if (m.t === "parca") {
      const n = a.izlenen.get(m.id);
      if (n === undefined) return;
      a.olcum.firstPart ??= this.now;
      a.izlenen.set(m.id, n + m.text.length);
      this.sentences(a, a.splitter.ekle(m.text));
      return;
    }
    if (m.t === "durum" && !m.running) {
      this.sentences(a, a.splitter.bitir());
      this.textFinish(a, "cevap bitti");
    }
  }

  /** Tura yeni metin girmez; kuyrukta kalan seslendirilir, sonra tur biter. */
  private textFinish(a: NonNullable<VoiceSession["aktif"]>, reason: string): void {
    if (a.textDone) return;
    a.textDone = true;
    this.d.log.info({ tur: a.no, neden: reason }, "sesli tur metni bitti");
    this.isTurnDone(a);
  }

  private sentences(a: NonNullable<VoiceSession["aktif"]>, fresh: string[]): void {
    if (!fresh.length || this.aktif !== a || a.textDone) return;
    // Ön cevap çalındıysa asıl cevabın onu tekrar eden açılışı atlanır.
    if (a.earlyReply && !a.actualStarted) {
      while (fresh.length && isEarlyReplyRepeat(fresh[0]!, a.earlyReply)) fresh.shift();
      if (!fresh.length) return;
      a.actualStarted = true;
    }
    a.olcum.firstSentence ??= this.now;
    a.kuyruk.push(...fresh);
    if (!a.playing) void this.cal(a);
  }

  /** Kuyruktaki cümleleri sırayla seslendirir (sıra korunur). */
  private async cal(a: NonNullable<VoiceSession["aktif"]>): Promise<void> {
    a.playing = true;
    while (this.aktif === a && a.kuyruk.length) {
      const sentence = a.kuyruk.shift()!;
      this.d.sendChunk({ t: "cevap", tur: a.no, metin: sentence });
      a.said += ` ${sentence}`;
      try {
        const tts =
          a.earlyReply === sentence ? (this.d.onCevapSeslendir ?? this.d.voice) : this.d.voice;
        await tts(
          sentence,
          (pcm) => {
            if (this.aktif !== a) return;
            if (!a.voiceStarted) {
              a.voiceStarted = true;
              a.olcum.firstVoice = this.now;
              if (!a.bildirim) this.writeMeasurement(a);
              this.d.sendChunk({ t: "ses_bas", tur: a.no });
              this.d.sendChunk({ t: "durum", durum: "konusuyor" });
            }
            // PCM16 24 kHz: 48 bayt = 1 ms.
            a.playEnd = Math.max(a.playEnd, this.now) + pcm.length / 48;
            this.d.sendVoice(a.no, pcm);
          },
          a.iptal.signal,
        );
      } catch (err) {
        if (this.aktif !== a) return;
        this.hata(err);
        // Seslendirme yapılamıyor: cevap yazılı sohbette sürer, tur sessizce kapanır.
        this.aktif = null;
        if (!a.bildirim) void this.d.beyin.voiceTurn?.(false);
        this.d.sendChunk({ t: "ses_bitti", tur: a.no });
        this.d.sendChunk({ t: "durum", durum: "dinliyor" });
        this.tryNotification();
        return;
      }
    }
    a.playing = false;
    this.isTurnDone(a);
  }

  private isTurnDone(a: NonNullable<VoiceSession["aktif"]>): void {
    if (this.aktif !== a || !a.textDone || a.playing || a.kuyruk.length) return;
    this.aktif = null;
    // İstemci tamponu çalmaya devam eder; yankı süzgeci o bitene (+yarım sn) kadar açık kalır.
    this.lastPlaying = { said: a.said, bitis: a.playEnd + 500 };
    if (!a.bildirim) {
      this.auditLanguage(a);
      void this.d.beyin.voiceTurn?.(false);
    }
    this.d.sendChunk({ t: "ses_bitti", tur: a.no });
    this.d.sendChunk({ t: "durum", durum: "dinliyor" });
    if (!a.bildirim && (a.kapat || this.d.beyin.isCloseRequested?.()))
      this.d.sendChunk({ t: "kapat", neden: "bitti" });
    void this.d.kredi().then((k) => k && this.d.sendChunk({ t: "kredi", kredi: k }));
    this.tryNotification();
  }

  /**
   * Koordinatörün sesli bildirimi geldi. Sesli turun kendi cevabı akarken gelen işaret o cevabın
   * parçasıdır (cevap zaten seslendiriliyor), atılır; diğerleri sıraya girer.
   */
  private notificationArrived(text: string): void {
    const a = this.aktif;
    if (a && !a.bildirim && !a.textDone) {
      this.d.log.info(
        { tur: a.no, metin: text },
        "voice notification: inside a voice turn, skipped",
      );
      return;
    }
    this.notifications.push({ metin: text, zaman: this.now });
    this.tryNotification();
  }

  /**
   * Uygun anda bekleyen bildirimleri tek turda okur: kullanıcı konuşmuyor (söz yok, biten söz karara
   * bağlanmış), seslendirilen tur yok ve istemcideki son ses (yankı payıyla) bitmiş olmalı. Değilse
   * o iş bitince (tur sonu, söz kararı, iptal) yeniden denenir.
   */
  private tryNotification(): void {
    if (!this.notifications.length || this.notificationTimer !== null) return;
    if (this.aktif || this.soz || this.wordProcessing) return;
    const wait = (this.lastPlaying?.bitis ?? 0) - this.now;
    if (wait > 0) {
      this.notificationTimer = setTimeout(() => {
        this.notificationTimer = null;
        this.tryNotification();
      }, wait);
      return;
    }
    const fresh = this.notifications.filter((b) => this.now - b.zaman <= NOTIFICATION_LIFETIME_MS);
    this.notifications = [];
    if (!fresh.length) return;
    const sentences = fresh
      .slice(0, NOTIFICATION_MAX)
      .map((b) => voiceText(b.metin))
      .filter(Boolean);
    if (fresh.length > NOTIFICATION_MAX)
      sentences.push(
        this.lastLanguage === "en"
          ? `There are also ${fresh.length - NOTIFICATION_MAX} more notifications, details are on the screen.`
          : `Ayrıca ${fresh.length - NOTIFICATION_MAX} bildirim daha var, ayrıntısı ekranda.`,
      );
    if (!sentences.length) return; // bildirim yalnız okunmaz parçalardan oluşuyordu
    const refresh = this.now - this.lastWord <= NOTIFICATION_REFRESH_CEILING_MS;
    const a: NonNullable<VoiceSession["aktif"]> = {
      no: ++this.turNo,
      bildirim: true,
      splitter: new SentenceSplitter(),
      izlenen: new Map(),
      kuyruk: sentences,
      playing: false,
      textDone: true,
      voiceStarted: false,
      kapat: false,
      earlyReply: null,
      actualStarted: true,
      said: "",
      wordId: null,
      playEnd: 0,
      iptal: new AbortController(),
      olcum: { bitti: this.now },
    };
    this.aktif = a;
    this.d.log.info(
      { tur: a.no, count: fresh.length, yenile: refresh },
      "voice notification being read",
    );
    this.d.sendChunk({ t: "bildirim", tur: a.no, yenile: refresh });
    void this.cal(a);
  }

  /**
   * Seslendirilen cevap belirgin biçimde İngilizceyken son söz açıkça Türkçeyse (ön cevap hariç) uyarı
   * günlüğe düşer ve koordinatöre "Türkçe yaz" bildirimi gider (DIL_UYARI_ARALIK_MS'de en fazla bir kez).
   */
  private auditLanguage(a: NonNullable<VoiceSession["aktif"]>): void {
    const text = a.earlyReply ? a.said.replace(a.earlyReply, "") : a.said;
    const language = measureLanguage(text);
    if (!isLanguageDrift(language, this.spokenLanguage)) return;
    const send = this.now - this.lastLanguageWarning >= LANGUAGE_WARNING_INTERVAL_MS;
    this.d.log.warn(
      {
        tur: a.no,
        tr: language.tr,
        en: language.en,
        word: language.word,
        metin: text.trim().slice(0, 120),
        bildirim: send,
      },
      "voice mode: reply is English",
    );
    if (send && this.d.beyin.notify?.(languageCorrection())) this.lastLanguageWarning = this.now;
  }

  private writeMeasurement(a: NonNullable<VoiceSession["aktif"]>): void {
    const o = a.olcum;
    const difference = (x?: number) => (x === undefined ? null : Math.round(x - o.bitti));
    this.d.log.info(
      {
        toTextMs: difference(o.soz),
        earlyReplyMs: difference(o.earlyReply),
        firstPartMs: difference(o.firstPart),
        firstSentenceMs: difference(o.firstSentence),
        ilkSesMs: difference(o.firstVoice),
        firstToolMs: difference(o.firstTool),
        toolFromVoice:
          o.firstTool !== undefined && (o.firstVoice === undefined || o.firstTool < o.firstVoice),
        speedSettingMs: o.speedSetting === undefined ? null : Math.round(o.speedSetting),
      },
      "voice mode latency (server, from end of speech)",
    );
  }

  /**
   * Koordinatör sözün kendine yönelik olmadığına karar verdi ([[sesli-sessiz]]): tur sessizce biter.
   * Çalmaya başlamış ön cevap da kesilir; işaret koordinatörde sohbetten süzülür.
   */
  private silentAnswer(): void {
    const a = this.aktif;
    if (!a || a.bildirim) return;
    this.aktif = null;
    this.fromFront = null;
    this.d.log.info({ tur: a.no, earlyReply: a.voiceStarted }, "sesli tur sessiz bitti");
    if (a.said)
      this.lastPlaying = {
        said: a.said,
        bitis: Math.max(a.playEnd, this.now) + ECHO_MARGIN_MS,
      };
    a.iptal.abort();
    void this.d.beyin.voiceTurn?.(false);
    this.d.sendChunk({ t: "ses_bitti", tur: a.no });
    this.d.sendChunk({ t: "yoksayildi", neden: "sessiz" });
    this.d.sendChunk({ t: "durum", durum: "dinliyor" });
    this.tryNotification();
  }

  /** Seslendirmeyi keser; koordinatöre dokunmaz (durdurma yalnız açık "dur/iptal" ile). */
  private async kes(): Promise<void> {
    const a = this.aktif;
    if (!a) return;
    this.aktif = null;
    this.d.log.info({ tur: a.no, bildirim: a.bildirim ?? false }, "sesli tur kesildi");
    // İstemci sesi hemen keser ama o ana dek çalanın yankısı STT'den biraz sonra gelebilir.
    this.lastPlaying = {
      said: `${this.lastPlaying?.said ?? ""} ${a.said}`.slice(-2000),
      bitis: this.now + ECHO_MARGIN_MS,
    };
    a.iptal.abort();
    if (!a.bildirim) void this.d.beyin.voiceTurn?.(false);
    this.d.sendChunk({ t: "ses_bitti", tur: a.no });
    this.d.sendChunk({ t: "durum", durum: "dinliyor" });
  }

  /** Sözün dilini sezgiyle anlar; belirsiz (kısa) sözde önceki dil kalır, hiç yoksa Türkçe varsayılır. */
  private updateLanguage(text: string): void {
    const d = measureLanguage(text);
    if (d.english) this.lastLanguage = this.spokenLanguage = "en";
    else if (d.tr > 0) this.lastLanguage = this.spokenLanguage = "tr";
    else this.lastLanguage ??= "tr";
  }

  private hata(err: unknown): void {
    const e =
      err instanceof VoiceError
        ? err
        : new VoiceError((err as Error)?.message ?? String(err), "diger");
    this.d.log.warn({ tur: e.tur, hata: e.message }, "voice mode error");
    const tr = this.lastLanguage === "tr";
    const message =
      e.tur === "kredi"
        ? tr
          ? "Ses kredisi bitti; yazılı sohbete geçildi."
          : "Voice credit ran out; switched to written chat."
        : e.tur === "anahtar"
          ? tr
            ? "Ses servisi anahtarı geçersiz; yazılı sohbete geçildi."
            : "The voice service key is invalid; switched to written chat."
          : e.tur === "ag"
            ? tr
              ? "Ses servisine ulaşılamadı; yazılı sohbete geçildi."
              : "The voice service could not be reached; switched to written chat."
            : tr
              ? "Ses işlenemedi; yazılı sohbete geçildi."
              : "Voice could not be processed; switched to written chat.";
    this.d.sendChunk({ t: "hata", tur: e.tur, mesaj: message });
  }

  kapat(): void {
    this.soz?.kapat();
    this.soz = null;
    this.aktif?.iptal.abort();
    this.aktif = null;
    this.release();
    this.releaseSilent();
    this.releaseNotification();
    if (this.notificationTimer !== null) clearTimeout(this.notificationTimer);
    this.notificationTimer = null;
    this.notifications = [];
    this.d.beyin.voiceMode?.(false);
  }
}
