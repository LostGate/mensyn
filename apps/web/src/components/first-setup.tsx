"use client";
// Kurulumun ilk karesi: kök layout değeri sunucuda okuyup buraya gömer, böylece ad, unvan ve ekip
// adları sayfa yenilenirken de ilk çizimde doğru gelir ("Kullanıcı", "Çalışan n" hiç görünmez).
// `useKurulum()` sunucudan ya da son bilinen kayıttan yüklenince onun değeri geçer.
import { createContext, useContext, useMemo } from "react";
import { roleName, useSetup, type ClientSetupView } from "@/lib/setup";
import { liveRoles, useLeavingRoles } from "@/lib/team-roster";

const FirstSetup = createContext<ClientSetupView | null>(null);

export function SetupFirstProvider({
  deger: value,
  children,
}: {
  deger: ClientSetupView | null;
  children: React.ReactNode;
}) {
  return <FirstSetup.Provider value={value}>{children}</FirstSetup.Provider>;
}

/** Ekrana çizilecek kurulum; ne gömülü ne yüklenmiş değer varsa null (alan boş kalır). */
export function useVisibleSetup(): ClientSetupView | null {
  const k = useSetup();
  const first = useContext(FirstSetup);
  return k.yuklendi ? k : first;
}

/** Rol kimliğini (`calisan6`) görünen ada çevirir; kurulum yoksa boş metin. */
export function useRoleName(): (role: string) => string {
  const k = useVisibleSetup();
  return useMemo(() => (role: string) => (k ? roleName(k, role) : ""), [k]);
}

/**
 * Rol listesini güncel kuruluma uydurur: sunucu çizimindeki liste derlemede gömülü ya da sayfa
 * açılışındaki kurulumdan gelir; Ayarlar'da değişen çalışan sayısı, ad ve model yeniden yüklemeden
 * burada görünür. Ekipten çıkıp işi bitene dek açık kalan çalışan da listede kalır.
 */
export function useLiveRoleLabels<T extends { id: string; label: string }>(
  roles: readonly T[],
): T[] {
  const k = useVisibleSetup();
  const leaving = useLeavingRoles();
  return useMemo(() => liveRoles(roles, k, leaving), [roles, k, leaving]);
}

/** Saf hâli: ad bulunamazsa (kurulum yok) sunucunun verdiği ad kalır. */
export function withLiveLabels<T extends { id: string; label: string }>(
  roles: readonly T[],
  name: (role: string) => string,
): T[] {
  return roles.map((r) => ({ ...r, label: name(r.id) || r.label }));
}

/** Metindeki `@calisan6` gibi teknik kimlikleri görünen adla değiştirir (bilinmeyen @ dokunulmaz). */
export function replaceIdsWithNames(
  text: string,
  names: Record<string, string> | undefined,
): string {
  if (!names) return text;
  return text.replace(/@([a-z][a-z0-9-]*)/g, (full, role: string) => names[role] ?? full);
}
