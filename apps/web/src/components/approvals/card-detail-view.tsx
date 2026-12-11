// Onay kartı ayrıntısı (2026-12-06, decisions.tsx'ten ayrıldı): başlık + açıklama, büyük önizleme (önce/
// sonra, galeri, tam ekran), değişiklik özeti (kim, dal, dosya sayısı), gerekçe, alternatifler, katlı teknik
// ayrıntı ve karar çubuğu. Sunucu modülü içe aktarmaz: ?kart=N sayfası (sunucu) ve Gündem'in ayrıntı
// paneli (istemci) aynı bileşeni, sunucuda hazırlanmış ApprovalCardView ile çizer.
import { AlertTriangle, ExternalLink, FileDiff, GitBranch, Loader2 } from "lucide-react";
import { ApprovalGallery } from "@/components/approvals/gallery";
import { ApprovalDecision } from "@/components/approvals/decision";
import { OpenerRole } from "@/components/meeting/opening-role";
import { EmptyState } from "@/components/panel/empty-state";
import { panelSurface } from "@/components/panel/tone";
import { ProjectChip } from "@/components/status";
import { Folded } from "@/components/ui/folded";
import type { ApprovalCardView } from "@/lib/command-center-types";
import { relativeTime } from "@/lib/format";
import { lazy } from "@/lib/language";
import { texts, commandCenterTexts } from "@/lib/strings";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.onaylar);
const DECISION_STATES = new Set(["bekliyor", "hata", "yeniden_onay"]);

const RISK_TONE = ["text-status-done", "text-status-waiting", "text-status-error"] as const;
const RISK_BACKGROUND = ["bg-status-done", "bg-status-waiting", "bg-status-error"] as const;

export const STATUS_TONE: Record<string, string> = {
  bekliyor: "text-foreground",
  isleniyor: "text-status-running",
  onaylandi: "text-status-done",
  revizede: "text-status-waiting",
  reddedildi: "text-subtle-foreground",
  hata: "text-status-error",
  yeniden_onay: "text-status-waiting",
  koordinatorde: "text-status-running",
  kapandi: "text-subtle-foreground",
};

export function RiskLabel({ risk, className }: { risk: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-xs font-medium",
        RISK_TONE[risk],
        className,
      )}
      title={t.riskDescription[risk]}
    >
      <span className={cn("size-1.5 rounded-full", RISK_BACKGROUND[risk])} aria-hidden />
      {t.risk[risk]}
    </span>
  );
}

function Preview({ kart: card }: { kart: ApprovalCardView }) {
  if (card.gorseller.length) {
    return (
      <div className="border-b px-6 py-5 mobil:px-4">
        <ApprovalGallery baslik={card.title} once={card.once} ogeler={card.gorseller} />
      </div>
    );
  }
  if (card.adres) {
    return (
      <div className="bg-muted/40 relative flex h-[min(68dvh,760px)] w-full items-center justify-center overflow-hidden border-b">
        <iframe
          src={card.adres}
          title={card.title}
          className="h-full w-full bg-white"
          sandbox="allow-scripts allow-same-origin"
        />
        <a
          href={card.adres}
          target="_blank"
          rel="noreferrer"
          className="bg-card/90 text-foreground absolute top-3 right-3 inline-flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium"
        >
          <ExternalLink className="size-3.5" aria-hidden />
          {t.openPreview}
        </a>
      </div>
    );
  }
  return (
    <div className="border-b px-6 py-5 mobil:px-4">
      <EmptyState
        variant="line"
        height={160}
        title={card.previewPath ? t.previewFile : t.noPreview}
        {...(card.previewPath ? { hint: card.previewPath } : {})}
        className="w-full"
      />
    </div>
  );
}

/** Kim teslim etti · dal · değişen dosya sayısı: kartın "ne değişti" satırı. */
export function ChangeSummary({
  kart: card,
  className,
}: {
  kart: ApprovalCardView;
  className?: string;
}) {
  const c = card.degisiklik;
  const ct = commandCenterTexts.onay;
  if (!card.branch && !c) return null;
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1", className)}>
      {card.branch && (
        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[12px]">
          <GitBranch className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{card.branch}</span>
        </span>
      )}
      {c && (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <FileDiff className="size-3.5 shrink-0" aria-hidden />
          {ct.dosya(c.dosya)}
          <span className="text-status-done">+{c.ekleme}</span>
          <span className="text-status-error">−{c.silme}</span>
        </span>
      )}
    </span>
  );
}

export function CardDetailView({
  kart: card,
  renk: color,
  cerceve: framed = true,
  onDecided,
}: {
  kart: ApprovalCardView;
  renk: string | undefined;
  /** Panel çerçevesi (sayfada); ayrıntı panelinde çerçevesiz. */
  cerceve?: boolean;
  /** Karar kaydedilince (Gündem paneli kendini kapatır). */
  onDecided?: (decision: "onayla" | "duzelt" | "reddet") => void;
}) {
  const isDecidable = DECISION_STATES.has(card.status);
  return (
    <article
      className={cn(framed && panelSurface, "flex min-w-0 flex-col")}
      data-testid="onay-ayrinti"
    >
      <header className="flex flex-col gap-3 border-b px-6 pt-5 pb-4 mobil:px-4">
        <div className="text-subtle-foreground flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <span className="tabular-nums">#{card.no}</span>
          {card.project && <ProjectChip name={card.project} color={color ?? "blue"} />}
          <span>{relativeTime(card.createdAt)}</span>
          <span className={cn("ml-auto font-medium", STATUS_TONE[card.status])}>
            {t.durum[card.status]}
          </span>
        </div>
        <h2 className="font-serif text-[24px] leading-8 font-medium text-pretty">{card.title}</h2>
        <p className="text-foreground-soft text-[16px] leading-relaxed text-pretty">
          {card.summary}
        </p>
        {(card.role || card.branch || card.degisiklik) && (
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
            {card.role && <OpenerRole rol={card.role} />}
            <ChangeSummary kart={card} />
          </div>
        )}
        {card.action === "yayinla" && (
          <p className="border-status-error/30 bg-status-error/5 text-status-error flex items-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-medium">
            <AlertTriangle className="size-3.5" aria-hidden />
            {t.broadcastWarning}
          </p>
        )}
        {card.status === "yeniden_onay" && card.result && (
          <section
            className="border-status-waiting/30 bg-status-waiting/5 flex flex-col gap-2 rounded-lg border px-3 py-2.5"
            data-yeniden-onay
          >
            <span className="text-status-waiting flex items-center gap-2 text-xs font-medium">
              <AlertTriangle className="size-3.5" aria-hidden />
              {t.reapprovalTitle}
            </span>
            <span className="text-muted-foreground text-[12px]">{t.reapprovalDescription}</span>
            <ul className="text-foreground-soft flex flex-col gap-1 font-mono text-[12px]">
              {card.result
                .split("\n")
                .slice(1)
                .filter(Boolean)
                .map((c) => (
                  <li key={c}>{c}</li>
                ))}
            </ul>
          </section>
        )}
        {card.status === "koordinatorde" && (
          <section
            className="border-status-running/30 bg-status-running/5 flex flex-col gap-2 rounded-lg border px-3 py-2.5"
            data-koordinatorde
          >
            <span className="text-status-running flex items-center gap-2 text-xs font-medium">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              {t.atCoordinatorTitle}
            </span>
            <span className="text-muted-foreground text-[12px]">{t.atCoordinatorDescription}</span>
            {card.result && (
              <span className="text-foreground-soft font-mono text-[12px]">
                {card.result.split("\n")[0]}
              </span>
            )}
          </section>
        )}
        {card.corrections.length > 0 && (
          <section
            className="flex flex-col gap-2 rounded-lg border px-3 py-2.5"
            data-koordinator-duzeltmesi
          >
            <span className="text-muted-foreground flex items-center gap-2 text-xs font-medium">
              <GitBranch className="size-3.5" aria-hidden />
              {t.coordinatorCorrection} · {card.corrections.length}
            </span>
            <ul className="text-foreground-soft flex flex-col gap-1 font-mono text-[12px]">
              {card.corrections.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        )}
      </header>

      <Preview kart={card} />

      <div className="grid gap-6 px-6 py-5 sm:grid-cols-2 mobil:px-4">
        <section className="flex flex-col gap-2">
          <h3 className="text-muted-foreground text-[12px] leading-5 font-semibold">{t.gerekce}</h3>
          <p className="text-[14px] leading-relaxed">{card.rationale ?? "—"}</p>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-muted-foreground text-[12px] leading-5 font-semibold">
            {t.alternatifler}
          </h3>
          {card.alternatives.length ? (
            <ul className="flex flex-col gap-1 text-[14px] leading-relaxed">
              {card.alternatives.map((a) => (
                <li key={a} className="flex gap-2">
                  <span className="text-subtle-foreground">–</span>
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-subtle-foreground text-[14px]">{t.noAlternative}</p>
          )}
        </section>
        <Folded title={t.teknik} className="sm:col-span-2">
          <div className="text-muted-foreground flex flex-col gap-2 text-[13px] leading-relaxed">
            {card.technical && <p className="whitespace-pre-wrap">{card.technical}</p>}
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <RiskLabel risk={card.risk} />
              <span>{t.eylem[card.action]}</span>
              {card.branch && (
                <span className="inline-flex items-center gap-2 font-mono text-xs">
                  <GitBranch className="size-3.5" aria-hidden />
                  {card.branch}
                  {card.commit && (
                    <span className="text-subtle-foreground">{card.commit.slice(0, 7)}</span>
                  )}
                </span>
              )}
            </p>
          </div>
        </Folded>
        {card.action === "yayinla" && card.publishCommand && (
          <section className="flex flex-col gap-2 sm:col-span-2">
            <h3 className="text-muted-foreground text-[12px] leading-5 font-semibold">
              {t.yayinKomutu}
            </h3>
            <code className="bg-muted rounded-lg px-3 py-2 font-mono text-xs break-all">
              {card.publishCommand}
            </code>
          </section>
        )}
        {card.status === "hata" && card.result && (
          <section className="border-status-error/30 bg-status-error/5 flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:col-span-2">
            <span className="text-status-error flex items-center gap-2 text-xs font-medium">
              <AlertTriangle className="size-3.5" aria-hidden />
              {t.errorTitle}
            </span>
            <pre className="text-muted-foreground max-h-40 overflow-auto font-mono text-[12px] whitespace-pre-wrap">
              {card.result}
            </pre>
          </section>
        )}
        {card.status !== "hata" &&
          card.status !== "koordinatorde" &&
          card.result &&
          !isDecidable && (
            <section className="flex flex-col gap-2 sm:col-span-2">
              <h3 className="text-muted-foreground text-[12px] leading-5 font-semibold">
                {t.sonuc}
              </h3>
              <p className="text-muted-foreground text-[13px] whitespace-pre-wrap">
                {card.note ? `${card.note}\n` : ""}
                {card.result.split("\n")[0]}
              </p>
            </section>
          )}
      </div>

      <footer
        className={cn(
          "bg-panel-card sticky bottom-0 z-10 border-t px-6 py-4 mobil:px-4",
          framed && "rounded-b-xl",
        )}
      >
        {isDecidable ? (
          <ApprovalDecision id={card.id} eylem={card.action} onDecided={onDecided} />
        ) : card.status === "isleniyor" || card.status === "koordinatorde" ? (
          <span className="text-status-running inline-flex items-center gap-2 text-[13px] font-medium">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {card.status === "koordinatorde" ? t.durum.koordinatorde : t.isleniyor[card.action]}
          </span>
        ) : (
          <span className={cn("text-[13px] font-medium", STATUS_TONE[card.status])}>
            {t.durum[card.status]}
            {card.note ? ` — ${card.note}` : ""}
          </span>
        )}
      </footer>
    </article>
  );
}
