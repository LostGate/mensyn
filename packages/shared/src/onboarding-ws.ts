// Karşılama akışının son adımı (onboarding interview): koordinatörle kısa sohbet. Sohbet ws yolunu
// (/sohbet) `?kip=onboarding` sorgusuyla kullanır; uzak erişimde (tailscale serve) ayrı yol gerekmez.
// Her tur durumsuzdur: istemci cevapların özetini ve o ana dek konuşmayı yollar, sunucu tek bir
// model çağrısıyla sıradaki soruyu ya da son profil metnini döner.
import { CHAT_WS_PATH } from "./sohbet-ws";

export const ONBOARDING_KIP = "onboarding";

/** En çok kaç kullanıcı cevabından sonra profil yazılır (sohbet kısa kalsın). */
export const ONBOARDING_MAX_USER_TURNS = 3;

export function onboardingPath(): string {
  return `${CHAT_WS_PATH}?kip=${ONBOARDING_KIP}`;
}

export function isOnboardingRequest(url: string | undefined): boolean {
  const u = new URL(url ?? "/", "http://x");
  return u.pathname === CHAT_WS_PATH && u.searchParams.get("kip") === ONBOARDING_KIP;
}

export type OnboardingLang = "en" | "tr";

export interface OnboardingChatMessage {
  role: "assistant" | "user";
  text: string;
}

/** İstemci → sunucu */
export type OnboardingClientMessage = {
  t: "turn";
  lang: OnboardingLang;
  /** Akışta verilen cevapların düz metin özeti. */
  answers: string;
  /** Var olan profil (yeniden başlatmada korunur, üstüne eklenir). */
  existingProfile: string;
  history: OnboardingChatMessage[];
  /** Kullanıcı soruları atladı: hemen profili yaz. */
  finish?: boolean;
};

/** Sunucu → istemci */
export type OnboardingServerMessage =
  | { t: "reply"; text: string; profile: string | null }
  | { t: "error"; message: string };

const MAX_TEXT = 4000;
const MAX_PROFILE = 40_000;
const MAX_HISTORY = 12;

export function parseOnboardingClientMessage(raw: string): OnboardingClientMessage | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.t !== "turn") return null;
    if (typeof m.answers !== "string" || typeof m.existingProfile !== "string") return null;
    if (!Array.isArray(m.history) || m.history.length > MAX_HISTORY) return null;
    const history: OnboardingChatMessage[] = [];
    for (const h of m.history as unknown[]) {
      const x = h as Record<string, unknown>;
      if ((x.role !== "assistant" && x.role !== "user") || typeof x.text !== "string") return null;
      history.push({ role: x.role, text: x.text.slice(0, MAX_TEXT) });
    }
    return {
      t: "turn",
      lang: m.lang === "tr" ? "tr" : "en",
      answers: m.answers.slice(0, MAX_TEXT),
      existingProfile: m.existingProfile.slice(0, MAX_PROFILE),
      history,
      ...(m.finish === true ? { finish: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Model cevabını ayırır: `<profile>…</profile>` bloğu varsa profil odur, gerisi sohbet metnidir.
 * Kapanış etiketi eksikse blok sonuna dek profil sayılır.
 */
export function splitProfileReply(raw: string): { text: string; profile: string | null } {
  const start = raw.indexOf("<profile>");
  if (start < 0) return { text: raw.trim(), profile: null };
  const end = raw.indexOf("</profile>", start);
  const profile = raw.slice(start + "<profile>".length, end < 0 ? undefined : end).trim();
  const text = (raw.slice(0, start) + (end < 0 ? "" : raw.slice(end + "</profile>".length))).trim();
  return { text, profile: profile || null };
}
