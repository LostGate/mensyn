// Dikte bağlantısı (/ses?kip=dikte): sesli modun yazıya çevirme hattını (Scribe, SozOturumu) tek başına
// kullanır. Metin istemciye döner, koordinatöre gitmez; kendiliğinden gönderilmez.
import type { WebSocket } from "ws";
import {
  dictationMessageResolve,
  type DictationServerMessage,
  type VoiceErrorType,
} from "@workspace/shared";
import type { Logger } from "../logger";
import { VoiceError, WordSession, voiceKey } from "./elevenlabs";

/** Tek ikili çerçevenin üst sınırı (≈ 3 sn ses). */
const DICTATION_FRAME_MAX = 16_000 * 2 * 3;

export interface DictationWord {
  gonder(pcm: Buffer): void;
  bitir(timeoutMs?: number): Promise<string>;
  kapat(): void;
}

type WsLike = Pick<WebSocket, "send" | "on" | "readyState" | "OPEN">;

export function dictationConnection(
  ws: WsLike,
  deps: {
    log: Pick<Logger, "warn">;
    /** Testler için; varsayılan Scribe oturumu. */
    soz?: (partial: (text: string) => void) => DictationWord;
    hasKey?: () => boolean;
  },
): void {
  const newWord = deps.soz ?? ((partial) => new WordSession(partial));
  const hasKey = deps.hasKey ?? (() => voiceKey() !== null);
  const sendChunk = (m: DictationServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  const error = (err: unknown) => {
    const tur: VoiceErrorType = err instanceof VoiceError ? err.tur : "diger";
    const message = err instanceof Error ? err.message : String(err);
    deps.log.warn({ hata: message }, "dictation could not be transcribed");
    sendChunk({ t: "hata", tur, mesaj: message });
  };
  let word: DictationWord | null = null;

  sendChunk({ t: "hazir", etkin: hasKey() });
  ws.on("message", (data: unknown, isBinary: boolean) => {
    if (isBinary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (word && buf.length <= DICTATION_FRAME_MAX && buf.length % 2 === 0) word.gonder(buf);
      return;
    }
    const m = dictationMessageResolve(String(data));
    if (!m) return;
    if (m.t === "basla") {
      word?.kapat();
      word = null;
      try {
        word = newWord((text) => sendChunk({ t: "kismi", metin: text }));
      } catch (err) {
        error(err);
      }
    } else if (m.t === "bitti") {
      const o = word;
      word = null;
      if (!o) return;
      o.bitir().then((text) => sendChunk({ t: "metin", metin: text }), error);
    } else {
      word?.kapat();
      word = null;
    }
  });
  ws.on("close", () => {
    word?.kapat();
    word = null;
  });
}
