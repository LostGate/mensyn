// Telefonda ekip terminali: tam ekran tek terminal (/ekip/terminal/<rol>) ve dokunmatik tuş çubuğu (saf).
import { roleIdentity } from "@workspace/shared";
import { terminalKeyText } from "./strings-lib";

/** Telefonda tek terminal sayfası. "/terminal" kökü kullanılmaz: tailscale serve onu ws sunucusuna yönlendirir. */
export const mobileTerminalAddress = (role: string) => `/ekip/terminal/${encodeURIComponent(role)}`;

/**
 * Ana sayfaya ?terminal=<rol> ya da ?odak=<rol> ile gelindiyse (ofis üye kartı "Terminale git")
 * telefonda gidilecek adres; ızgara telefonda gizli olduğundan tek terminal sayfası açılır.
 */
export function mobileTerminalDirection(
  target: string | undefined,
  roles: readonly { id: string }[],
): string | null {
  const id = target ? roleIdentity(target) : undefined; // eski uzman adıyla kaydedilmiş bağlantılar
  return id && roles.some((r) => r.id === id) ? mobileTerminalAddress(id) : null;
}

export interface Key {
  ad: string;
  /** Terminale giden ham bayt dizisi. */
  veri: string;
  /** Erişilebilir ad. */
  etiket: string;
  emphasis?: "evet" | "hayir";
}

/**
 * İzin isteğinde Claude Code seçenekleri numaralıdır (1 = Evet); Esc isteği reddeder.
 * Oklar ve Enter seçim listesinde gezinmek için.
 */
export const KEYS: readonly Key[] = [
  // Metinler o anki arayüz dilinde (getter: dizi modül yüklenirken tek dile donmasın).
  {
    get ad() {
      return terminalKeyText.yes;
    },
    veri: "1",
    get etiket() {
      return terminalKeyText.yesLabel;
    },
    emphasis: "evet",
  },
  {
    get ad() {
      return terminalKeyText.no;
    },
    veri: "\x1b",
    get etiket() {
      return terminalKeyText.noLabel;
    },
    emphasis: "hayir",
  },
  {
    ad: "↑",
    veri: "\x1b[A",
    get etiket() {
      return terminalKeyText.up;
    },
  },
  {
    ad: "↓",
    veri: "\x1b[B",
    get etiket() {
      return terminalKeyText.down;
    },
  },
  { ad: "Enter", veri: "\r", etiket: "Enter" },
];
