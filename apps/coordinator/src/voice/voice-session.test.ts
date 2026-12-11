import { describe, expect, it, vi } from "vitest";
import type { VoiceServerMessage, ChatServerMessage } from "@workspace/shared";
import type { Logger } from "../logger";
import { VoiceError } from "./elevenlabs";
import {
  NOTIFICATION_LIFETIME_MS,
  NOTIFICATION_REFRESH_CEILING_MS,
  SPEAKER_WAIT_MS,
  EARLY_REPLY_DELAY_MS,
  VoiceSession,
  type VoiceBrain,
} from "./voice-session";
import { voiceModeInstruction, type Orientation } from "./sentence";
import { languageCorrection } from "./language";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
const tick = () => new Promise((r) => setTimeout(r, 0));
/** Ön cevap penceresi (ON_CEVAP_GECIKME_MS) geçsin. */
const earlyReplyWindow = () => new Promise((r) => setTimeout(r, EARLY_REPLY_DELAY_MS + 50));

function setup(
  opts: {
    voice?: (m: string, p: (b: Buffer) => void, s: AbortSignal) => Promise<number>;
    earlyReply?: (word: string, orientation: Orientation) => Promise<string | null>;
    kismi?: string;
    now?: () => number;
    /** STT'nin kesinleştirdiği söz */
    metin?: string;
  } = {},
) {
  const listeners = new Set<(m: ChatServerMessage) => void>();
  const sent: { metin: string; gizli?: string; sesli?: boolean }[] = [];
  const silents = new Set<() => void>();
  const notifications = new Set<(m: string) => void>();
  const brain: VoiceBrain & {
    calisiyor: boolean;
    broadcast: (m: ChatServerMessage) => void;
    sessiz: () => void;
    broadcastNotification: (m: string) => void;
    voiceOpen: number;
  } = {
    voiceOpen: 0,
    calisiyor: false,
    gonder: (text, _e, s) => {
      sent.push({ metin: text, ...s });
      brain.calisiyor = true;
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    stopTurn: vi.fn(async () => {
      brain.calisiyor = false;
    }),
    broadcast: (m) => listeners.forEach((fn) => fn(m)),
    notify: vi.fn(() => true),
    listenSilent: (fn) => {
      silents.add(fn);
      return () => silents.delete(fn);
    },
    sessiz: () => silents.forEach((fn) => fn()),
    listenNotification: (fn) => {
      notifications.add(fn);
      return () => notifications.delete(fn);
    },
    broadcastNotification: (m) => notifications.forEach((fn) => fn(m)),
    voiceMode: (isOpen) => {
      brain.voiceOpen += isOpen ? 1 : -1;
    },
  };
  const outgoing: VoiceServerMessage[] = [];
  const voices: { tur: number; n: number }[] = [];
  const voiced: string[] = [];
  const fromCache: string[] = [];
  const stt = {
    gonder: vi.fn(),
    bitir: vi.fn(async () => opts.metin ?? "rapor ne durumda"),
    kapat: vi.fn(),
  };
  const session = new VoiceSession({
    beyin: brain,
    log,
    sendChunk: (m) => outgoing.push(m),
    sendVoice: (tur, pcm) => voices.push({ tur, n: pcm.length }),
    soz: (partial) => {
      partial(opts.kismi ?? "rapor ne");
      return stt;
    },
    voice:
      opts.voice ??
      (async (m, part) => {
        voiced.push(m);
        part(Buffer.alloc(4));
        return 4;
      }),
    kredi: async () => null,
    ...(opts.earlyReply ? { earlyReply: opts.earlyReply } : {}),
    ...(opts.now ? { now: opts.now } : {}),
    onCevapSeslendir: async (m, part) => {
      fromCache.push(m);
      part(Buffer.alloc(2));
      return 2;
    },
  });
  return {
    oturum: session,
    beyin: brain,
    giden: outgoing,
    sesler: voices,
    seslendirilen: voiced,
    stt,
    gonderilen: sent,
    onbellekten: fromCache,
  };
}

describe("SesOturumu", () => {
  it("sözü yazıya çevirip gizli talimatla gönderir, cevabı cümle cümle seslendirir", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    k.oturum.voice(Buffer.alloc(320));
    expect(k.stt.gonder).toHaveBeenCalledOnce();
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen[0]).toMatchObject({ metin: "rapor ne durumda", sesli: true });
    expect(k.gonderilen[0]!.gizli).toContain('<sesli-mod yonelim="pencere">');
    expect(k.giden.map((m) => m.t)).toEqual(["kismi", "durum", "soz", "durum"]);

    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "", done: false },
    });
    k.beyin.broadcast({ t: "parca", id: "a1", text: "Rapor **hazır**. Kapak" });
    await tick();
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
    k.beyin.broadcast({ t: "parca", id: "a1", text: " değişti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "a1",
        at: "",
        kind: "asistan",
        text: "Rapor **hazır**. Kapak değişti",
        done: true,
      },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Rapor hazır.", "Kapak değişti"]);
    expect(k.sesler).toEqual([
      { tur: 1, n: 4 },
      { tur: 1, n: 4 },
    ]);
    const rounds = k.giden.map((m) => (m.t === "durum" ? `durum:${m.durum}` : m.t));
    expect(rounds).toContain("ses_bas");
    expect(rounds.slice(-2)).toEqual(["ses_bitti", "durum:dinliyor"]);
  });

  it("boş söz koordinatöre gitmez; yanlış alarm oturumu kapatır", async () => {
    const k = setup();
    k.stt.bitir.mockResolvedValueOnce("");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(0);
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "iptal" });
    expect(k.stt.kapat).toHaveBeenCalled();
  });

  it("araya girme seslendirmeyi keser ama koordinatörün süren işini durdurmaz", async () => {
    let cancelDone = false;
    const k = setup({
      voice: (_m, part, signal) =>
        new Promise((resolve) => {
          part(Buffer.alloc(2));
          signal.addEventListener("abort", () => {
            cancelDone = true;
            resolve(2);
          });
        }),
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Uzun bir cevap. ", done: false },
    });
    await tick();
    await k.oturum.client({ t: "kes" });
    expect(cancelDone).toBe(true);
    expect(k.beyin.stopTurn).not.toHaveBeenCalled();
    expect(k.beyin.calisiyor).toBe(true);
    // Kesildikten sonra gelen metin seslendirilmez.
    k.beyin.broadcast({ t: "parca", id: "a1", text: "Devam ediyor. " });
    await tick();
    expect(k.sesler).toHaveLength(1);
  });

  it("açık 'dur' sözü koordinatörü durdurur ve yeni tur açmaz", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.stt.bitir.mockResolvedValueOnce("Dur!");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.beyin.stopTurn).toHaveBeenCalledOnce();
    expect(k.gonderilen).toHaveLength(1);
    expect(k.giden.at(-1)).toEqual({ t: "durum", durum: "dinliyor" });
  });

  it("kredi bitince sade uyarı verir, tur kapanır", async () => {
    const k = setup({
      voice: async () => {
        throw new VoiceError("ElevenLabs 402", "kredi");
      },
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Tamam. ", done: false },
    });
    await tick();
    await tick();
    expect(k.giden).toContainEqual({
      t: "hata",
      tur: "kredi",
      mesaj: "Ses kredisi bitti; yazılı sohbete geçildi.",
    });
    expect(k.giden.at(-1)).toEqual({ t: "durum", durum: "dinliyor" });
  });
});

describe("SesOturumu kapanış", () => {
  it("kapatma komutu koordinatöre gitmeden kapat olayı verir", async () => {
    const k = setup();
    k.stt.bitir.mockResolvedValueOnce("Tamam, kapat.");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(0);
    expect(k.giden.at(-1)).toEqual({ t: "kapat", neden: "komut" });
  });

  it("koordinatör konuşmayı bitirdiyse son sesten sonra kapat gönderir; hızlı mod açılıp kapanır", async () => {
    const k = setup();
    const tur: boolean[] = [];
    k.beyin.voiceTurn = async (isOpen) => {
      tur.push(isOpen);
    };
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "a1",
        at: "",
        kind: "asistan",
        text: "Görüşürüz. [[sesli-kapat]]",
        done: true,
      },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Görüşürüz."]);
    expect(k.giden.slice(-3).map((m) => m.t)).toEqual(["ses_bitti", "durum", "kapat"]);
    expect(tur).toEqual([true, false]);
  });
});

describe("SesOturumu ön cevap", () => {
  it("konuşurken önden istenen ön cevabı asıl cevaptan önce, önbellekten çalar", async () => {
    const requested: string[] = [];
    const k = setup({
      kismi: "robot kolu projesinde",
      earlyReply: async (word) => {
        requested.push(word);
        return "Hemen bakıyorum.";
      },
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    await tick();
    expect(requested).toEqual(["robot kolu projesinde"]);
    // hemen çalmaz; asıl cevap ~700 ms içinde başlamazsa boşluğu doldurur
    expect(k.onbellekten).toEqual([]);
    await earlyReplyWindow();
    expect(k.onbellekten).toEqual(["Hemen bakıyorum."]);
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Sıradaki iş redüktör.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Sıradaki iş redüktör."]);
    const answers = k.giden.flatMap((m) => (m.t === "cevap" ? [m.metin] : []));
    expect(answers).toEqual(["Hemen bakıyorum.", "Sıradaki iş redüktör."]);
  });

  it("koordinatör önce konuşmaya başladıysa ön cevap atlanır", async () => {
    let ver: (c: string) => void = () => {};
    const k = setup({ earlyReply: () => new Promise((r) => (ver = r)) });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Hazır. ", done: false },
    });
    await tick();
    ver("Hemen bakıyorum.");
    await earlyReplyWindow();
    expect(k.onbellekten).toEqual([]);
    expect(k.seslendirilen).toEqual(["Hazır."]);
  });

  it("asıl cevap 700 ms içinde başlarsa hazır ön cevap da çalmaz", async () => {
    const k = setup({ earlyReply: async () => "Hemen bakıyorum." });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Rapor hazır.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await earlyReplyWindow();
    expect(k.onbellekten).toEqual([]);
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
  });

  it("12 kelimeyi geçen sözde ön cevap istenmez ve çalmaz", async () => {
    const earlyReply = vi.fn(async () => "Hemen kontrol ediyorum.");
    const k = setup({
      kismi: "kapanmadı",
      earlyReply: earlyReply,
      metin:
        "Kapanmadı kapanmadı, hâlâ açık duruyor. Elektronik kartın şematiğini bugün bitirebilir misin? Kuyruktaki ikinci işi iptal et.",
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    await earlyReplyWindow();
    expect(earlyReply).not.toHaveBeenCalled();
    expect(k.onbellekten).toEqual([]);
    expect(k.gonderilen).toHaveLength(1);
  });
});

describe("SesOturumu yankı", () => {
  async function whileSpeaking() {
    const k = setup({
      voice: async (m, part) => {
        k.seslendirilen.push(m);
        part(Buffer.alloc(2));
        return 2;
      },
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "a1",
        at: "",
        kind: "asistan",
        text: "İkinci kart yarın geliyor. ",
        done: false,
      },
    });
    await tick();
    return k;
  }

  it("konuşurken hoparlörden dönen kendi sesimiz turu kesmez", async () => {
    const k = await whileSpeaking();
    k.stt.bitir.mockResolvedValueOnce("İkinci kart");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(1);
    expect(k.giden.some((m) => m.t === "ses_bitti")).toBe(false);
    expect(k.beyin.stopTurn).not.toHaveBeenCalled();
  });

  it("tek sözcük turu kesmez; yeterince uzun farklı söz yeni tur başlatır", async () => {
    const k = await whileSpeaking();
    k.stt.bitir.mockResolvedValueOnce("hı");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(1);

    k.stt.bitir.mockResolvedValueOnce("dur başka bir şey soracağım");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen.map((g) => g.metin)).toEqual([
      "rapor ne durumda",
      "dur başka bir şey soracağım",
    ]);
    expect(k.giden.some((m) => m.t === "ses_bitti")).toBe(true);
  });
});

describe("SesOturumu istemci tamponu", () => {
  it("sunucuda biten ama istemcide çalmayı süren turun yankısını yok sayar", async () => {
    const k = setup({
      // 2 sn'lik ses bir anda gönderilir (TTS gerçek zamandan hızlı).
      voice: async (m, part) => {
        k.seslendirilen.push(m);
        part(Buffer.alloc(24_000 * 2 * 2));
        return 1;
      },
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "a1",
        at: "",
        kind: "asistan",
        text: "İkinci kart yarın geliyor.",
        done: true,
      },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.giden.some((m) => m.t === "ses_bitti")).toBe(true);
    k.stt.bitir.mockResolvedValueOnce("kart yarın geliyor");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(1);
  });
});

describe("SesOturumu ön cevap tekrarı", () => {
  it("ön cevap çaldıysa asıl cevabın onay açılışını seslendirmez", async () => {
    const k = setup({ kismi: "kart ne zaman gelecek", earlyReply: async () => "Tamam, anladım." });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    await earlyReplyWindow();
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "a1",
        at: "",
        kind: "asistan",
        text: "Tamam, sorun yok. Kart yarın geliyor.",
        done: true,
      },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.onbellekten).toEqual(["Tamam, anladım."]);
    expect(k.seslendirilen).toEqual(["Kart yarın geliyor."]);
  });

  it("ön cevap gerekmiyorsa not eklenmez ve açılış atlanmaz", async () => {
    const k = setup({ kismi: "merhaba nasılsın bugün", earlyReply: async () => null });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    await earlyReplyWindow();
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Tamam, iyiyim.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.onbellekten).toEqual([]);
    expect(k.seslendirilen).toEqual(["Tamam, iyiyim."]);
  });
});

describe("SesOturumu kapanma işareti", () => {
  it("koordinatör vedadan sonra çalışmayı sürdürse de son sesten sonra kapat gönderir", async () => {
    const k = setup();
    let closeRequested = false;
    k.beyin.isCloseRequested = () => closeRequested;
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    // Koordinatör işareti sohbet metninden temizler, bayrağı kurar; turu kapatmaz (calisiyor kalır).
    closeRequested = true;
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Tamamdır, görüşürüz!", done: true },
    });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Tamamdır, görüşürüz!"]);
    expect(k.giden.slice(-3).map((m) => m.t)).toEqual(["ses_bitti", "durum", "kapat"]);
    // Arka plandaki devam metni seslendirilmez.
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a2", at: "", kind: "asistan", text: "Yazılıma mesaj attım.", done: true },
    });
    await tick();
    expect(k.seslendirilen).toEqual(["Tamamdır, görüşürüz!"]);
  });

  it("işaret akışta parçalara bölünse de seslendirilmez ve kapat gelir", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "", done: false },
    });
    for (const p of ["Görüşürüz", " Ali. [[ses", "li-ka", "pat]]"])
      k.beyin.broadcast({ t: "parca", id: "a1", text: p });
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "a1",
        at: "",
        kind: "asistan",
        text: "Görüşürüz Ali. [[sesli-kapat]]",
        done: true,
      },
    });
    await tick();
    await tick();
    expect(k.seslendirilen.join(" ")).toBe("Görüşürüz Ali.");
    expect(k.giden.at(-1)).toEqual({ t: "kapat", neden: "bitti" });
  });
  it("konuşmacı doğrulanmazsa söz koordinatöre gitmez; doğrulanırsa gider", async () => {
    const k = setup();
    await k.oturum.client({ t: "dogrulama", acik: true });
    await k.oturum.client({ t: "basla" });
    const done = k.oturum.client({ t: "bitti" });
    void k.oturum.client({ t: "konusmaci", uygun: false, benzerlik: 0.02 });
    await done;
    expect(k.gonderilen).toEqual([]);
    expect(k.giden).toContainEqual({ t: "yoksayildi", neden: "konusmaci", benzerlik: 0.02 });
    expect(k.giden.at(-1)).toEqual({ t: "durum", durum: "dinliyor" });

    await k.oturum.client({ t: "basla" });
    const done2 = k.oturum.client({ t: "bitti" });
    void k.oturum.client({ t: "konusmaci", uygun: true, benzerlik: 0.81 });
    await done2;
    expect(k.gonderilen[0]).toMatchObject({ metin: "rapor ne durumda" });
  });

  it("konuşmacı kararı gelmezse söz zaman aşımında atılır", async () => {
    vi.useFakeTimers();
    try {
      const k = setup();
      await k.oturum.client({ t: "dogrulama", acik: true });
      await k.oturum.client({ t: "basla" });
      const done = k.oturum.client({ t: "bitti" });
      await vi.advanceTimersByTimeAsync(SPEAKER_WAIT_MS + 10);
      await done;
      expect(k.gonderilen).toEqual([]);
      expect(k.giden).toContainEqual({ t: "yoksayildi", neden: "konusmaci", benzerlik: null });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SesOturumu tur sınırı", () => {
  const assistant = (id: string, text: string, done = true) =>
    ({ t: "mesaj", item: { id, at: "", kind: "asistan", text: text, done: done } }) as const;

  it("ekipten gelen mesaja verilen cevap sesli tura katılmaz; tur orada biter", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    // Gerçek beyin gönderirken sözü de yayımlar: turun kendi öğesi, sınır değildir.
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "k1", at: "", kind: "kullanici", text: "rapor ne durumda", voice: true },
    });
    k.beyin.broadcast(assistant("a1", "Rapor hazır."));
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "e1",
        at: "",
        kind: "ekip",
        from: "yazilim2",
        text: "Soru: WebKit kurayım mı?",
      },
    });
    k.beyin.broadcast(assistant("a2", "Küçük bir onaya ihtiyaç var. Kurayım mı?"));
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
    expect(k.giden.filter((m) => m.t === "ses_bitti")).toHaveLength(1);
  });

  it("yazılı sohbetten gelen yeni mesajın cevabı da seslendirilmez", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "k1", at: "", kind: "kullanici", text: "rapor ne durumda", voice: true },
    });
    k.beyin.broadcast(assistant("a1", "Bakıyorum. ", false));
    await tick();
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "k2", at: "", kind: "kullanici", text: "yazılı soru" },
    });
    k.beyin.broadcast(assistant("a1", "Bakıyorum. Rapor hazır."));
    k.beyin.broadcast(assistant("a2", "Yazılı sorunun cevabı."));
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Bakıyorum."]);
  });

  it("[[sesli-kapat]] sonrası arka planda süren metin seslendirilmez", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast(assistant("a1", "Tamam, görüşürüz. [[sesli-kapat]]"));
    k.beyin.broadcast(assistant("a2", "Şimdi yazılıma paslıyorum, ayrıntılar şöyle."));
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Tamam, görüşürüz."]);
    expect(k.giden.at(-1)).toEqual({ t: "kapat", neden: "bitti" });
  });

  it("kesilen turun yankısı, kesmeden hemen sonra başlayan sözde yok sayılır", async () => {
    let now = 1_000_000;
    const k = setup({ now: () => now });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast(
      assistant("a1", "Telefon denemeleri için Safari test motorunu indirmemiz gerekiyor. ", false),
    );
    await tick();
    // Ali araya girer: tur kesilir, yeni tur başlar.
    now += 1000;
    k.stt.bitir.mockResolvedValueOnce("tamam kurabilirsin onay veriyorum");
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen.map((g) => g.metin)).toEqual([
      "rapor ne durumda",
      "tamam kurabilirsin onay veriyorum",
    ]);
    // Hoparlörden dönen eski cümle, kesmeden hemen sonra başlamış bir söz olarak gelir.
    now += 200;
    await k.oturum.client({ t: "basla" });
    now += 3000;
    k.stt.bitir.mockResolvedValueOnce("Safari test motorunu indirmemiz gerekiyor");
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(2);
  });
});

describe("SesOturumu araçtan önce konuşma", () => {
  it("talimat araçtan önce kısa cümle ister", () => {
    expect(voiceModeInstruction("pencere")).toContain(
      "first say in one short sentence what you are doing",
    );
  });

  it("araçtan önce gelen cümle araç sürerken seslendirilir, tur araçla bitmez", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Hemen bakıyorum efendim.", done: true },
    });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "t1", at: "", kind: "arac", text: "", name: "Bash", summary: "ls" },
    });
    await tick();
    expect(k.seslendirilen).toEqual(["Hemen bakıyorum efendim."]);
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a2", at: "", kind: "asistan", text: "Üç dosya var.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Hemen bakıyorum efendim.", "Üç dosya var."]);
  });

  describe("dil denetimi", () => {
    async function tur(k: ReturnType<typeof setup>, id: string, text: string) {
      await k.oturum.client({ t: "basla" });
      k.oturum.voice(Buffer.alloc(320));
      await k.oturum.client({ t: "bitti" });
      k.beyin.broadcast({
        t: "mesaj",
        item: { id, at: "", kind: "asistan", text: text, done: true },
      });
      k.beyin.broadcast({ t: "durum", running: false });
      await tick();
      await tick();
    }

    it("İngilizce seslendirilen cevapta koordinatöre Türkçe düzeltmesi gider, günlüğe düşer", async () => {
      const warn = vi.spyOn(log, "warn");
      const k = setup();
      await tur(
        k,
        "a1",
        "CAD Project is open on your screen now. It's the current version, including the Strength tab.",
      );
      expect(k.beyin.notify).toHaveBeenCalledExactlyOnceWith(languageCorrection());
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ bildirim: true }),
        "voice mode: reply is English",
      );
      warn.mockRestore();
    });

    it("İngilizce konuşulunca İngilizce cevap kayma sayılmaz", async () => {
      const warn = vi.spyOn(log, "warn");
      const k = setup({ metin: "what is the status of the report now, is it done?" });
      await tur(
        k,
        "a1",
        "CAD Project is open on your screen now. It's the current version, including the Strength tab.",
      );
      expect(k.beyin.notify).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalledWith(expect.anything(), "voice mode: reply is English");
      warn.mockRestore();
    });

    it("dili belirsiz kısa sözden sonra İngilizce cevap kayma sayılmaz", async () => {
      const k = setup({ metin: "OK" });
      await tur(
        k,
        "a1",
        "The contract is ready, so I'm handing the F3 interface work to the second worker.",
      );
      expect(k.beyin.notify).not.toHaveBeenCalled();
    });

    it("İngilizce terimli Türkçe cevapta tetiklenmez", async () => {
      const k = setup();
      await tur(
        k,
        "a1",
        "Nova'nın ilk adımı bitti; strength hesabındaki Lewis Y artık tooth profile'dan geliyor ve main'e merge edildi.",
      );
      expect(k.beyin.notify).not.toHaveBeenCalled();
    });

    it("art arda İngilizce turlarda bildirim aralıkla sınırlı", async () => {
      let t = 1_000_000;
      const k = setup({ now: () => t });
      const en =
        "The contract is ready, so I'm handing the F3 interface work to the second worker.";
      await tur(k, "a1", en);
      t += 5_000;
      await tur(k, "a2", en);
      expect(k.beyin.notify).toHaveBeenCalledOnce();
      t += 60_000;
      await tur(k, "a3", en);
      expect(k.beyin.notify).toHaveBeenCalledTimes(2);
    });
  });

  describe("takip penceresi", () => {
    /** Asistan cevabı akıtır ve tur biter. */
    const answer = async (k: ReturnType<typeof setup>, text: string) => {
      k.beyin.broadcast({
        t: "mesaj",
        item: { id: "a1", at: "", kind: "asistan", text: text, done: true },
      });
      k.beyin.broadcast({ t: "durum", running: false });
      await tick();
      await tick();
    };

    it("pencere içindeki söz içinde işaretiyle gider ve cevaplanır", async () => {
      const orientations: Orientation[] = [];
      const k = setup({
        metin: "evet devam et",
        earlyReply: async (_s, y) => {
          orientations.push(y);
          return null;
        },
      });
      await k.oturum.client({ t: "basla", pencere: true });
      await k.oturum.client({ t: "bitti" });
      expect(k.gonderilen[0]!.gizli).toBe(voiceModeInstruction("pencere"));
      expect(orientations).toEqual(["pencere"]);
      await answer(k, "Devam ediyorum efendim.");
      expect(k.seslendirilen).toEqual(["Devam ediyorum efendim."]);
    });

    it("pencere bilgisi gelmezse (eski istemci) içinde sayılır", async () => {
      const k = setup();
      await k.oturum.client({ t: "basla" });
      await k.oturum.client({ t: "bitti" });
      expect(k.gonderilen[0]!.gizli).toBe(voiceModeInstruction("pencere"));
    });

    it("pencere dışındaki belirsiz söz dışında işaretiyle gider, sessiz geçer", async () => {
      const orientations: Orientation[] = [];
      const k = setup({
        metin: "Sıkıldın anladığım kadarıyla",
        earlyReply: async (_s, y) => {
          orientations.push(y);
          return null;
        },
      });
      await k.oturum.client({ t: "basla", pencere: false });
      await k.oturum.client({ t: "bitti" });
      const hidden = k.gonderilen[0]!.gizli!;
      expect(hidden).toBe(voiceModeInstruction("disi"));
      expect(hidden).toContain("If you are not sure, stay silent");
      // Haiku da aynı kuralla (dışında işaretiyle) sorulur.
      expect(orientations).toEqual(["disi"]);
      k.beyin.sessiz();
      k.beyin.broadcast({ t: "durum", running: false });
      await earlyReplyWindow();
      expect(k.seslendirilen).toEqual([]);
      expect(k.onbellekten).toEqual([]);
      expect(k.sesler).toEqual([]);
      // Ses çalmadığı için istemcide pencere ve kapanma sayacı yenilenmez (ses_bas yok).
      expect(k.giden.some((m) => m.t === "ses_bas")).toBe(false);
      expect(k.giden.at(-2)).toEqual({ t: "yoksayildi", neden: "sessiz" });
    });

    it("ara yazıyla önden istenen ön cevap tur başında yeniden istenmez", async () => {
      const requests: [string, Orientation][] = [];
      const k = setup({
        kismi: "bu arada şunu da",
        metin: "bu arada şunu da kontrol et",
        earlyReply: async (s, y) => {
          requests.push([s, y]);
          return null;
        },
      });
      await k.oturum.client({ t: "basla", pencere: false });
      await k.oturum.client({ t: "bitti" });
      expect(requests).toEqual([["bu arada şunu da", "disi"]]);
    });

    it("pencere bilgisi söze aittir: yazıya çevrilirken başlayan yeni söz onu değiştirmez", async () => {
      let resolve: (m: string) => void = () => {};
      const k = setup({ metin: "Sıkıldın anladığım kadarıyla" });
      k.stt.bitir.mockImplementationOnce(() => new Promise<string>((r) => (resolve = r)));
      await k.oturum.client({ t: "basla", pencere: false });
      const done = k.oturum.client({ t: "bitti" });
      await k.oturum.client({ t: "basla", pencere: true });
      resolve("Sıkıldın anladığım kadarıyla");
      await done;
      expect(k.gonderilen[0]!.gizli).toBe(voiceModeInstruction("disi"));
    });
  });

  describe("sessiz cevap ([[sesli-sessiz]])", () => {
    it("koordinatör sessiz cevap verince hiçbir şey seslendirilmez, tur sessizce biter", async () => {
      const k = setup({ metin: "ya şunu bir kenara koy" });
      await k.oturum.client({ t: "basla" });
      await k.oturum.client({ t: "bitti" });
      expect(k.gonderilen[0]!.gizli).toContain("[[sesli-sessiz]]");
      k.beyin.sessiz();
      k.beyin.broadcast({ t: "durum", running: false });
      await tick();
      expect(k.seslendirilen).toEqual([]);
      expect(k.sesler).toEqual([]);
      const son = k.giden.slice(-3).map((m) => (m.t === "durum" ? `durum:${m.durum}` : m.t));
      expect(son).toEqual(["ses_bitti", "yoksayildi", "durum:dinliyor"]);
      expect(k.giden.at(-2)).toEqual({ t: "yoksayildi", neden: "sessiz" });
      expect(k.giden.some((m) => m.t === "kapat")).toBe(false);
    });

    it("bekleyen ön cevap da çalmaz", async () => {
      const k = setup({ metin: "hmm şey", earlyReply: async () => "Hemen bakıyorum." });
      await k.oturum.client({ t: "basla" });
      await k.oturum.client({ t: "bitti" });
      k.beyin.sessiz();
      await earlyReplyWindow();
      expect(k.onbellekten).toEqual([]);
      expect(k.seslendirilen).toEqual([]);
    });

    it("çalmaya başlamış ön cevap kesilir", async () => {
      let cancel: AbortSignal | null = null;
      const k = setup({ metin: "hmm şey", earlyReply: async () => "Hemen bakıyorum." });
      await k.oturum.client({ t: "basla" });
      await k.oturum.client({ t: "bitti" });
      // ön cevap seslendirmesi uzun sürsün: sessiz cevap o sırada gelir
      const o = k.oturum as unknown as { d: { onCevapSeslendir: unknown } };
      o.d.onCevapSeslendir = (_m: string, part: (b: Buffer) => void, s: AbortSignal) => {
        cancel = s;
        part(Buffer.alloc(2));
        return new Promise<number>(() => {});
      };
      await earlyReplyWindow();
      expect(k.sesler.length).toBeGreaterThan(0);
      k.beyin.sessiz();
      expect(cancel!.aborted).toBe(true);
      expect(k.giden.at(-1)).toEqual({ t: "durum", durum: "dinliyor" });
    });

    it("işaret sohbetten gelse bile seslendirilmez", async () => {
      const k = setup();
      await k.oturum.client({ t: "basla" });
      await k.oturum.client({ t: "bitti" });
      k.beyin.broadcast({
        t: "mesaj",
        item: { id: "a1", at: "", kind: "asistan", text: "[[sesli-sessiz]]", done: true },
      });
      k.beyin.broadcast({ t: "durum", running: false });
      await tick();
      expect(k.seslendirilen).toEqual([]);
    });

    it("tur yokken gelen sessiz bildirimi bir şey yapmaz", () => {
      const k = setup();
      k.beyin.sessiz();
      expect(k.giden).toEqual([]);
    });
  });

  it("tur yokken yankı sayılan söz istemciyi yeniden dinlemeye döndürür", async () => {
    const t = 0;
    const k = setup({ now: () => t, metin: "rapor hazır" });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Rapor hazır.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    // Çalma bitmeden başlayan söz: kendi sesimizin yankısı
    k.giden.length = 0;
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    expect(k.gonderilen).toHaveLength(1);
    const states = k.giden.filter((m) => m.t === "durum").map((m) => m.t === "durum" && m.durum);
    expect(states).toEqual(["yaziya", "dinliyor"]);
  });

  it("düşünmeden sonra gelen uzun cevabı ilk cümleden başlatıp sonuna kadar sırayla okur", async () => {
    const entry = "Tamam, uzun bir test cevabı veriyorum.";
    const paragraph = [
      "Sesli mod cevabı cümle cümle seslendiriyor.",
      "Her cümle tamamlanınca sıraya giriyor.",
      "Sıradaki cümle bir öncekinin sesi bitince çalıyor.",
      "Böylece uzun metin de kesilmeden okunuyor.",
      "Boş satırlar yalnızca paragraf ayracı sayılıyor.",
      "Markdown olmadığı için metin olduğu gibi okunuyor.",
    ];
    const closing = "Test burada bitiyor.";
    const full = `${entry}

${paragraph.join(" ")}

${closing}`;
    // Seslendirme gerçek TTS gibi bir süre sürer: sıra korunmalı, hiçbir parça atlanmamalı.
    const requests: { m: string; bitir: () => void }[] = [];
    const k = setup({
      metin: "uzun bir test cevabı ver",
      voice: (m, part) =>
        new Promise((r) => {
          requests.push({ m, bitir: () => (part(Buffer.alloc(4)), r(4)) });
        }),
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({ t: "mesaj", item: { id: "u1", at: "", kind: "kullanici", text: "uzun" } });
    // Model önce düşünür: düşünme bloğu turun parçasıdır, turu bitirmez.
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "d1", at: "", kind: "dusunme", text: "", done: false },
    });
    k.beyin.broadcast({ t: "parca", id: "d1", text: "Uzun bir cevap yazmalıyım." });
    k.beyin.broadcast({
      t: "mesaj",
      item: {
        id: "d1",
        at: "",
        kind: "dusunme",
        text: "Uzun bir cevap yazmalıyım.",
        done: true,
      },
    });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "", done: false },
    });
    // İlk cümle biter bitmez (metnin geri kalanı gelmeden) seslendirmeye gider.
    k.beyin.broadcast({
      t: "parca",
      id: "a1",
      text: `${entry}

Sesli mod`,
    });
    await tick();
    expect(requests.map((i) => i.m)).toEqual([entry]);
    expect(k.giden.some((m) => m.t === "ses_bitti")).toBe(false);
    // Kalan metin küçük parçalar hâlinde akar.
    const remaining = full.slice(
      `${entry}

Sesli mod`.length,
    );
    for (let i = 0; i < remaining.length; i += 17) {
      k.beyin.broadcast({ t: "parca", id: "a1", text: remaining.slice(i, i + 17) });
    }
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: full, done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    // Her seslendirme bitince sıradaki başlar.
    for (let i = 0; i < 20 && requests.length; i++) {
      const order = requests.shift()!;
      order.bitir();
      await tick();
      k.seslendirilen.push(order.m);
    }
    expect(k.seslendirilen.join(" ")).toBe(`${entry} ${paragraph.join(" ")} ${closing}`);
    expect(k.seslendirilen.at(-1)).toBe(closing);
    expect(k.sesler).toHaveLength(k.seslendirilen.length);
    const rounds = k.giden.map((m) => (m.t === "durum" ? `durum:${m.durum}` : m.t));
    expect(rounds.slice(-2)).toEqual(["ses_bitti", "durum:dinliyor"]);
  });

  it("soru ve sonuç kartı da turu bitirmez; kullanıcı ve ekip öğesi bitirir", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({ t: "mesaj", item: { id: "u1", at: "", kind: "kullanici", text: "rapor" } });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "s1", at: "", kind: "sonuc", text: "", title: "Rapor", items: [] },
    });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Rapor hazır." },
    });
    await tick();
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "e1", at: "", kind: "ekip", text: "x", from: "c1" },
    });
    await tick();
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a2", at: "", kind: "asistan", text: "Yazılı cevap." },
    });
    await tick();
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
    expect(k.giden.some((m) => m.t === "ses_bitti")).toBe(true);
  });
});

describe("SesOturumu sesli bildirim", () => {
  const waitEnd = () => new Promise((r) => setTimeout(r, 600));
  const teamLike = (id: string, text: string) =>
    ({ t: "mesaj", item: { id, at: "", kind: "ekip", from: "calisan1", text: text } }) as const;

  it("tur yokken gelen bildirimi kendi turunda seslendirir; mod açık bilgisi beyne gider", async () => {
    const k = setup();
    expect(k.beyin.voiceOpen).toBe(1);
    k.beyin.broadcastNotification("Envanter işi bitti efendim.");
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Envanter işi bitti efendim."]);
    const tur = k.giden.find((m) => m.t === "bildirim");
    expect(tur).toEqual({ t: "bildirim", tur: 1, yenile: true });
    expect(k.giden.map((m) => m.t)).toEqual(
      expect.arrayContaining(["bildirim", "cevap", "ses_bas", "ses_bitti"]),
    );
    expect(k.giden.at(-1)).toMatchObject({ t: "durum", durum: "dinliyor" });
    expect(k.sesler.every((s) => s.tur === 1)).toBe(true);
    // Bildirim turu koordinatörün hız ayarına ve sözlerine dokunmaz.
    expect(k.gonderilen).toEqual([]);
    k.oturum.kapat();
    expect(k.beyin.voiceOpen).toBe(0);
  });

  it("bildirim cümlesindeki yol ve kod okunmaz; yalnız okunmazdan oluşan bildirim tur açmaz", async () => {
    const k = setup();
    k.beyin.broadcastNotification(
      "Rapor C:\\Workspace\\teslim\\rapor.pdf klasöründe hazır efendim.",
    );
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Rapor klasöründe hazır efendim."]);
    const k2 = setup();
    k2.beyin.broadcastNotification("Commit: 3f9c2ab1");
    await tick();
    await tick();
    expect(k2.seslendirilen).toEqual([]);
    expect(k2.giden.some((m) => m.t === "bildirim")).toBe(false);
  });

  it("bildirimsiz iç cevap (çalışana pas, ara durum) sessiz geçer", async () => {
    const k = setup();
    k.beyin.broadcast(teamLike("e1", "Ara durum: ilk taslak hazır."));
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Tamam, devam etsin.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual([]);
    expect(k.giden.some((m) => m.t === "bildirim" || m.t === "ses_bas")).toBe(false);
  });

  it("Ali konuşurken bekler; söz yanlış alarm çıkınca okunur", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    k.beyin.broadcastNotification("Envanter bitti.");
    await tick();
    expect(k.seslendirilen).toEqual([]);
    await k.oturum.client({ t: "iptal" });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Envanter bitti."]);
  });

  it("Ali'nin sözü tur açarsa bildirim o cevap bitip sesi susunca okunur", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    k.beyin.broadcastNotification("Envanter bitti.");
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "k1", at: "", kind: "kullanici", text: "rapor ne durumda", voice: true },
    });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Rapor hazır.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await tick();
    // Cevap okundu; bildirim istemcideki son ses (yankı payı) bitene dek bekler.
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
    await waitEnd();
    expect(k.seslendirilen).toEqual(["Rapor hazır.", "Envanter bitti."]);
    const rounds = k.giden.filter((m) => m.t === "ses_bas").map((m) => m.tur);
    expect(rounds).toEqual([1, 2]);
  });

  it("asistan konuşurken gelen ekip sonucunun bildirimi sesli cevaptan sonra okunur", async () => {
    let release: () => void = () => {};
    const voiced: string[] = [];
    const k = setup({
      voice: async (m, part) => {
        voiced.push(m);
        part(Buffer.alloc(4));
        if (m === "Bakıyorum.") await new Promise<void>((r) => (release = r));
        return 4;
      },
    });
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "k1", at: "", kind: "kullanici", text: "rapor ne durumda", voice: true },
    });
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Bakıyorum.", done: true },
    });
    await tick();
    // "Bakıyorum." çalarken çalışan sonucu gelir, koordinatör bildirimli cevap verir.
    k.beyin.broadcast(teamLike("e1", "Envanter bitti, testler geçti."));
    k.beyin.broadcastNotification("Envanter işi bitti efendim.");
    await tick();
    expect(voiced).toEqual(["Bakıyorum."]);
    release();
    await tick();
    await waitEnd();
    expect(voiced).toEqual(["Bakıyorum.", "Envanter işi bitti efendim."]);
  });

  it("sesli turun kendi cevabındaki işaret ayrıca okunmaz (cevap zaten seslendiriliyor)", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcastNotification("Rapor hazır.");
    k.beyin.broadcast({
      t: "mesaj",
      item: { id: "a1", at: "", kind: "asistan", text: "Rapor hazır.", done: true },
    });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    await waitEnd();
    expect(k.seslendirilen).toEqual(["Rapor hazır."]);
  });

  it("biriken bildirimler tek turda sırayla okunur; fazlası tek cümleyle sayılır", async () => {
    const k = setup();
    await k.oturum.client({ t: "basla" });
    for (const m of ["Bir bitti.", "İki bitti.", "Üç bitti.", "Dört bitti."])
      k.beyin.broadcastNotification(m);
    await k.oturum.client({ t: "iptal" });
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual([
      "Bir bitti.",
      "İki bitti.",
      "Üç bitti.",
      "Ayrıca 1 bildirim daha var, ayrıntısı ekranda.",
    ]);
    expect(k.giden.filter((m) => m.t === "bildirim")).toHaveLength(1);
  });

  it("araya girme bildirimi keser; koordinatör durdurulmaz", async () => {
    const k = setup({
      voice: (_m, part, signal) =>
        new Promise((r) => {
          part(Buffer.alloc(4));
          signal.addEventListener("abort", () => r(4));
        }),
    });
    k.beyin.broadcastNotification("Envanter bitti.");
    await tick();
    await k.oturum.client({ t: "kes" });
    expect(k.giden.filter((m) => m.t === "ses_bitti")).toHaveLength(1);
    expect(k.beyin.stopTurn).not.toHaveBeenCalled();
  });

  it("Ali'nin son sözünden 5 dk sonra bildirim okunur ama kapanma sayacını yenilemez", async () => {
    let now = 1_000_000;
    const k = setup({ now: () => now });
    now += NOTIFICATION_REFRESH_CEILING_MS - 1000;
    k.beyin.broadcastNotification("Bir bitti.");
    await tick();
    await tick();
    expect(k.giden.filter((m) => m.t === "bildirim").at(-1)).toMatchObject({ yenile: true });
    now += 60_000;
    k.beyin.broadcastNotification("İki bitti.");
    await tick();
    await tick();
    expect(k.seslendirilen).toEqual(["Bir bitti.", "İki bitti."]);
    expect(k.giden.filter((m) => m.t === "bildirim").at(-1)).toMatchObject({ yenile: false });
    // Ali yeniden konuşunca tavan baştan sayılır.
    await k.oturum.client({ t: "basla" });
    await k.oturum.client({ t: "bitti" });
    k.beyin.broadcast({ t: "durum", running: false });
    await tick();
    now += 10_000;
    k.beyin.broadcastNotification("Üç bitti.");
    await tick();
    await tick();
    expect(k.giden.filter((m) => m.t === "bildirim").at(-1)).toMatchObject({ yenile: true });
  });

  it("çok bekleyen bildirim okunmaz (yazılısı ekranda)", async () => {
    let now = 1_000_000;
    const k = setup({ now: () => now });
    await k.oturum.client({ t: "basla" });
    k.beyin.broadcastNotification("Eski haber.");
    now += NOTIFICATION_LIFETIME_MS + 1;
    await k.oturum.client({ t: "iptal" });
    await tick();
    expect(k.seslendirilen).toEqual([]);
  });
});
