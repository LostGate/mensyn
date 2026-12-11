// Koordinatörden koordinatöre mesaj yönlendirmesi (2026-11-30 olayı): Video Studio koordinatörü Shop
// E-Ticaret işini `SendMessage → koordinator` ile `[magaza-projesi]` etiketiyle gönderdi. Mesaj Claude
// Code'un oturumlar arası kanalıyla genel koordinatörün sohbetine, kullanıcı'yle süren sesli konuşmanın
// ortasına düştü; genel oturum işi bir çalışana verdi, sistem kopyasını Shop oturumuna da iletti ve
// Shop oturumu aynı işi ikinci bir çalışana verdi.
//
// Kural (koddan, istem metninden bağımsız): koordinatör oturumunun başka bir koordinatöre yazdığı her
// SendMessage kancada durdurulur ve sistem içinden hedef oturumun girdi kuyruğuna verilir. Hedef:
// mesajın `[<proje>]` etiketi kendi oturumu olan bir projeyi gösteriyorsa o proje; değilse adres
// (`koordinator-<proje>`); ikisi de yoksa ya da proje genel koordinatöre katılmışsa genel oturum.
// Böylece (1) iş tek bir oturuma gider, (2) kapalı oturum açılır, adres kaybolmaz, (3) hedef oturum
// meşgul ya da sesli moddaysa mesaj bekletilir (KoordinatorOturumu.koordinatorMesaji).
import { isGeneralCoordinator, roleIdentity } from "@workspace/shared";
import { type TaskOwner, coordinatorProject } from "./task-owner";
import { address } from "@workspace/shared";

export type CoordinatorRedirect =
  /** Koordinatöre gitmiyor (çalışan, uds: adresi) ya da kendi oturumuna: SendMessage olduğu gibi. */
  | { tur: "dokunma" }
  /** Sistem içinden ilet; `hedef` proje slug'ı, null = genel oturum. */
  | { tur: "ilet"; target: string | null };

export interface RedirectInput {
  /** Gönderen oturumun projesi (null = genel). */
  kaynak: string | null;
  /** SendMessage `to` alanı. */
  to: string;
  message: string;
  /** Kendi koordinatör oturumu olan (ya da genel koordinatöre katılan) kayıtlı proje mi. */
  projectExists: (slug: string) => boolean;
  /** Deneme yığınının oturum adı öneki (WORKSPACE_SESSION_PREFIX). */
  prefix?: string;
}

/** Mesajın başındaki ilk `[<proje>]` etiketi; `[#94]`, `[Kuyruk #3]` gibi etiketler sayılmaz. */
function labels(text: string): string[] {
  const head = /^\s*((?:\[[^\]\n]*\]\s*)*)/.exec(text)?.[1] ?? "";
  return [...head.matchAll(/\[([a-z0-9][a-z0-9._-]*)\]/gi)].map((m) => m[1]!.toLowerCase());
}

export function redirectCoordinator(g: RedirectInput): CoordinatorRedirect {
  let to = g.to.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
  if (/^uds:/i.test(to)) return { tur: "dokunma" };
  if (g.prefix && to.startsWith(g.prefix)) to = to.slice(g.prefix.length);
  const address = /^koordinator(?:-([a-z0-9._-]+))?$/i.exec(to);
  if (!address) return { tur: "dokunma" };
  const addressProject = address[1]?.toLowerCase() ?? null;
  const resolve = (slug: string | null): string | null =>
    slug && (g.projectExists(slug) || isGeneralCoordinator(slug)) && !isGeneralCoordinator(slug)
      ? slug
      : null;
  const addressTarget =
    addressProject && g.projectExists(addressProject) ? resolve(addressProject) : null;
  // Etiket adresten önce gelir: "koordinator"a yazılmış `[magaza-projesi]` işi Shop'indir. Gönderenin
  // kendi etiketi ("[video-projesi] Genel'e not") hedef değildir: o zaman adres geçerlidir.
  const label = labels(g.message).find(
    (e) => (g.projectExists(e) || isGeneralCoordinator(e)) && resolve(e) !== g.kaynak,
  );
  const target = label !== undefined ? resolve(label) : addressTarget;
  if (target === g.kaynak) return { tur: "dokunma" };
  return { tur: "ilet", target: target };
}

/** Kancanın SendMessage'ı durdururken modele gösterdiği açıklama (hata değil, teslim bilgisi). */
export function forwardedReason(targetName: string, held: boolean): string {
  return (
    `Mensyn: this is not an error, the message was delivered. Messages between coordinators are not ` +
    `sent with SendMessage; the system forwarded it directly to the chat of ${targetName}` +
    (held
      ? " (that session is busy or in a voice conversation right now; it will read it when its turn ends)"
      : "") +
    ". Do not send it again; tell " +
    address() +
    " briefly which project you forwarded it to, the work runs there."
  );
}

/**
 * Onay kartının koordinatöre giden mesajı hangi oturuma: kartı açan rolün işini veren koordinatör
 * (iş sahibi kaydı; kartın deposu başka projenin olabilir), kayıt yoksa kartın projesi.
 */
export function approvalTargetProject(
  opener: string | null | undefined,
  project: string | null | undefined,
  owners: Record<string, TaskOwner>,
): string | null {
  const owner = opener ? owners[roleIdentity(opener)] : undefined;
  return owner ? coordinatorProject(owner.coordinator) : (project ?? null);
}
