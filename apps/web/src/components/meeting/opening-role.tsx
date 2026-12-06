"use client";
// Kart ayrıntısındaki "Açan: <ad>" satırı. Görünen ad kurulumdan (`useRolAdi`) gelir; bu kanca
// istemcide çalışır, o yüzden sunucu bileşeni olan kart ayrıntısı (decisions.tsx) onu doğrudan
// çağıramaz, bu küçük istemci bileşenini çizer. Ad bilinmiyorsa satır hiç çizilmez.
import { useRoleName } from "@/components/first-setup";
import { texts } from "@/lib/strings";

export function OpenerRole({ rol: role }: { rol: string }) {
  const name = useRoleName()(role);
  if (!name) return null;
  return <span data-acan-rol>{texts.onaylar.acan(name)}</span>;
}
