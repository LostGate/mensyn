"use client";

// Sohbet cevabının Markdown çizimi: başlık, iç içe madde/numaralı liste, hizalı tablo (yatay
// kaydırma), alıntı, yatay çizgi, kod bloğu, **kalın**, *eğik*, ~~çizili~~, `kod`, bağlantı ve
// kaynak çipi. HTML üretmez; React metni her zaman kaçışlı basar. Görünüm chat.css (.s-yazi).
// Akarken yeni gelen metin soluktan belirir (stream-reveal.ts); geçmiş mesaj animasyonsuz basılır.
import { Fragment, memo, useLayoutEffect, useState, type ReactNode } from "react";
import {
  APPEARING_MS,
  splitForReveal,
  drawingParts,
  processTrace,
  newTrace,
  type FlowTrace,
  type FlowCounter,
} from "./stream-reveal";
import { chatExtraText } from "@/lib/strings-extra";
import { columnWidths, hideHalfFence, hideHalfLine } from "./stream-table";
import { CodeBlock } from "./code-block";
import {
  separateToBlocks,
  lineInner,
  numberColumn,
  type Alignment,
  type List,
} from "./markdown-parse";
import { useSidePanel } from "./side-panel-context";

/** Düz metni basar; akışta genç kelimeler yalnız opaklıkla belirir. */
function Plain({ text, s }: { text: string; s: FlowCounter }): ReactNode {
  const pieces = splitForReveal(text, s);
  if (pieces.length === 1 && pieces[0]!.delay === undefined) return text;
  return pieces.map((p) =>
    p.delay === undefined ? (
      <Fragment key={p.bas}>{p.metin}</Fragment>
    ) : (
      <span
        key={p.bas}
        className="akis-kelime"
        style={{ animationDelay: `${p.delay}ms`, animationDuration: `${APPEARING_MS}ms` }}
      >
        {p.metin}
      </span>
    ),
  );
}

// Bileşen değil düz işlev: sayaç tek çizim içinde belge sırasıyla ilerlemeli.
function inline(text: string, s: FlowCounter): ReactNode {
  return lineInner(text).map((p, i) => {
    switch (p.tur) {
      case "kalin":
        return <strong key={i}>{inline(p.metin, s)}</strong>;
      case "egik":
        return <em key={i}>{inline(p.metin, s)}</em>;
      case "cizili":
        return <s key={i}>{inline(p.metin, s)}</s>;
      case "kod":
        return (
          <code key={i} className="s-ici">
            {Plain({ text: p.metin, s })}
          </code>
        );
      case "bag":
        if (p.chip) {
          s.konum += p.metin.length;
          return (
            <a
              key={i}
              href={p.url}
              target="_blank"
              rel="noreferrer noopener"
              title={p.url}
              className="s-cip"
              data-kaynak-cipi
            >
              <span>{p.metin}</span>
            </a>
          );
        }
        return (
          <a key={i} href={p.url} target="_blank" rel="noreferrer noopener" className="s-bag">
            {inline(p.metin, s)}
          </a>
        );
      default:
        return <Fragment key={i}>{Plain({ text: p.metin, s })}</Fragment>;
    }
  });
}

function ListView({ liste: list, s }: { liste: List; s: FlowCounter }): ReactNode {
  const Label = list.ordered ? "ol" : "ul";
  return (
    <Label>
      {list.maddeler.map((m, i) => (
        <li key={i} value={list.ordered ? m.no : undefined}>
          {inline(m.metin, s)}
          {m.alt.map((a, j) => (
            <Fragment key={j}>{ListView({ liste: a, s })}</Fragment>
          ))}
        </li>
      ))}
    </Label>
  );
}

const PANEL_COLUMN = 6;
const PANEL_ROW = 14;

/** Geniş ya da uzun tabloda "Panelde aç": tablo sohbetin yanında tam genişlikte okunur. */
function TablePanelButton({
  satirlar: lines,
  alignment,
}: {
  satirlar: string[][];
  alignment: Alignment[];
}) {
  const panel = useSidePanel();
  if (!panel) return null;
  return (
    <button
      type="button"
      className="s-satir mt-2 text-[13px]"
      onClick={() =>
        panel.ac({
          tur: "tablo",
          baslik: lines[0]?.[0] || chatExtraText.tablo,
          satirlar: lines,
          alignment,
        })
      }
    >
      {chatExtraText.inPanel}
    </button>
  );
}

export function TableView({
  satirlar: lines,
  alignment,
  s,
  fixedColumn = false,
  panelButton = true,
}: {
  satirlar: string[][];
  alignment: Alignment[];
  s?: FlowCounter;
  fixedColumn?: boolean;
  panelButton?: boolean;
}) {
  const counter: FlowCounter = s ?? { konum: 0, pieces: [], simdi: 0 };
  const [start, ...body] = lines;
  // Akan tabloda sütunlar sabittir (gövde geldikçe kaymaz) ama en uzun kelime her zaman sığar.
  const width = fixedColumn && start ? columnWidths(start, body) : null;
  const columnAlignment = (start ?? []).map(
    (_, j): Alignment => alignment[j] ?? (numberColumn(body, j) ? "sag" : null),
  );
  const large = (start?.length ?? 0) >= PANEL_COLUMN || body.length >= PANEL_ROW;
  return (
    <div>
      <div className="s-tablo-sarmal" data-tablo tabIndex={0}>
        <table
          className="s-tablo"
          data-genis={(start?.length ?? 0) > 5 || undefined}
          data-sabit={width ? "" : undefined}
          style={width ? { tableLayout: "fixed", width: "100%" } : undefined}
        >
          {width && (
            <colgroup>
              {width.map((g, j) => (
                <col key={j} style={{ width: `${g}ch` }} />
              ))}
            </colgroup>
          )}
          <thead>
            <tr>
              {start?.map((c, j) => (
                <th key={j} data-hiza={columnAlignment[j] ?? undefined}>
                  {inline(c, counter)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r, j) => (
              <tr key={j}>
                {(start ?? r).map((_, k) => (
                  <td key={k} data-hiza={columnAlignment[k] ?? undefined}>
                    {inline(r[k] ?? "", counter)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {panelButton && large && !fixedColumn && (
        <TablePanelButton satirlar={lines} alignment={alignment} />
      )}
    </div>
  );
}

function textBlocks(text: string, s: FlowCounter, fixedColumn: boolean): ReactNode {
  return separateToBlocks(text).map((b, i) => {
    switch (b.tur) {
      case "h": {
        const H = (["h1", "h2", "h3"] as const)[b.seviye - 1]!;
        return <H key={i}>{inline(b.metin, s)}</H>;
      }
      case "tablo":
        // Düz çağrı: sayaç belge sırasıyla ilerlesin (bileşen olarak sonradan çizilirdi).
        return (
          <Fragment key={i}>
            {TableView({ satirlar: b.satirlar, alignment: b.alignment, s, fixedColumn })}
          </Fragment>
        );
      case "liste":
        return <Fragment key={i}>{ListView({ liste: b.liste, s })}</Fragment>;
      case "alinti":
        return <blockquote key={i}>{textBlocks(b.metin, s, fixedColumn)}</blockquote>;
      case "cizgi":
        return <hr key={i} />;
      default:
        return <p key={i}>{inline(b.satirlar.join("\n"), s)}</p>;
    }
  });
}

export const ChatMarkdown = memo(function ChatMarkdown({
  text: rawText,
  flowing = false,
}: {
  text: string;
  flowing?: boolean;
}) {
  // Akarken yarım çit ve yarım tablo satırı gizlenir (kod bloğu açıkken tabloya dokunulmaz).
  const fenceless = flowing ? hideHalfFence(rawText) : rawText;
  const text =
    flowing && fenceless.split("```").length % 2 === 1 ? hideHalfLine(fenceless) : fenceless;
  // İz çizimler arasında yaşayan değişken bir nesne; yalnız layout effect'te yazılır.
  const [trace] = useState<FlowTrace>(newTrace);
  // Bu bileşende akmış mesaj, akış bitince de sabit sütunlu kalır (bitişte zıplama olmasın);
  // geçmişten yüklenen mesaj tablosu içeriğe göre genişler.
  const fixedColumn = flowing || trace.flowed;
  // Belirme gecikmesi çizim anına göre hesaplanır; aynı çizimin tekrarı aynı sonucu verir.
  // eslint-disable-next-line react-hooks/purity -- kasıtlı: zaman damgası animasyon gecikmesine girer
  const now = typeof performance === "undefined" ? 0 : performance.now();
  const { pieces, yeni: newValue } = drawingParts(trace, text.length, flowing, now);
  const s: FlowCounter = { konum: 0, pieces, simdi: now };
  const parts = text.split(/```/);
  const content = parts.map((part, i) => {
    if (i % 2 === 1) {
      const lang = /^([\w+#.-]*)\n/.exec(part)?.[1] ?? "";
      const code = part.replace(/^[\w+#.-]*\n/, "").replace(/\n$/, "");
      s.konum += code.length;
      // Son parça ve çitin kapanışı gelmediyse blok hâlâ akıyor.
      const open = flowing && i === parts.length - 1;
      return <CodeBlock key={i} kod={code} dil={lang} flowing={open} />;
    }
    return <Fragment key={i}>{textBlocks(part, s, fixedColumn)}</Fragment>;
  });
  const pressed = s.konum;
  useLayoutEffect(() => {
    processTrace(trace, pressed, text.length, newValue, now, flowing);
  });
  return <div className="s-yazi">{content}</div>;
});
