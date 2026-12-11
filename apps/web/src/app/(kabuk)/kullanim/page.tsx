// Kullanım (2026-10-30 sadeleştirme): kenar menüsünde değil, profil menüsünden açılır. Üstte iki kota
// halkası (5 saatlik oturum, haftalık sınır), altında abonelikler, ses kredisi ve büyük dosya yedeği.
// Workspace'in kendi token dökümü (quota_usage) 2026-09-27'den beri yazılmadığı için grafikler kaldırıldı.
// Çalışan başına token (2026-11-11): Claude Code oturum kayıtlarından (lib/kullanim), üç pencere.
// Token geçmişi (2026-11-26): kalıcı günlük arşivden 1 hafta–1 yıl, grafiklerle (token-gecmisi).
import { CalendarClock, HardDrive, Mic, Timer } from "lucide-react";
import type { UsageWindowView } from "@workspace/shared";
import { monthlyTotals } from "@workspace/shared";
import { freshTeam } from "@/lib/team-server";
import { historyView, shownWorkerCount } from "@/lib/usage-stats/history-view";
import { PageHeader } from "@/components/page-header";
import { RefreshLive } from "@/components/live-refresh";
import { LiveUpdates } from "@/components/live-updates";
import { SubscriptionList } from "@/components/subscriptions";
import { ChartCard } from "@/components/panel/chart-card";
import { Ring } from "@/components/panel/charts";
import { InfoTip } from "@/components/panel/info-tip";
import { KpiCard } from "@/components/panel/kpi-card";
import { panelSurface, toneText, type Tone } from "@/components/panel/tone";
import { dateTime, relativeTime } from "@/lib/format";
import { combinedLog, resolvePeriod, periodView } from "@/lib/usage-stats/daily";
import { tokenRecords } from "@/lib/usage-stats/cache";
import { windowStart, resolveWindow, tableGroups } from "@/lib/usage-stats/windows";
import { dayKey, windowSummary } from "@/lib/usage-stats/scan";
import { texts } from "@/lib/strings";
import { getProjects } from "@/lib/queries";
import {
  getBackupState,
  getVoiceCredit,
  getSubscriptions,
  getUsagePollState,
  getUsageView,
  shortBytes,
} from "@/lib/usage";
import { cn } from "@/lib/utils";
import { RefreshScan } from "./scan-refresh";
import { TokenHistory } from "./token-history";
import { TokenTable } from "./token-table";
import { number, select, lazy } from "@/lib/language";

export const dynamic = "force-dynamic";

const t = lazy(() => texts.kullanim);

/** Kota KPI'ı: ince halka + büyük yüzde + sıfırlanma. %80 üstü peach. */
function QuotaKpi({
  label,
  view,
  tone,
  icon,
}: {
  label: string;
  view: UsageWindowView;
  tone: Tone;
  icon: React.ReactNode;
}) {
  const p = view.percent;
  const effective: Tone = p !== null && p >= 80 ? "peach" : tone;
  return (
    <KpiCard label={label} icon={icon} tone={effective} className="col-span-12 sm:col-span-6">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-[34px] leading-none font-light tracking-[-0.03em] tabular-nums">
            {p !== null ? p : "—"}
            {p !== null && (
              <span
                className={cn(
                  "text-muted-foreground text-[14px] font-normal tracking-normal",
                  select("ml-1", "ml-px"),
                )}
              >
                {t.used}
              </span>
            )}
          </span>
          <span className="text-subtle-foreground truncate text-xs">
            {p === null
              ? t.durum[view.state]
              : view.resetsAt
                ? t.sifirlanma(dateTime(view.resetsAt))
                : t.kalan(p)}
          </span>
        </div>
        <Ring percent={p} className={toneText[effective]} size={52} />
      </div>
    </KpiCard>
  );
}

export default async function UsagePage({
  searchParams,
}: {
  searchParams: Promise<{ pencere?: string; donem?: string }>;
}) {
  const projects = getProjects();
  const view = getUsageView();
  const sp = await searchParams;
  const win = resolveWindow(sp.pencere);
  const projectName = (slug: string) => projects.find((p) => p.slug === slug)?.name;
  const token = await tokenTableData(win, view.week.resetsAt, projectName);
  const history = await historyData(resolvePeriod(sp.donem), projectName);
  const poll = getUsagePollState();
  const backup = getBackupState();
  const voice = getVoiceCredit();
  const subs = getSubscriptions();
  const totals = Object.entries(monthlyTotals(subs))
    .map(([c, v]) => `${number(v, { maximumFractionDigits: 2 })} ${c}`)
    .join(" + ");
  const updatedAt = updatedFrom(view.ageMinutes);
  const voiceRemaining = voice ? Math.max(0, voice.limit - voice.kullanilan) : 0;
  const voicePercent =
    voice && voice.limit > 0 ? Math.min((voice.kullanilan / voice.limit) * 100, 100) : 0;

  return (
    <>
      <PageHeader
        wide
        title={t.baslik}
        description={t.subTitle}
        right={
          <>
            {updatedAt && (
              <span className="text-subtle-foreground mr-2 text-xs tabular-nums mobil:hidden">
                {t.update(relativeTime(updatedAt.toISOString()))}
              </span>
            )}
            <InfoTip label={t.bilgi}>{t.not}</InfoTip>
          </>
        }
      />

      <div className="kademeli mx-auto grid w-full max-w-[1680px] grid-cols-12 gap-4 px-8 pt-6 pb-20 mobil:px-4">
        {poll?.lastError && poll.failures > 0 && (
          <p className="text-pastel-peach col-span-12 text-[13px]">{t.hata}</p>
        )}

        <QuotaKpi
          label={t.oturum}
          view={view.session}
          tone="teal"
          icon={<Timer strokeWidth={2} />}
        />
        <QuotaKpi
          label={t.hafta}
          view={view.week}
          tone="mint"
          icon={<CalendarClock strokeWidth={2} />}
        />

        <TokenTable
          pencere={win}
          aciklama={token.aciklama}
          gruplar={token.gruplar}
          toplam={token.toplam}
          okuma={token.okuma}
          durum={token.durum}
        />

        <TokenHistory v={history} durum={token.durum} />

        <ChartCard
          className="col-span-12 xl:col-span-6"
          title={t.subscriptions}
          description={totals ? t.monthlyTotal(totals) : undefined}
          bodyClassName="px-0 pb-0"
        >
          <div className="[&>div]:rounded-none [&>div]:rounded-b-xl [&>div]:border-x-0 [&>div]:border-b-0">
            <SubscriptionList rows={subs} />
          </div>
        </ChartCard>

        <div className="col-span-12 grid content-start gap-4 sm:grid-cols-2 xl:col-span-6">
          {voice && voice.limit > 0 && (
            <div className={cn(panelSurface, "flex flex-col gap-3 p-5")}>
              <div className="text-muted-foreground flex items-center gap-2 text-[13px]">
                <Mic className="text-pastel-rose size-4" strokeWidth={2} aria-hidden />
                <span className="truncate">{t.ses}</span>
              </div>
              <span className="text-[22px] leading-none font-light tracking-tight tabular-nums">
                {number(voiceRemaining)}
                <span className="text-muted-foreground ml-1 text-[13px] font-normal tracking-normal">
                  / {number(voice.limit)}
                </span>
              </span>
              <div className="bg-panel-raised h-1.5 overflow-hidden rounded-full">
                <div
                  className={cn(
                    "h-full rounded-full",
                    voicePercent >= 90 ? "bg-pastel-peach" : "bg-pastel-rose",
                  )}
                  style={{ width: `${Math.max(voicePercent, 1)}%` }}
                />
              </div>
              <span className="text-subtle-foreground truncate text-xs">
                {[
                  voice.plan && t.voicePlan(voice.plan),
                  voice.sifirlanma && t.sifirlanma(dateTime(voice.sifirlanma)),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          )}
          <div className={cn(panelSurface, "flex flex-col gap-3 p-5")}>
            <div className="text-muted-foreground flex items-center gap-2 text-[13px]">
              <HardDrive
                className={cn(
                  "size-4",
                  backup && backup.errors.length > 0 ? "text-pastel-rose" : "text-pastel-mint",
                )}
                strokeWidth={2}
                aria-hidden
              />
              <span className="truncate">{t.yedek}</span>
              <span className="ml-auto">
                <InfoTip label={t.bilgi}>{t.backupNote}</InfoTip>
              </span>
            </div>
            {backup ? (
              <>
                <span className="text-[22px] leading-none font-light tracking-tight tabular-nums">
                  {shortBytes(backup.bytes)}
                  <span className="text-muted-foreground ml-1 text-[13px] font-normal tracking-normal">
                    {t.dosya(backup.files)}
                  </span>
                </span>
                <span className="text-subtle-foreground text-xs">
                  {backup.errors.length > 0 ? t.backupError : t.lastBackup(dateTime(backup.at))}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground text-[13px]">{t.noBackup}</span>
            )}
          </div>
        </div>
      </div>
      <LiveUpdates />
      <RefreshLive olay="kullanim" />
      <RefreshScan taraniyor={token.taraniyor} />
    </>
  );
}

/** Anlık görüntünün yaşından güncellenme zamanı (render dışı yardımcı; Date.now saf değil). */
function updatedFrom(ageMinutes: number | null): Date | null {
  return ageMinutes !== null ? new Date(Date.now() - ageMinutes * 60_000) : null;
}

/** Seçili pencerenin token tablosu (render dışı: Date.now ve dosya taraması burada). */
async function tokenTableData(
  win: ReturnType<typeof resolveWindow>,
  weekReset: string | null,
  projectName: (slug: string) => string | undefined,
) {
  const now = Date.now();
  const k = await tokenRecords(now);
  const { baslangic: startTime, kotaHaftasi: quotaWeek } = windowStart(win, now, weekReset);
  const tt = t.tokenTable;
  const description = `${
    win === "hafta"
      ? quotaWeek
        ? tt.aciklama.kotaHaftasi(dateTime(new Date(startTime).toISOString()))
        : tt.aciklama.hafta
      : tt.aciklama[win]
  } · ${tt.kapsam}`;
  const status =
    k.taramaZamani === null
      ? tt.taraniyor
      : k.taraniyor
        ? tt.updating
        : tt.scanned(relativeTime(new Date(k.taramaZamani).toISOString(), now));
  if (k.taramaZamani === null)
    return {
      aciklama: description,
      gruplar: null,
      toplam: 0,
      okuma: 0,
      durum: status,
      taraniyor: true,
    };
  const summary = windowSummary(k.dosyalar, startTime);
  return {
    aciklama: description,
    gruplar: tableGroups(
      summary,
      // Ekipten çıkmış ama bu pencerede kullanımı olan çalışan da tabloda kalır.
      shownWorkerCount(
        freshTeam().calisanSayisi,
        summary.satirlar.map((r) => r.id),
      ),
      projectName,
    ),
    toplam: summary.toplam,
    okuma: summary.satirlar.reduce((s, r) => s + r.okuma, 0),
    durum: status,
    taraniyor: k.taraniyor,
  };
}

/** Seçili dönemin token geçmişi (render dışı: Date.now ve tarama burada). */
async function historyData(
  period: ReturnType<typeof resolvePeriod>,
  projectName: (slug: string) => string | undefined,
) {
  const k = await tokenRecords();
  if (k.taramaZamani === null) return null;
  const g = periodView(
    combinedLog(k.arsiv, k.dosyalar),
    k.arsiv.kapsam,
    period,
    dayKey(Date.now()),
  );
  const gt = t.gecmis;
  return historyView(
    g,
    k.arsiv.kapsam,
    projectName,
    { koordinatorler: gt.koordinatorler, diger: gt.diger },
    freshTeam().calisanSayisi,
  );
}
