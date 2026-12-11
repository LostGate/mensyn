// Ekip ayarı izleyicisi (koordinatör): Ayarlar'da çalışan sayısı, modeli ya da adı değişince
// - rol → model dosyası yeniden yazılır (eski kodlu terminal sunucusu modeli oradan okur),
// - koordinatör oturumlarına tek satırlık sistem bildirimi gider (istemdeki ekip listesi oturum
//   açılışında üretilir; süren oturum yeni ekibi bu bildirimle öğrenir).
// Terminallerin açılıp kapanması terminal sunucusundadır (terminals.ts syncWithSetup).
import { modelLabel, terminalRoleList } from "@workspace/shared";

export interface TeamMemberSetting {
  id: string;
  label: string;
  model: string;
}

export function currentTeamSetting(): TeamMemberSetting[] {
  return terminalRoleList().map((r) => ({ id: r.id, label: r.label, model: r.model }));
}

/** Saf: iki ekip ayarı arasındaki fark bildirimi; fark yoksa null. */
export function teamChangeNotice(
  previous: readonly TeamMemberSetting[],
  next: readonly TeamMemberSetting[],
): string | null {
  const before = new Map(previous.map((m) => [m.id, m]));
  const after = new Map(next.map((m) => [m.id, m]));
  const name = (m: TeamMemberSetting) => `${m.label} (\`${m.id}\`)`;
  const added = next.filter((m) => !before.has(m.id));
  const removed = previous.filter((m) => !after.has(m.id));
  const remodeled = next.filter((m) => before.has(m.id) && before.get(m.id)!.model !== m.model);
  const renamed = next.filter((m) => before.has(m.id) && before.get(m.id)!.label !== m.label);
  if (!added.length && !removed.length && !remodeled.length && !renamed.length) return null;
  const parts: string[] = [];
  if (added.length)
    parts.push(
      `joined: ${added.map((m) => `${name(m)} on ${modelLabel(m.model)}`).join(", ")} (terminal opens now, ready for work)`,
    );
  if (removed.length)
    parts.push(
      `left: ${removed.map(name).join(", ")} (give no new work; the terminal closes once its current work is done)`,
    );
  if (remodeled.length)
    parts.push(
      `model changed: ${remodeled.map((m) => `${name(m)} → ${modelLabel(m.model)}`).join(", ")} (applies when the agent is idle)`,
    );
  if (renamed.length)
    parts.push(`renamed: ${renamed.map((m) => `\`${m.id}\` → ${m.label}`).join(", ")}`);
  const list = next.map((m) => `${m.label} (\`${m.id}\`, ${modelLabel(m.model)})`).join(", ");
  return `Team changed in Settings · ${parts.join("; ")}. The team is now ${next.length} agents: ${list}.`;
}

/** Ayar bu kadar süre değişmeden kalınca bildirilir (sayı adım adım değişirken her adım tur harcamasın). */
export const TEAM_NOTICE_SETTLE_MS = 10_000;

const same = (a: readonly TeamMemberSetting[], b: readonly TeamMemberSetting[]): boolean =>
  teamChangeNotice(a, b) === null;

export class TeamSettingWatcher {
  /** Model dosyasına yazılmış son ayar. */
  private applied: TeamMemberSetting[];
  /** Koordinatöre bildirilmiş son ayar. */
  private notified: TeamMemberSetting[];
  private changedAt = 0;

  constructor(
    private readonly d: {
      read?: () => TeamMemberSetting[];
      /** Rol → model dosyasını yeniden yazar. */
      writeModels: () => void;
      notify: (text: string) => void;
      settleMs?: number;
      now?: () => number;
    },
  ) {
    this.applied = this.notified = (d.read ?? currentTeamSetting)();
  }

  /**
   * Değişikliği uygular: model dosyası hemen yazılır; bildirim ayar durulunca ve `canNotify`
   * (çalışma kapısı açık) iken bir kez gider. Bildirim gittiyse metni döner.
   */
  tick(canNotify = true): string | null {
    const now = this.d.now?.() ?? Date.now();
    const next = (this.d.read ?? currentTeamSetting)();
    if (!same(this.applied, next)) {
      this.applied = next;
      this.changedAt = now;
      this.d.writeModels();
    }
    if (!canNotify || now - this.changedAt < (this.d.settleMs ?? TEAM_NOTICE_SETTLE_MS))
      return null;
    const notice = teamChangeNotice(this.notified, next);
    if (!notice) return null;
    this.notified = next;
    this.d.notify(notice);
    return notice;
  }
}
