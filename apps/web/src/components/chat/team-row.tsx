"use client";

// Ekip mesajları sohbette yer kaplamaz: ara sonuç, not ve sistem satırı TEK satıra katlanır
// (ad · tür · özet ›), tıklayınca tam metni açılır. Art arda dörtten fazlası tek özet satırına
// iner ("Ekipten 7 güncelleme ›"). Biten iş ayrı blokta yine tek satır (ilk cümle), soru açık (TeamOpen).
import { ChevronRight } from "lucide-react";
import { memo, useState } from "react";
import { replaceIdsWithNames, useVisibleSetup } from "@/components/first-setup";
import { clockTime } from "@/lib/format";
import { chatExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { Dropdown } from "./collapsible";
import { firstSentence, teamMessage } from "./team-message";
import { sameItems, type SmallItem } from "./timeline";

type Team = Extract<SmallItem, { kind: "ekip" }>;
type Names = Record<string, string> | undefined;

/** Bu sayıdan fazla ardışık küçük mesaj tek özet satırına toplanır. */
const BULK_THRESHOLD = 4;

function InitialLetter({ ad: name }: { ad: string }) {
  return (
    <span
      aria-hidden
      className="bg-bubble text-foreground-soft inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold uppercase"
    >
      {name.slice(0, 1)}
    </span>
  );
}

function TeamLine({
  oge: item,
  adlar: names,
  yeni: newValue,
}: {
  oge: Team;
  adlar: Names;
  yeni?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const m = teamMessage(item.text);
  const name = names?.[item.from] ?? item.from;
  return (
    <div data-ekip-satiri={m.tur} className={newValue ? "s-gir" : undefined}>
      <button
        type="button"
        className="s-satir w-full"
        aria-expanded={open}
        onClick={() => setOpen((a) => !a)}
      >
        <InitialLetter ad={name} />
        <span className="text-foreground-soft shrink-0 font-medium" data-ekip-kimden>
          {name}
        </span>
        <span className="shrink-0">{chatExtraText.teamType[m.tur]}</span>
        {/* Özet açılınca silinmez, solar: ok yerinden oynamaz. */}
        <span className="s-ozet min-w-0 flex-1 truncate" data-gizli={open} aria-hidden={open}>
          {replaceIdsWithNames(m.ozet, names)}
        </span>
        <ChevronRight className="s-ok" aria-hidden />
      </button>
      <Dropdown acik={open}>
        <div className="text-foreground-soft py-1 pl-7 font-sans text-[14px] leading-5 break-words whitespace-pre-wrap">
          {replaceIdsWithNames(m.govde, names)}
          <span className="text-muted-foreground mt-1 block text-[12px] leading-4 tabular-nums">
            {[m.proje, m.no !== undefined ? `#${m.no}` : null, clockTime(item.at)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      </Dropdown>
    </div>
  );
}

function SystemLine({
  metin: raw,
  adlar: names,
  yeni: newValue,
}: {
  metin: string;
  adlar: Names;
  yeni?: boolean;
}) {
  const text = replaceIdsWithNames(raw, names);
  return (
    <div className={cn("s-satir w-full", newValue && "s-gir")} data-sistem-satiri title={text}>
      <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden>
        <span className="bg-border-strong size-1.5 rounded-full" />
      </span>
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

function Lines({ ogeler: items, adlar: names }: { ogeler: SmallItem[]; adlar: Names }) {
  // İlk çizimdeki satırlar (geçmiş, grup açılışı) animasyonsuz; sonradan eklenenler belirir.
  const [first] = useState(() => new Set<SmallItem["id"]>(items.map((o) => o.id)));
  return (
    <div className="flex flex-col gap-1">
      {items.map((o) =>
        o.kind === "ekip" ? (
          <TeamLine key={o.id} oge={o} adlar={names} yeni={!first.has(o.id)} />
        ) : (
          <SystemLine key={o.id} metin={o.text} adlar={names} yeni={!first.has(o.id)} />
        ),
      )}
    </div>
  );
}

/** Art arda gelen küçük ekip/sistem mesajları. */
export const TeamGroup = memo(
  function TeamGroup({ ogeler: items }: { ogeler: SmallItem[] }) {
    const names = useVisibleSetup()?.ekip.adlar;
    const [open, setOpen] = useState(false);
    if (items.length <= BULK_THRESHOLD) return <Lines ogeler={items} adlar={names} />;
    const people = [
      ...new Set(items.flatMap((o) => (o.kind === "ekip" ? [names?.[o.from] ?? o.from] : []))),
    ];
    return (
      <div data-ekip-toplu={items.length}>
        <button
          type="button"
          className="s-satir"
          aria-expanded={open}
          onClick={() => setOpen((a) => !a)}
        >
          <span className="shrink-0">{chatExtraText.teamUpdate(items.length)}</span>
          {people.length > 0 && (
            <span className="min-w-0 truncate">
              · {people.slice(0, 3).join(", ")}
              {people.length > 3 ? ` +${people.length - 3}` : ""}
            </span>
          )}
          <ChevronRight className="s-ok" aria-hidden />
        </button>
        <Dropdown acik={open}>
          <div className="pt-2">
            <Lines ogeler={items} adlar={names} />
          </div>
        </Dropdown>
      </div>
    );
  },
  (a, b) => sameItems(a.ogeler, b.ogeler),
);

/** Biten iş: tek satır (ad · işi bitirdi · #no · ilk cümle ›); tıklayınca tam metin ve kanıt açılır. */
function FinishedLine({ oge: item, adlar: names }: { oge: Team; adlar: Names }) {
  const [open, setOpen] = useState(false);
  const m = teamMessage(item.text);
  const name = names?.[item.from] ?? item.from;
  const summary = chatExtraText.capitalize(replaceIdsWithNames(m.ozet, names));
  return (
    <div data-ekip-acik="teslim" className="font-sans">
      <button
        type="button"
        className="s-satir w-full"
        aria-expanded={open}
        onClick={() => setOpen((a) => !a)}
      >
        <InitialLetter ad={name} />
        <span className="text-foreground-soft shrink-0 font-medium" data-ekip-kimden>
          {name}
        </span>
        <span className="shrink-0">{chatExtraText.finishedTask}</span>
        {m.no !== undefined && <span className="shrink-0 tabular-nums">#{m.no}</span>}
        <span
          className="s-ozet min-w-0 flex-1 truncate text-left"
          data-gizli={open}
          aria-hidden={open}
        >
          {firstSentence(summary)}
        </span>
        <ChevronRight className="s-ok" aria-hidden />
      </button>
      <Dropdown acik={open}>
        <div className="flex flex-col gap-1 py-1 pl-7 text-[14px] leading-5 break-words">
          <p className="text-foreground whitespace-pre-wrap">{summary}</p>
          {m.ayrinti.map((s, i) => (
            <p key={i} className="text-foreground-soft text-[13px]">
              {replaceIdsWithNames(s, names)}
            </p>
          ))}
          <span className="text-muted-foreground text-[12px] leading-4 tabular-nums">
            {[m.proje, clockTime(item.at)].filter(Boolean).join(" · ")}
          </span>
        </div>
      </Dropdown>
    </div>
  );
}

/** Ayrı blokta görünen ekip mesajı: biten iş tek satır, çalışanın sorusu açık. */
export function TeamOpen({ oge: item }: { oge: Team }) {
  const names = useVisibleSetup()?.ekip.adlar;
  const m = teamMessage(item.text);
  if (m.tur === "teslim") return <FinishedLine oge={item} adlar={names} />;
  const name = names?.[item.from] ?? item.from;
  return (
    <div data-ekip-acik={m.tur} className="flex flex-col gap-1 font-sans">
      <span className="text-muted-foreground flex min-h-6 items-center gap-2 text-[14px] leading-5">
        <InitialLetter ad={name} />
        <span className="text-foreground-soft font-medium" data-ekip-kimden>
          {name}
        </span>
        <span>{chatExtraText.asking}</span>
        {m.no !== undefined && <span className="tabular-nums">· #{m.no}</span>}
      </span>
      <p className="text-foreground pl-7 text-[14px] leading-5 break-words whitespace-pre-wrap">
        {chatExtraText.capitalize(replaceIdsWithNames(m.govde.replace(/^Soru:\s*/i, ""), names))}
      </p>
    </div>
  );
}
