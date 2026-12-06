// Dosyalar (2026-10-30 sadeleştirme): Teslimler ve Referanslar tek sayfada iki sekme (?sekme=). Teslimler:
// dosyalar odakta (ızgara/liste, önizleme paneli), üstte sade teslim takvimi; tüm projelerin `teslim\`
// klasörleri. Referanslar: kullanıcının verdiği dış örnekler (veri\referanslar), alana göre süzülür; her
// istekte disk taranır, süresi dolan silmeler Geri Dönüşüm Kutusu'na gönderilir.
import { PageHeader } from "@/components/page-header";
import { DeliveriesView } from "@/components/deliveries/deliveries-view";
import { DeliveryCalendar } from "@/components/deliveries/calendar";
import { PanelPage } from "@/components/panel/panel";
import { ReferenceGrid, type GridItem } from "@/components/references/reference-grid";
import { PageTabs } from "@/components/page-tabs";
import { deliveryDir, listDeliveriesCached } from "@/lib/deliveries";
import { fileTab, filesAddress } from "@/lib/page-urls";
import { texts, referenceText, deliveryText } from "@/lib/strings";
import { getDeliveryRoots } from "@/lib/queries";
import { sendPending } from "@/lib/reference-delete";
import { fieldName, mediaAddress, listReferences, dateLabel } from "@/lib/references";

export const dynamic = "force-dynamic";

export default async function FilesPage({
  searchParams,
}: {
  searchParams: Promise<{ sekme?: string; dosya?: string; proje?: string; alan?: string }>;
}) {
  const q = await searchParams;
  const tab = fileTab(q.sekme);
  const roots = getDeliveryRoots();
  // Kenar çubuğundaki proje bağlantısı (?proje=) Teslimler'i o projeyle açar.
  const activeProject =
    tab === "teslimler" && q.proje && roots.some((r) => r.key === q.proje) ? q.proje : null;
  const t = texts.upper;

  return (
    <>
      {/* Sayfanın tamamı kayar; başlık, sekmeler ve takvim yukarı çıkar, filtre şeridi yapışık kalır. */}
      <PanelPage className="flex flex-col">
        <PageHeader
          wide
          title={t.dosyalar}
          description={tab === "teslimler" ? deliveryText.upper : referenceText.upper}
        />
        <PageTabs
          wide
          label={t.dosyalar}
          aktif={tab}
          sekmeler={[
            { id: "teslimler", label: t.teslimler, href: filesAddress("teslimler") },
            { id: "referanslar", label: t.referanslar, href: filesAddress("referanslar") },
          ]}
        />
        {tab === "teslimler" ? (
          <Deliveries roots={roots} dosya={q.dosya ?? null} activeProject={activeProject} />
        ) : (
          <References alan={q.alan ?? null} />
        )}
      </PanelPage>
    </>
  );
}

function Deliveries({
  roots,
  dosya: file,
  activeProject,
}: {
  roots: ReturnType<typeof getDeliveryRoots>;
  dosya: string | null;
  activeProject: string | null;
}) {
  const initial = {
    projects: roots.map((r) => ({ key: r.key, name: r.name, accentColor: r.accentColor })),
    files: listDeliveriesCached(roots),
  };
  const dirs = Object.fromEntries(roots.map((r) => [r.key, deliveryDir(r)]));
  // Sunucu bileşeni: istek başına bir kez hesaplanır.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  return (
    <>
      <div className="mx-auto w-full max-w-[1680px] shrink-0 px-8 pt-5 mobil:px-4">
        <DeliveryCalendar first={initial.files} now={now} />
      </div>
      <div className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-8 pt-3 pb-4 mobil:px-3">
        <DeliveriesView
          initial={initial}
          initialSelected={file}
          initialProject={activeProject}
          dirs={dirs}
        />
      </div>
    </>
  );
}

function References({ alan: field }: { alan: string | null }) {
  void sendPending().catch(() => {});
  const list = listReferences();
  const items: GridItem[] = list.map((r) => ({
    ...r,
    fieldLabel: fieldName(r.alan),
    coverAddress: r.kapak ? mediaAddress(r.alan, r.konu, r.kapak.yol) : null,
    dateLabel: dateLabel(r.tarih),
  }));
  const numbers = new Map<string, number>();
  for (const r of list) numbers.set(r.alan, (numbers.get(r.alan) ?? 0) + 1);
  const fields = [...numbers]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"))
    .map(([a, number]) => ({ alan: a, etiket: fieldName(a), sayi: number }));
  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-8 pt-5 pb-8 mobil:px-3">
      <ReferenceGrid ogeler={items} fields={fields} initialArea={field} />
    </div>
  );
}
