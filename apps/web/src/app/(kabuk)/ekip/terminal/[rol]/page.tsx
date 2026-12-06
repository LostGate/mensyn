// Telefonda ekip üyesinin terminali (masaüstünde de çalışır): tek terminal, yalnız o bağlanır.
import { notFound } from "next/navigation";
import { isWorkerId, terminalPort } from "@workspace/shared";
import { freshWorkerRoles } from "@/lib/team-server";
import { MobileTerminal } from "@/components/team/mobile-terminal";

export const dynamic = "force-dynamic";

export default async function MemberTerminal({ params }: { params: Promise<{ rol: string }> }) {
  const { rol: role } = await params;
  const specialists = freshWorkerRoles();
  // Ekipten çıkmış ama işi bitene dek açık kalan çalışanın terminali de açılır (sunucu kapalıysa öyle der).
  if (!isWorkerId(role)) notFound();
  return (
    <>
      <MobileTerminal
        roles={specialists.map((r) => ({ id: r.id, label: r.label }))}
        role={role}
        port={terminalPort(Number(process.env.WEB_PORT ?? 4100))}
      />
    </>
  );
}
