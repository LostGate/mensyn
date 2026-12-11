// Toplantı › Kararlar ve kart ayrıntısı (2026-10-30, eski Onaylar sayfasından taşındı). Kararlar sekmesi
// Kullanıcının kararından sonra süren ve sonuçlanan kartları listeler (kararı bekleyenler Gündem'in gelen
// kutusunda; orada tıklanınca ayrıntı aynı sayfada panelde açılır). Kararı verilmiş kartın ayrıntısı
// (?kart=N) burada sayfa olarak çizilir (components/approvals/card-detail-view.tsx).
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ApprovalCard } from "@workspace/db";
import { CardDetailView, RiskLabel, STATUS_TONE } from "@/components/approvals/card-detail-view";
import { EmptyState } from "@/components/panel/empty-state";
import { panelSurface } from "@/components/panel/tone";
import { ProjectChip } from "@/components/status";
import { relativeTime } from "@/lib/format";
import { lazy } from "@/lib/language";
import { texts, meetingTexts } from "@/lib/strings";
import { approvalCardView } from "@/lib/approval-card-view";
import { meetingAddress, type MeetingTab } from "@/lib/page-urls";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.onaylar);
const OPEN = new Set([
  "bekliyor",
  "hata",
  "isleniyor",
  "revizede",
  "yeniden_onay",
  "koordinatorde",
]);
// koordinatorde: kullanıcı onayını verdi; karar düğmesi yok, koordinatör düzeltip birleştirir.
const DECISION_STATES = new Set(["bekliyor", "hata", "yeniden_onay"]);

/** Kart kullanıcının kararını mı bekliyor (Bekleyenler sekmesine ait)? */
export function decisionWaiting(card: ApprovalCard): boolean {
  return DECISION_STATES.has(card.status);
}

function Line({ kart: card, renk: color }: { kart: ApprovalCard; renk: string | undefined }) {
  return (
    <Link
      href={meetingAddress({ kart: card.no })}
      scroll={false}
      data-testid={`onay-satir-${card.no}`}
      className="group hover:bg-muted/60 focus-visible:ring-ring/50 flex min-h-14 flex-col gap-1 rounded-lg px-3 py-3 transition-[background-color,scale] duration-(--sure-hizli) ease-out outline-none focus-visible:ring-2 active:scale-[0.99]"
    >
      <span className="flex items-start gap-2">
        <span className="text-subtle-foreground w-7 shrink-0 text-xs leading-5 tabular-nums">
          #{card.no}
        </span>
        <span className="line-clamp-2 min-w-0 flex-1 text-[14px] leading-5 font-medium text-pretty">
          {card.title}
        </span>
        {card.status !== "bekliyor" && (
          <span className="text-foreground-soft inline-flex shrink-0 items-center gap-2 text-[12px] leading-5 font-medium">
            <span
              className={cn("size-1.5 rounded-full bg-current", STATUS_TONE[card.status])}
              aria-hidden
            />
            {t.durum[card.status]}
          </span>
        )}
      </span>
      <span className="text-subtle-foreground flex min-w-0 items-center gap-3 pl-9 text-xs">
        {card.project && (
          <ProjectChip name={card.project} color={color ?? "blue"} className="max-w-[45%]" />
        )}
        {card.action === "yayinla" && <RiskLabel risk={2} className="shrink-0 whitespace-nowrap" />}
        <span className="ml-auto shrink-0 whitespace-nowrap">
          {relativeTime(card.decidedAt ?? card.createdAt)}
        </span>
      </span>
    </Link>
  );
}

const tt = meetingTexts;

function CardSection({
  baslik: title,
  kartlar: cards,
  renk: color,
}: {
  baslik: string;
  kartlar: ApprovalCard[];
  renk: (slug: string | null) => string | undefined;
}) {
  return (
    <section className={cn(panelSurface, "flex flex-col p-2")}>
      <h2 className="text-muted-foreground px-3 pt-2 pb-2 text-[12px] leading-5 font-semibold">
        {title} · {cards.length}
      </h2>
      {cards.map((k) => (
        <Line key={k.id} kart={k} renk={color(k.project)} />
      ))}
    </section>
  );
}

/** Kararlar sekmesi: kararınızdan sonra süren kartlar ve son kararlar (en yeni önce). */
export function DecisionList({
  kartlar: cards,
  renk: color,
}: {
  kartlar: ApprovalCard[];
  renk: (slug: string | null) => string | undefined;
}) {
  const ongoing = cards.filter((k) => OPEN.has(k.status) && !DECISION_STATES.has(k.status));
  const closed = cards.filter((k) => !OPEN.has(k.status)).slice(0, 20);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 pt-5 pb-10 mobil:px-4 mobil:pt-4">
      <p className="text-muted-foreground px-1 text-[13px]">{tt.decisionsDescription}</p>
      {ongoing.length > 0 && <CardSection baslik={tt.suren} kartlar={ongoing} renk={color} />}
      {closed.length > 0 ? (
        <CardSection baslik={tt.lastDecisions} kartlar={closed} renk={color} />
      ) : (
        ongoing.length === 0 && (
          <div className={cn(panelSurface, "p-6")}>
            <EmptyState
              variant="list"
              height={220}
              title={tt.noDecision}
              hint={tt.noDecisionHint}
            />
          </div>
        )
      )}
    </div>
  );
}

/** Kart ayrıntısı: geri bağlantısı kartın ait olduğu sekmeye döner. */
export function CardDetail({
  kart: card,
  renk: color,
  back,
}: {
  kart: ApprovalCard;
  renk: string | undefined;
  back: { sekme: MeetingTab; label: string };
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pt-4 pb-10 mobil:px-4 mobil:pt-3">
      <Link
        href={meetingAddress({ sekme: back.sekme })}
        scroll={false}
        className="text-muted-foreground hover:text-foreground inline-flex min-h-8 w-fit items-center gap-2 rounded-md text-[13px] transition-colors duration-(--sure-hizli) ease-(--ease-out) mobil:min-h-11"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        {back.label}
      </Link>
      <CardDetailView kart={approvalCardView(card)} renk={color} />
    </div>
  );
}
