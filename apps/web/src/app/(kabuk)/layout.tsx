// Ortak kabuk (2026-11-16): kenar çubuğu, telefon üst şeridi ve sekme çubuğu burada bir kez kurulur;
// sayfa değişince yalnız içerik değişir (kenar çubuğu yeniden kurulup kaymaz, seçim göstergesi kayar).
import { existsSync } from "node:fs";
import { cookies, headers } from "next/headers";
import { terminalPort } from "@workspace/shared";
import { AppShell } from "@/components/app-shell";
import { OnboardingGate } from "@/components/onboarding/onboarding-gate";
import { externalApps, shortcutPath } from "@/lib/external-app";
import { coordinatorIsDown, getProjects } from "@/lib/queries";
import { LAST_PROJECT_COOKIE, chatProject } from "@/lib/last-project";
import { pendingSummary } from "@/lib/meeting-data";

export const dynamic = "force-dynamic";

export default async function ShellLayout({ children }: { children: React.ReactNode }) {
  // "/" sayfası ?proje= yokken hangi projeyi açıyorsa ilk boyamada kenar çubuğu da onu seçer.
  const firstChatSelection = chatProject({
    param: undefined,
    referer: (await headers()).get("referer"),
    cerez: (await cookies()).get(LAST_PROJECT_COOKIE)?.value,
  });
  return (
    <AppShell
      projects={getProjects()}
      coordinatorDown={coordinatorIsDown()}
      waiting={pendingSummary().sayi}
      firstChatSelection={firstChatSelection}
      externalApps={externalApps().filter((app) => {
        const path = shortcutPath(app.name);
        return !!path && existsSync(path);
      })}
    >
      {children}
      {/* İlk açılışta karşılama akışı (setup.onboardingDone false ya da ?onboarding=1). */}
      <OnboardingGate port={terminalPort(Number(process.env.WEB_PORT ?? 4100))} />
    </AppShell>
  );
}
