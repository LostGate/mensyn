// /ses ws bağlantısı: çerçeveleri SesOturumu'na bağlar. Kredi 30 sn önbellekle okunur ve arayüzün
// Kullanım sayfası için `ses.kredi` ayarına yazılır.
import { DiagnoseRecord } from "./diagnostic-log";
import type { WebSocket } from "ws";
import { type Db, readSetting, writeSetting } from "@workspace/db";
import type { VoiceClientMessage, VoiceCredit } from "@workspace/shared";
import type { Logger } from "../logger";
import { WordSession, readCredit, voiceKey, voiceId, voice } from "./elevenlabs";
import type { Orientation } from "./sentence";
import type { EarlyResponder } from "./early-reply";
import { voiceCached } from "./cache";
import { VoiceSession, creditRecord, type VoiceBrain } from "./voice-session";
import { VOICE_CREDIT_KEY } from "@workspace/shared";

const CREDIT_CACHE_MS = 30_000;
/** Konuşurken gelen tek ikili çerçevenin üst sınırı (≈ 3 sn ses). */
const VOICE_FRAME_MAX = 16_000 * 2 * 3;

export class VoiceCreditCache {
  private son: { k: VoiceCredit; at: number } | null = null;
  private suren: Promise<VoiceCredit | null> | null = null;

  constructor(
    private readonly db: Db,
    private readonly log: Logger,
  ) {}

  /** Son bilinen (DB'deki) kredi; ağ isteği yapmaz. */
  known(): VoiceCredit | null {
    if (this.son) return this.son.k;
    const raw = readSetting(this.db, VOICE_CREDIT_KEY);
    try {
      return raw !== undefined ? (JSON.parse(raw) as VoiceCredit) : null;
    } catch {
      return null;
    }
  }

  async oku(force = false): Promise<VoiceCredit | null> {
    if (!voiceKey()) return null;
    if (!force && this.son && Date.now() - this.son.at < CREDIT_CACHE_MS) return this.son.k;
    this.suren ??= readCredit()
      .then((k) => {
        const record = creditRecord(k);
        this.son = { k: record, at: Date.now() };
        const value = JSON.stringify(record);
        writeSetting(this.db, VOICE_CREDIT_KEY, value);
        return record;
      })
      .catch((err: Error) => {
        this.log.warn({ hata: err.message }, "voice credit could not be read");
        return this.known();
      })
      .finally(() => {
        this.suren = null;
      });
    return this.suren;
  }
}

export function parseVoiceMessage(raw: string): VoiceClientMessage | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.t === "basla") {
      return typeof m.pencere === "boolean" ? { t: "basla", pencere: m.pencere } : { t: "basla" };
    }
    if (m.t === "bitti" || m.t === "iptal" || m.t === "kes") {
      return { t: m.t };
    }
    if (m.t === "olcum" && typeof m.ilkSesMs === "number" && Number.isFinite(m.ilkSesMs)) {
      return { t: "olcum", ilkSesMs: m.ilkSesMs };
    }
    if (m.t === "tani" && typeof m.acik === "boolean") return { t: "tani", acik: m.acik };
    if (m.t === "dogrulama" && typeof m.acik === "boolean") return { t: "dogrulama", acik: m.acik };
    if (m.t === "konusmaci" && typeof m.uygun === "boolean") {
      const b =
        typeof m.benzerlik === "number" && Number.isFinite(m.benzerlik) ? m.benzerlik : null;
      return { t: "konusmaci", uygun: m.uygun, benzerlik: b };
    }
  } catch {
    // geçersiz ileti yok sayılır
  }
  return null;
}

let openConnection = 0;

/** Açık sesli mod bağlantısı sayısı (sesli konuşma sürerken canlı güncelleme ertelenir). */
export function openVoiceConnections(): number {
  return openConnection;
}

export function voiceConnection(
  ws: WebSocket,
  brain: VoiceBrain,
  deps: {
    log: Logger;
    kredi: VoiceCreditCache;
    /** Hızlı ön cevap (Haiku); verilmezse ön cevap yok. */
    earlyReply?: EarlyResponder;
    /** Ön cevap sesleri için önbellek klasörü. */
    cache?: string;
    /** Tanı modu kayıtları (veri\ses-kayit). */
    diagnoseFolder?: string;
  },
): void {
  const sendChunk = (m: unknown) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  const session = new VoiceSession({
    beyin: brain,
    log: deps.log,
    sendChunk: sendChunk,
    sendVoice: (tur, pcm) => {
      if (ws.readyState !== ws.OPEN) return;
      const title = Buffer.alloc(4);
      title.writeUInt32LE(tur);
      ws.send(Buffer.concat([title, pcm]), { binary: true });
    },
    soz: (partial) => new WordSession(partial),
    voice: voice,
    kredi: () => deps.kredi.oku(),
    ...(deps.diagnoseFolder ? { tani: new DiagnoseRecord(deps.diagnoseFolder) } : {}),
    ...(deps.earlyReply
      ? { earlyReply: (word: string, y: Orientation) => deps.earlyReply!.generate(word, y) }
      : {}),
    ...(deps.cache
      ? {
          onCevapSeslendir: voiceCached(deps.cache, voice, () => `${voiceId()}|eleven_flash_v2_5`),
        }
      : {}),
  });
  // Ön cevap oturumu, ilk söz beklemesin diye bağlanınca ısıtılır.
  deps.earlyReply?.isit();
  sendChunk({ t: "hazir", etkin: voiceKey() !== null, kredi: deps.kredi.known() });
  void deps.kredi.oku().then((k) => k && sendChunk({ t: "kredi", kredi: k }));
  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (buf.length <= VOICE_FRAME_MAX && buf.length % 2 === 0) session.voice(buf);
      return;
    }
    const m = parseVoiceMessage(String(data));
    if (m) {
      void session
        .client(m)
        .catch((err: Error) =>
          deps.log.warn({ hata: err.message }, "voice mode message could not be handled"),
        );
    }
  });
  openConnection++;
  ws.on("close", () => {
    openConnection--;
    session.kapat();
  });
}
