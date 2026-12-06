// Son konuşulan proje: sohbet ekranı hangi projeyle açıksa çerezde saklanır (uygulama yeniden açılınca da
// geçerli). Başka sayfadan sohbete dönülünce o proje seçili gelir; sesli mod başka sayfadayken de o projenin
// oturumuna bağlanır. "Tüm projeler" sohbet ekranında açıkça seçilince (aynı sayfadan proje bağlantısız
// gelinince) genel kalır ve saklanır.

import { isGeneralCoordinator } from "@workspace/shared";

export const LAST_PROJECT_COOKIE = "ws-son-proje";
/** Çerezde genel oturum (Tüm projeler) değeri. */
export const GENERAL = "genel";

/** Çerez değerinden proje: geçersiz/boş ya da ayrı koordinatörü olmayan proje (Workspace) → yok (genel). */
export function cookieProject(value: string | undefined | null): string | null {
  if (!value || value === GENERAL || isGeneralCoordinator(value)) return null;
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(value) ? value : null;
}

/**
 * Sohbet sayfasında gösterilecek proje. `?proje=` varsa odur; yoksa sohbet ekranının kendisinden
 * gelindiyse (Tüm projeler seçildi) genel, başka sayfadan ya da uygulama açılışında son proje.
 */
export function chatProject(o: {
  param: string | undefined;
  referer: string | null;
  cerez: string | undefined;
}): string | null {
  if (o.param) return o.param;
  if (o.referer) {
    try {
      if (new URL(o.referer).pathname === "/") return null;
    } catch {
      // bozuk referer: yok say
    }
  }
  return cookieProject(o.cerez);
}

/** Tarayıcıda son projeyi yazar (1 yıl). */
export function writeLastProject(slug: string | null): void {
  document.cookie = `${LAST_PROJECT_COOKIE}=${slug ?? GENERAL}; path=/; max-age=31536000; samesite=lax`;
}

/** Tarayıcıda son projeyi okur (yoksa genel: null). */
export function readLastProject(): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${LAST_PROJECT_COOKIE}=([^;]*)`));
  return cookieProject(m?.[1]);
}
