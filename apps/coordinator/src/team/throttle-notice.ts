// Boşta kalıp ağır iş slotunu bırakan nazik işinin bildirimi (2026-11-02, packages/nazik/idle.mjs):
// nazik sıra girişine `birakti` yazar; bu döngü yeni bırakmayı görünce koordinatöre (işin projesinin
// oturumuna) ve işi başlatan üyenin terminaline tek satır gönderir. Başlatan oturum kapanmışsa üyeye
// gitmez. Her bırakma bir kez bildirilir; koordinatör yeniden başlarsa eski bırakmalar tekrar gitmez.
import {
  releasedEntries,
  entries,
  readableLabel,
  type SiraGirisi,
} from "@workspace/nazik/queue.mjs";
import { durationText } from "@workspace/nazik/focus.mjs";
import { roleLabel } from "@workspace/shared";
import { processAlive } from "./throttle-queue";

/** Açılışta bundan eski bırakmalar bildirilmez (önceki süreç bildirmişti). */
export const OLD_RELEASING_MS = 5 * 60_000;

export interface ThrottleNotificationDependency {
  /** Koordinatöre: proje = sıra girişindeki depo/proje adı (yoksa undefined). */
  coordinator: (project: string | undefined, text: string) => void;
  /** Üyenin terminaline; gönderilemezse false. */
  toMember: (role: string, text: string) => boolean;
  /** Mesaj alabilen üye rolleri (terminaller). */
  roles: string[];
  dir?: string;
  alive?: (pid: number) => boolean;
  now?: () => number;
}

const name = (g: SiraGirisi) => g.etiket || readableLabel(g.cmd);
const reason = (g: SiraGirisi) =>
  `${g.bostaMs ? `${durationText(g.bostaMs)} ` : ""}used no CPU and produced no output`;

/** Koordinatöre giden satır (saf). */
export function coordinatorText(g: SiraGirisi): string {
  const label = g.rol ? roleLabel(g.rol) : "";
  const who = [
    !g.rol ? "starter unknown" : label === g.rol ? label : `${label} (${g.rol})`,
    g.proje,
  ]
    .filter(Boolean)
    .join(" · ");
  const later = g.sahipOldu
    ? "the session that started it is closed (orphaned job); close it if not needed"
    : "if the command never ends, have its owner close it";
  return `Nazik: "${name(g)}" (${who}, PID ${g.pid}) ${reason(g)} and released the heavy-job slot; the job was not closed, the next job can start. ${later}: nazik durdur ${g.pid}`;
}

/** İşi başlatan üyeye giden satır (saf). */
export function ownerText(g: SiraGirisi): string {
  return `[nazik] The "${name(g)}" you started (PID ${g.pid}${g.proje ? `, ${g.proje}` : ""}) ${reason(g)} and released the heavy-job slot (the job was not closed). If it is a test server, start it without nazik; if you are done with it, close it: nazik durdur ${g.pid}`;
}

export class ThrottleNotifier {
  private gorulen = new Set<string>();
  private ilk = true;

  constructor(private readonly d: ThrottleNotificationDependency) {}

  /** Yeni bırakmaları bildirir; bildirilen girişleri döner. */
  tick(): SiraGirisi[] {
    const now = this.d.now?.() ?? Date.now();
    const alive = this.d.alive ?? processAlive;
    const releaser = releasedEntries(entries(this.d.dir).filter((g) => alive(g.pid)));
    const keys = new Set<string>();
    const fresh: SiraGirisi[] = [];
    for (const g of releaser) {
      const k = `${g.dosya}|${g.birakti}`;
      keys.add(k);
      if (this.gorulen.has(k)) continue;
      this.gorulen.add(k);
      if (this.ilk && now - Date.parse(g.birakti ?? "") > OLD_RELEASING_MS) continue;
      fresh.push(g);
    }
    // geri alınan ya da biten işin anahtarı düşer (yeniden bırakırsa yeniden bildirilir)
    for (const k of this.gorulen) if (!keys.has(k)) this.gorulen.delete(k);
    this.ilk = false;
    for (const g of fresh) {
      this.d.coordinator(g.proje, coordinatorText(g));
      if (g.rol && !g.sahipOldu && g.sahip !== "kullanici" && this.d.roles.includes(g.rol))
        this.d.toMember(g.rol, ownerText(g));
    }
    return fresh;
  }
}
