// Ana ekran (Direktör kararı, 2026-09-27): solda koordinatörle sohbet, sağda
// uzmanların canlı Claude Code terminalleri (2×3 ızgara, 6. hücre kuyruk özeti). Dar ekranda alt alta.
import { CoordinatorClosed } from "@/components/coordinator-off";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { NotifyChatProject } from "@/components/app-shell";
import { PendingButton } from "@/components/pending-button";
import { TeamStrip } from "@/components/team/team-strip";
import { teamPending } from "@/lib/team-pending";
import { pendingSummary } from "@/lib/meeting-data";
import { PanelDivider } from "@/components/panel-divider";
import { Notice } from "@/components/notice";
import { texts } from "@/lib/strings";
import { SystemIndicator } from "@/components/system-indicator";
import { UsageLine } from "@/components/usage-row";
import { getUsageView } from "@/lib/usage";
import { TeamView } from "@/components/team/team-view";
import { ShutdownButton } from "@/components/team/shutdown-button";
import { RefreshAll } from "@/components/team/refresh-all";
import { CoordinatorChat } from "@/components/coordinator/coordinator-chat";
import { ModelLabel } from "@/components/model-label";
import { isGeneralCoordinator, modelLabel, terminalPort } from "@workspace/shared";
import { freshWorkerRoles } from "@/lib/team-server";
import { cn } from "@/lib/utils";
import { LAST_PROJECT_COOKIE, chatProject } from "@/lib/last-project";
import { accentClass } from "@/components/status";
import {
  coordinatorIsDown,
  findProject,
  getOverview,
  runningVersionHealthy,
  updateSnapshot,
} from "@/lib/queries";
import { isUpdateError, visibleUpdate } from "@/lib/update-status";
import { UpdatePill } from "@/components/update-pill";
import { SetupChecklist } from "@/components/setup-checklist";
import { checklistStatus } from "@/lib/setup-checklist-server";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ proje?: string; terminal?: string; odak?: string; yaz?: string }>;
}) {
  // ?terminal=<rol> terminali büyütülmüş açar, ?odak=<rol> büyütmeden odaklar,
  // ?yaz=<metin> sohbet kutusunu doldurur.
  const { proje: project, terminal, odak: focus, yaz: write } = await searchParams;
  // ?proje= yoksa son konuşulan proje (lib/son-proje.ts); Tüm projeler sohbet ekranından seçilince genel.
  // Ayrı koordinatörü olmayan proje (Workspace; eski bağlantı ya da çerez) Tüm projeler'de açılır.
  const selected = chatProject({
    param: project,
    referer: (await headers()).get("referer"),
    cerez: (await cookies()).get(LAST_PROJECT_COOKIE)?.value,
  });
  const active = isGeneralCoordinator(selected) ? undefined : findProject(selected ?? undefined);
  const overview = getOverview(active?.id);
  const down = coordinatorIsDown();
  const updateNow = updateSnapshot();
  // Çalışan sürüm sağlıklıysa hata kartı 10 dk sonra kendiliğinden kalkar (update-status.ts).
  const healthy = !down && runningVersionHealthy(updateNow.now);
  const update = visibleUpdate(updateNow.record, updateNow.now, healthy);
  // Hata/geri alma ayrıntılı uyarı olarak altta; olağan güncelleme bildirimi üst çubukta küçük bir hap
  // (UpdatePill kaydı kendisi yoklar, sayfa yenilenmeden güncellenir).
  const updateError = isUpdateError(update);
  // İlk açılış kontrol listesi açıkken koordinatör durumu onun içinde: ayrı "kapalı" bandı çıkmaz.
  const checklist = checklistStatus();
  const warning = (down && !checklist.visible) || updateError;
  const summary = texts.sohbet.ozet(
    overview.approvals.length,
    overview.questions.length,
    overview.inProgress.length,
  );
  // Bekleyenler (canlı düğme ve ekip kartı): Toplantı'nın listesiyle aynı.
  const pending = pendingSummary();
  const meetingEvent = {
    count: pending.sayi,
    items: pending.liste.map((b) => ({
      key: b.anahtar,
      summary: b.summary,
      from: b.sender.name,
      project: b.project,
      kind: b.kind,
    })),
    team: teamPending(pending.liste),
  };
  const usage = getUsageView();
  const usageLine = texts.kullanim.kisa(usage.session.percent, usage.week.percent);
  const port = terminalPort(Number(process.env.WEB_PORT ?? 4100));
  // Güncel kurulumdan (Ayarlar'daki çalışan sayısı ve modeller); istemci canlı değişimi kendi izler.
  const specialists = freshWorkerRoles();

  return (
    <>
      <NotifyChatProject slug={active?.slug ?? null} />
      {/* Telefonda ekip şeridi: kimin ne yaptığı ve kimin beklediği (masaüstünde kart ızgarası). */}
      <TeamStrip
        roles={specialists.map((r) => ({ id: r.id, label: r.label }))}
        bekleyenler={meetingEvent.team}
      />
      {/* Telefonda bağlam üstteki proje çiplerinde seçili durur; bu satır yalnız bekleyen varken
          (tek dokunuşla Toplantı'ya) görünür, yoksa yer kaplamaz. */}
      {/* Çerçevesiz Electron penceresinde sağdaki haplar küçült/büyüt/kapat düğmelerinin altında kalmaz. */}
      <div className="relative flex h-12 shrink-0 items-center gap-3 pr-3 pl-4 cercevesiz:pr-[calc(var(--pencere-sag)+0.5rem)] mobil:h-auto mobil:px-3">
        {/* Ortada sunucu makinesinin CPU/GPU kullanımı ve sıcaklığı; yer daralınca kısalır. */}
        <SystemIndicator />
        {/* Bağlam: koordinatör bu projenin oturumunda (yoksa genel) konuşur. */}
        <span
          data-baglam-baslik={active?.slug ?? "genel"}
          className="text-foreground-soft inline-flex min-w-0 items-center gap-2 px-2 text-sm font-medium mobil:hidden"
        >
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              accentClass(active?.accentColor ?? "neutral"),
            )}
            aria-hidden
          />
          <span className="truncate">{active ? active.name : texts.sohbet.genel}</span>
          <ModelLabel rol="koordinator" proje={active?.slug ?? null} />
        </span>
        {!down && (
          <UpdatePill initial={updateNow.record} serverNow={updateNow.now} healthy={healthy} />
        )}
        <UsageLine session={usage.session.percent} week={usage.week.percent} />
        <PendingButton
          first={meetingEvent}
          summary={summary}
          className={usageLine ? "mobil:ml-auto" : "ml-auto"}
        />
        <RefreshAll roles={specialists.map((r) => ({ id: r.id, label: r.label }))} />
        <ShutdownButton className="mobil:hidden" />
      </div>

      {checklist.visible && checklist.signals && <SetupChecklist initial={checklist.signals} />}

      {warning && (
        <div className="mx-auto w-full max-w-3xl px-6 pb-3 mobil:px-3">
          {down && !checklist.visible ? (
            <CoordinatorClosed />
          ) : (
            update && (
              <Notice tone="error" detail={update.message}>
                {update.status === "geri_alindi"
                  ? texts.update.undone
                  : healthy
                    ? texts.surum.failed
                    : texts.update.failed}
              </Notice>
            )
          )}
        </div>
      )}

      {/* Yan yana düzen içerik alanının genişliğine göre (kenar çubuğu açık/kapalı fark etmez):
          sohbet varsayılan %45 (en az 480 px), ayırıcıyla 400 px ile kart alanına 340 px kalana
          kadar ayarlanır (--sohbet-w, panel-ayirici); kartlar kalanı paylaşır. Dar alanda alt alta. */}
      <div className="@container/ana flex min-h-0 flex-1 flex-col">
        <div
          data-panel-izgara
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-3 mobil:flex! mobil:overflow-hidden! mobil:pr-0! mobil:pb-0 @min-[720px]/ana:grid @min-[720px]/ana:grid-cols-[clamp(400px,var(--sohbet-w,max(480px,45%)),calc(100%_-_348px))_minmax(0,1fr)] @min-[720px]/ana:overflow-hidden @min-[720px]/ana:pr-3"
        >
          {/* Telefonda (dikey ve yatay) yalnız sohbet: tam yükseklik, terminaller gizli. */}
          <div
            data-sohbet-kolon
            className="relative flex h-[85vh] shrink-0 flex-col mobil:h-auto! mobil:min-h-0 mobil:flex-1 @min-[720px]/ana:h-auto @min-[720px]/ana:min-h-0"
          >
            <CoordinatorChat
              port={port}
              initialText={write?.slice(0, 2000) ?? ""}
              proje={
                active
                  ? { slug: active.slug, ad: active.name, renk: active.accentColor ?? null }
                  : null
              }
            />
            {/* Sohbet | kartlar ayırıcısı: aradaki 8 px boşluğun tam üstünde; yalnız yan yana düzende. */}
            <PanelDivider
              hedef="sohbet"
              className="-right-2 hidden mobil:hidden! @min-[720px]/ana:block"
            />
          </div>
          {/* Yan yana düzende boyut kabı (globals.css, data-term-kolon): kart satırları panelin
              yüksekliğine göre hesaplanır. */}
          <div
            data-term-kolon
            className="@container/term min-h-0 px-3 mobil:hidden! @min-[720px]/ana:overflow-y-auto @min-[720px]/ana:px-0"
          >
            <TeamView
              bekleyenler={meetingEvent.team}
              initialExpanded={specialists.some((r) => r.id === terminal) ? terminal : undefined}
              initialFocus={specialists.some((r) => r.id === focus) ? focus : undefined}
              roles={specialists.map((r) => ({
                id: r.id,
                label: r.label,
                model: modelLabel(r.model),
              }))}
              port={port}
            />
          </div>
        </div>
      </div>
    </>
  );
}
