"use client";

// docx / pptx / xlsx / zip / ipynb için içerik özeti: ızgara kartında mini görünüm (OzetKucuk),
// sağ panelde okunur görünüm (OzetOnizleme). Özet sunucudan gelir (/api/deliveries/summary), URL başına
// tek istek bellekte önbelleklenir; 204/hata null döner.
import { useEffect, useState } from "react";
import type { Delivery } from "@/lib/deliveries";
import { deliveryExtraText } from "@/lib/strings-extra";
import type { DeliverySummary } from "@/lib/delivery-summary";
import {
  writeSize,
  more,
  languageName,
  inputName,
  cardMeta,
  panelMeta,
} from "./summary-preview-helper";

export function summaryUrl(f: Delivery): string {
  const path = f.path.split("/").map(encodeURIComponent).join("/");
  const v = encodeURIComponent(`${f.modifiedAt}-${f.size}`);
  return `/api/deliveries/summary/${encodeURIComponent(f.project)}/${path}?v=${v}`;
}

const summaries = new Map<string, Promise<DeliverySummary | null>>();
function fetchSummary(url: string): Promise<DeliverySummary | null> {
  let p = summaries.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.status === 200 ? (r.json() as Promise<DeliverySummary>) : null))
      .catch(() => null);
    summaries.set(url, p);
  }
  return p;
}

/** undefined: yükleniyor; null: özet yok; aksi hâlde özet. `aktif` false iken istek atılmaz. */
export function useSummary(
  file: Delivery,
  active = true,
  onIncoming?: (summary: DeliverySummary | null) => void,
): DeliverySummary | null | undefined {
  const url = summaryUrl(file);
  const [result, setResult] = useState<{ url: string; ozet: DeliverySummary | null } | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void fetchSummary(url).then((summary) => {
      if (!live) return;
      setResult({ url, ozet: summary });
      onIncoming?.(summary);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onGelen kararlı olmak zorunda değil
  }, [url, active]);
  return result?.url === url ? result.ozet : undefined;
}

const codeCell = (type: string) => type === "code";

/** Izgara kartı: 4:3 kutuyu dolduran mini özet (alta doğru solar). */
export function SummarySmall({ ozet: summary }: { ozet: DeliverySummary }) {
  const meta = cardMeta(summary);
  return (
    <div className="bg-card animate-in fade-in text-muted-foreground absolute inset-0 flex flex-col overflow-hidden px-3 pt-2.5 duration-(--sure-orta)">
      <div className="min-h-0 flex-1 overflow-hidden">{smallBody(summary)}</div>
      {meta && (
        <p className="text-subtle-foreground relative z-10 shrink-0 py-1.5 text-[8px] tabular-nums">
          {meta}
        </p>
      )}
      <div className="from-card pointer-events-none absolute inset-x-0 bottom-5 h-6 bg-gradient-to-t to-transparent" />
    </div>
  );
}

function smallBody(o: DeliverySummary) {
  switch (o.tur) {
    case "pptx":
      return (
        <ol className="flex flex-col gap-[3px] text-[8px] leading-[1.35]">
          {o.basliklar.slice(0, 9).map((b, i) => (
            <li key={i} className="flex gap-1.5">
              <span className="text-subtle-foreground w-3 shrink-0 text-right tabular-nums">
                {i + 1}
              </span>
              <span className="truncate">{b}</span>
            </li>
          ))}
        </ol>
      );
    case "docx":
      return (
        <div className="font-serif text-[7.5px] leading-[1.45]">
          {o.baslik && (
            <p className="text-foreground mb-1 text-[9px] leading-tight font-semibold">
              {o.baslik}
            </p>
          )}
          {o.paragraflar.slice(0, 4).map((p, i) => (
            <p key={i} className="mb-1">
              {p}
            </p>
          ))}
        </div>
      );
    case "xlsx":
      return (
        <div className="flex flex-col text-[8px] leading-[1.35]">
          {o.sayfalar.slice(0, 8).map((s, i) => (
            <div key={i} className="border-border flex justify-between gap-2 border-b py-[3px]">
              <span className="truncate">{s.ad}</span>
              {s.boyut && (
                <span className="text-subtle-foreground shrink-0 font-mono">{s.boyut}</span>
              )}
            </div>
          ))}
        </div>
      );
    case "zip":
      return (
        <ul className="flex flex-col font-mono text-[7.5px] leading-[1.5]">
          {o.girdiler.slice(0, 12).map((g, i) => (
            <li key={i} className="truncate">
              {inputName(g)}
            </li>
          ))}
        </ul>
      );
    case "ipynb":
      return (
        <div className="flex flex-col gap-1 text-[7.5px] leading-[1.4]">
          {o.ilkHucreler.slice(0, 5).map((h, i) =>
            codeCell(h.tur) ? (
              <pre
                key={i}
                className="border-border overflow-hidden border-l-2 pl-1.5 font-mono whitespace-pre-wrap"
              >
                {h.satirlar.slice(0, 4).join("\n")}
              </pre>
            ) : (
              <p key={i} className="line-clamp-2">
                {h.satirlar.slice(0, 3).join(" ")}
              </p>
            ),
          )}
        </div>
      );
  }
}

/** Kart katmanı: özeti alır, gelince mini görünümü çizer ve `onHazir` çağırır (204'te çağırmaz). */
export function SummaryLayer({ file, onReady }: { file: Delivery; onReady: () => void }) {
  const summary = useSummary(file, true, (o) => o && onReady());
  return summary ? <SummarySmall ozet={summary} /> : null;
}

const ZIP_MAX = 20;

/** Sağ panel: okunur özet. Yükleme sürerken `iskelet`, özet yoksa `yedek` çizilir. */
export function SummaryPreview({
  file,
  actions,
  yedek: backup,
  skeleton,
}: {
  file: Delivery;
  actions: React.ReactNode;
  yedek: React.ReactNode;
  skeleton: React.ReactNode;
}) {
  const summary = useSummary(file);
  if (summary === undefined) return <>{skeleton}</>;
  if (summary === null) return <>{backup}</>;
  return (
    <div className="flex size-full flex-col">
      <p className="text-muted-foreground border-border shrink-0 border-b px-6 py-2.5 text-xs tabular-nums">
        {panelMeta(summary, file.size)}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-[72ch] text-[13px] leading-relaxed">{panelBody(summary)}</div>
      </div>
      <div className="border-border flex shrink-0 justify-center gap-2 border-t px-6 py-3">
        {actions}
      </div>
    </div>
  );
}

function panelBody(o: DeliverySummary) {
  switch (o.tur) {
    case "pptx": {
      const remaining = more(o.slayt, o.basliklar.length, "slayt");
      return (
        <ol className="flex flex-col gap-1.5">
          {o.basliklar.map((b, i) => (
            <li key={i} className="flex gap-3">
              <span className="text-subtle-foreground w-6 shrink-0 text-right tabular-nums">
                {i + 1}
              </span>
              <span>{b}</span>
            </li>
          ))}
          {remaining && <li className="text-subtle-foreground pl-9">{remaining}</li>}
        </ol>
      );
    }
    case "docx":
      return (
        <div className="font-serif text-[14px]">
          {o.baslik && <h3 className="mb-3 font-sans text-[15px] font-semibold">{o.baslik}</h3>}
          {o.paragraflar.map((p, i) => (
            <p key={i} className="mb-3">
              {p}
            </p>
          ))}
        </div>
      );
    case "xlsx":
      return (
        <table className="w-full text-left">
          <thead>
            <tr className="text-subtle-foreground border-border border-b text-xs">
              <th className="py-1.5 font-medium">{deliveryExtraText.ozet.pageTitle}</th>
              <th className="py-1.5 font-medium">{deliveryExtraText.ozet.intervalTitle}</th>
            </tr>
          </thead>
          <tbody>
            {o.sayfalar.map((s, i) => (
              <tr key={i} className="border-border border-b">
                <td className="py-1.5 pr-4">{s.ad}</td>
                <td className="text-muted-foreground py-1.5 font-mono text-xs">{s.boyut ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "zip": {
      const show = o.girdiler.slice(0, ZIP_MAX);
      const remaining = more(o.girdiSayisi, show.length);
      return (
        <ul className="flex flex-col">
          {show.map((g, i) => (
            <li key={i} className="border-border flex justify-between gap-4 border-b py-1.5">
              <span className="truncate font-mono text-xs">{inputName(g)}</span>
              {!g.klasor && (
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {writeSize(g.boyut)}
                </span>
              )}
            </li>
          ))}
          {remaining && <li className="text-subtle-foreground pt-2 text-xs">{remaining}</li>}
        </ul>
      );
    }
    case "ipynb": {
      const remaining = more(o.hucre, o.ilkHucreler.length, "hucre");
      return (
        <div className="flex flex-col gap-3">
          {o.ilkHucreler.map((h, i) =>
            codeCell(h.tur) ? (
              <pre
                key={i}
                className="bg-muted/60 border-border overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-[1.6]"
              >
                {h.satirlar.join("\n")}
              </pre>
            ) : (
              <p key={i} className="whitespace-pre-wrap">
                {h.satirlar.join("\n")}
              </p>
            ),
          )}
          <p className="text-subtle-foreground text-xs">
            {[remaining, languageName(o.dil), deliveryExtraText.ozet.codeText(o.kod, o.markdown)]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      );
    }
  }
}
