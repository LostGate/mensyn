// Gündem (2026-11-24; eski Toplantı). İki görünüm:
// - Bugün: komuta merkezi (2026-12-03, #129): gelen kutusu (soru, izin, onay kartı, karar, biten sonuç,
//   takılan iş; doğrudan buradan cevaplanır), yol haritası ilerleme grafiği ve proje tablosu, ekip durumu,
//   bugünün çizelgesi ve plan kullanımı. Veri lib/komuta-veri.ts, canlı akış /api/meeting/akis.
// - Geçmiş: eski özetler, verilmiş kararlar, kapatılan konular (kayıtlar aynen durur).
// Eski dört sekmenin adresleri (?sekme=ozet|kararlar|guncellemeler) geçerli kalır (lib/sayfa-adresleri.ts).
// ?kart=N kartın ayrıntısını açar: kararı bekleyen kart Gündem'de sağdan açılan panelde, gerisi sayfa olarak.
import { logSummaries, topicLedger } from "@workspace/db";
import { PageHeader } from "@/components/page-header";
import { LiveUpdates } from "@/components/live-updates";
import { Notice } from "@/components/notice";
import { PageTabs } from "@/components/page-tabs";
import { HistorySummaries, HistoryTypes, Closed } from "@/components/agenda/history";
import { CommandCenter } from "@/components/command-center/command-center";
import { DecisionList, CardDetail, decisionWaiting } from "@/components/meeting/decisions";
import { getDb } from "@/lib/db";
import { agendaTexts, meetingTexts } from "@/lib/strings";
import { approvalCards } from "@/lib/approvals";
import { getProjects } from "@/lib/queries";
import {
  agendaView,
  meetingAddress,
  meetingTab,
  type MeetingTab,
} from "@/lib/page-urls";
import { commandCenterData } from "@/lib/command-center-data";

export const dynamic = "force-dynamic";

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ sekme?: string; kart?: string }>;
}) {
  const q = await searchParams;
  const projects = getProjects();
  const color = (slug: string | null) => projects.find((p) => p.slug === slug)?.accentColor;
  const g = agendaView(meetingTab(q.sekme));
  const decisions = g.gorunum === "gecmis" && g.tur === "kararlar";
  const cards = q.kart || decisions ? approvalCards(true) : [];
  const card = q.kart ? cards.find((k) => String(k.no) === q.kart) : undefined;
  // Kart açıkken vurgulu görünüm kartın yeri: kararı bekleyen kart Bugün'de, gerisi Geçmiş'te.
  const view = card ? (decisionWaiting(card) ? "bugun" : "gecmis") : g.gorunum;
  // Güncellemeler (Claude Code sürüm notları) ilk genel sürümde gizli: kod bilmeyen kullanıcıya
  // anlamsız. Eski ?sekme=guncellemeler bağlantıları Özetler'e düşer.
  const type = g.gorunum === "gecmis" && g.tur !== "guncellemeler" ? g.tur : "ozetler";
  const t = meetingTexts;
  const gm = agendaTexts;
  const fallbackTab: MeetingTab = view === "bugun" ? "bekleyenler" : "kararlar";

  if (view === "bugun") {
    // Kararı bekleyen kart Gündem'de kalır: gelen kutusu açık, ayrıntısı aynı sayfada panelde (?kart=N).
    const data = commandCenterData();
    const inInbox =
      !card || data.gelen.some((o) => o.kaynak.tip === "kart" && o.kaynak.no === card.no);
    if (inInbox) return <CommandCenter first={data} />;
  }

  return (
    <>
      <PageHeader title={t.baslik} description={t.aciklama} />
      <PageTabs
        label={t.sekmeler}
        aktif={view}
        sekmeler={[
          { id: "bugun", label: gm.bugun, href: meetingAddress() },
          { id: "gecmis", label: gm.gecmis, href: meetingAddress({ sekme: "ozetler" }) },
        ]}
      />
      {q.kart && !card && (
        <div className="mx-auto w-full max-w-3xl px-6 pt-4 mobil:px-4">
          <Notice tone="waiting">{t.cardNotFound(q.kart)}</Notice>
        </div>
      )}
      {card ? (
        <CardDetail
          kart={card}
          renk={color(card.project)}
          back={{
            sekme: fallbackTab,
            label: view === "bugun" ? gm.bugun : gm.historyTypes.kararlar,
          }}
        />
      ) : (
        <>
          <HistoryTypes aktif={type} numbers={{}} />
          {type === "kararlar" ? (
            <DecisionList kartlar={cards} renk={color} />
          ) : type === "kapananlar" ? (
            <Closed konular={topicLedger(getDb())} />
          ) : (
            <HistorySummaries kartlar={logSummaries(getDb())} />
          )}
        </>
      )}
      {(card || decisions) && <LiveUpdates />}
    </>
  );
}
