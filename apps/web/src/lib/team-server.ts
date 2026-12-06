// Sunucu tarafı (yalnız node): güncel ekip. `@workspace/shared`'in etkin kurulumu web'de derlemede
// gömülüdür; Ayarlar'da değişen çalışan sayısı/modeli için dosya her seferinde taze okunur.
import { teamRoleList, terminalRoleList, type TeamRole, type TeamSetup } from "@workspace/shared";
import { setupLoad } from "@workspace/shared/kurulum-yukle";

export function freshTeam(): TeamSetup {
  return setupLoad().ekip;
}

/** Koordinatör + çalışanlar (ad ve model güncel kurulumdan). */
export function freshTeamRoles(): TeamRole[] {
  return teamRoleList(freshTeam());
}

/** Yalnız çalışanlar (terminal rolleri). */
export function freshWorkerRoles(): TeamRole[] {
  return terminalRoleList(freshTeam());
}
