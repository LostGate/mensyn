// Dikte (konuşmayı yazıya çevirme): sesli modun ws yolunu (/ses) `?kip=dikte` sorgusuyla kullanır;
// uzak erişimde (tailscale serve) ayrı yol açmaya gerek kalmaz. Yazıya çevirme aynı Scribe hattıdır,
// koordinatöre bir şey gitmez. İstemci 16 kHz mono PCM16 parçalarını ikili çerçeve olarak yollar.
import { VOICE_WS_PATH, type VoiceErrorType } from "./ses-ws";

export const DICTATION_MODE = "dikte";

/** Dikte bağlantısının yolu: `/ses?kip=dikte`. */
export function dictationPath(): string {
  return `${VOICE_WS_PATH}?kip=${DICTATION_MODE}`;
}

/** İstek adresi bir dikte bağlantısı mı (`/ses?kip=dikte`). */
export function isDictationRequest(url: string | undefined): boolean {
  const u = new URL(url ?? "/", "http://x");
  return u.pathname === VOICE_WS_PATH && u.searchParams.get("kip") === DICTATION_MODE;
}

/** Sunucu → istemci */
export type DictationServerMessage =
  /** Bağlanınca: yazıya çevirme servisi (ses anahtarı) var mı. */
  | { t: "hazir"; etkin: boolean }
  /** Konuşurken ara yazı (değişebilir). */
  | { t: "kismi"; metin: string }
  /** Kesinleşen metin; boşsa bir şey anlaşılmadı. */
  | { t: "metin"; metin: string }
  | { t: "hata"; tur: VoiceErrorType; mesaj: string };

/** İstemci → sunucu (ikili çerçeveler hariç). */
export type DictationClientMessage = { t: "basla" } | { t: "bitti" } | { t: "iptal" };

export function dictationMessageResolve(raw: string): DictationClientMessage | null {
  try {
    const m = JSON.parse(raw) as { t?: unknown };
    if (m.t === "basla" || m.t === "bitti" || m.t === "iptal") return { t: m.t };
  } catch {
    // geçersiz ileti yok sayılır
  }
  return null;
}
