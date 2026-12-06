// Referans ayrıntısı: tüm kareler (büyük galeri, tam ekran), kullanıcının sözü ve NEDEN, katlı TARIF
// (teknik), kaynak bağlantısı, sil düğmesi (Geri Dönüşüm Kutusu'na, geri alınabilir).
import { join } from "node:path";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ApprovalGallery, type GalleryItem } from "@/components/approvals/gallery";
import { ShowMd } from "@/components/references/md-view";
import { DetailDeleteButton } from "@/components/references/delete";
import { Folded } from "@/components/ui/folded";
import { referenceText as t } from "@/lib/strings";
import {
  fieldName,
  mediaAddress,
  referenceDetail,
  referenceRoot,
  dateLabel,
} from "@/lib/references";

export const dynamic = "force-dynamic";

function parse(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

export default async function ReferencePage({
  params,
}: {
  params: Promise<{ alan: string; konu: string }>;
}) {
  const p = await params;
  const field = parse(p.alan);
  const topic = parse(p.konu);
  const r = referenceDetail(field, topic);
  const back = { href: "/dosyalar?sekme=referanslar", label: t.back };

  if (!r)
    return (
      <>
        <PageHeader back={back} title={t.notFound} description={t.notFoundHint} />
      </>
    );

  const gallery: GalleryItem[] = r.medya
    .filter((m) => m.tur !== "ses")
    .map((m) => ({ src: mediaAddress(r.alan, r.konu, m.yol), tur: m.tur as "gorsel" | "video" }));
  // Kapak galeride ilk sırada.
  if (r.kapak) {
    const i = gallery.findIndex((g) => g.src === mediaAddress(r.alan, r.konu, r.kapak!.yol));
    if (i > 0) gallery.unshift(...gallery.splice(i, 1));
  }
  const voices = r.medya.filter((m) => m.tur === "ses");
  const root = referenceRoot();

  return (
    <>
      <PageHeader
        wide
        back={back}
        eyebrow={
          <span>
            {fieldName(r.alan)} · <span className="tabular-nums">{dateLabel(r.tarih)}</span>
          </span>
        }
        title={r.baslik}
        description={r.ozet ?? undefined}
        right={
          <div className="flex items-center gap-2">
            <DetailDeleteButton hedef={{ alan: r.alan, konu: r.konu, baslik: r.baslik }} />
            {r.kaynak && (
              <a
                href={r.kaynak}
                target="_blank"
                rel="noreferrer"
                className="bg-card hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors active:scale-[0.97]"
              >
                <ExternalLink className="size-3.5" aria-hidden />
                {t.kaynak}
              </a>
            )}
          </div>
        }
      />
      <div className="mx-auto grid w-full max-w-[1680px] gap-8 px-8 pt-5 pb-10 mobil:px-3 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Dar ekranda sıra: kareler, neden, tarif (sol sütun açılır, öğeler ızgaraya katılır). */}
        <div className="flex min-w-0 flex-col gap-4 max-xl:contents">
          {gallery.length > 0 && <ApprovalGallery baslik={r.baslik} once={null} ogeler={gallery} />}
          {voices.map((s) => (
            <div
              key={s.yol}
              className="bg-panel-card flex flex-col gap-2 rounded-xl border px-4 py-3"
            >
              <span className="text-muted-foreground text-xs">{s.yol}</span>
              <audio src={mediaAddress(r.alan, r.konu, s.yol)} controls className="w-full" />
            </div>
          ))}
          <section className="mt-2 border-t pt-4 max-xl:order-3">
            <Folded title={t.tarif} meta={t.recipeMeta}>
              {r.tarif ? (
                <ShowMd metin={r.tarif} skipTitle className="max-w-[860px] text-[13px]" />
              ) : (
                <p className="text-muted-foreground text-[13px]">{t.noRecipe}</p>
              )}
              {root && (
                <p className="text-subtle-foreground mt-4 text-xs">
                  {t.klasor}:{" "}
                  <code className="font-mono [overflow-wrap:anywhere]">
                    {join(root, r.alan, r.konu)}
                  </code>
                </p>
              )}
            </Folded>
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-6 max-xl:order-2">
          <section className="flex flex-col gap-3">
            <h2 className="text-subtle-foreground text-[12px] leading-5 font-semibold">
              {t.neden}
            </h2>
            {r.soz && (
              <p className="text-foreground font-serif text-[16px] leading-snug">“{r.soz}”</p>
            )}
            {r.neden ? (
              <ShowMd metin={r.neden} skipTitle />
            ) : (
              <p className="text-muted-foreground text-[13px]">{t.noReason}</p>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
