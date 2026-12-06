// Karşılama akışının metinleri. Akış içinde dil anında değişir (sayfa yenilenmez), bu yüzden genel
// `metinler` yerine iki dilli yerel sözlük kullanılır; seçilen dil sonda arayüz diline yazılır.
import type { OnboardingLang } from "@/lib/onboarding/flow";
import { onboardingTr } from "@/lib/strings-onboarding";
import { onboardingEn, type OnboardingStrings } from "@/lib/strings-onboarding-en";

export type { OnboardingStrings };

export const ONBOARDING_STRINGS: Record<OnboardingLang, OnboardingStrings> = {
  en: onboardingEn,
  tr: onboardingTr,
};
