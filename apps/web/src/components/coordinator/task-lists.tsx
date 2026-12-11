"use client";

// Sohbetteki canlı iş listeleri, ekrandaki tek iş göstergesi (başlıktaki gidişat listesi kalktı):
// her iş Claude Code yapılacaklar listesinin diliyle tek sade satır (durum işareti, başlık, sağda
// çalışan · adım · süre), açılınca adımları; işler proje başlığı altında gruplu. Çubuk yok. Veri iş defteri + ekip etkinliğinden
// (/api/team/progress); `is ara` sıradaki adımı, `is teslim` hepsini bitirir. Biten iş kendiliğinden
// katlanır. Yazma kutusunun üstünde durur: sohbet akarken ilerleme hep görünür kalır.
import { durationText } from "@workspace/shared";
import { Check, ChevronRight, CircleHelp } from "lucide-react";
import { useEffect, useState } from "react";
import { Dropdown } from "@/components/chat/collapsible";
import { useVisibleSetup } from "@/components/first-setup";
import { accentClass } from "@/components/status";
import type { ProgressAnswer } from "@/lib/task-progress-data";
import {
  type TaskGroup,
  type TaskCard,
  type ListProject,
  taskLists,
  listSummary,
} from "@/lib/task-lists";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { MOBILE_QUERY } from "@/lib/use-mobile";
import { cn } from "@/lib/utils";
import { Entry } from "./todos";

const t = lazy(() => texts.sohbet.isler);
const COLLAPSED_KEY = "sohbet-isler-katli";
/** İş varken yoklama aralığı; yokken seyrek (yeni iş verilince en geç bu kadar sonra görünür). */
const LIVE_MS = 2500;
const IDLE_MS = 8000;

interface Answer {
  gidisat?: ProgressAnswer;
  projeler?: ListProject[];
}

function readCollapsed(): boolean {
  try {
    const record = localStorage.getItem(COLLAPSED_KEY);
    // Tercih yokken telefonda katlı başlar: ekran sohbete kalır, özet başlıkta görünür.
    if (record === null) return window.matchMedia(MOBILE_QUERY).matches;
    return record === "1";
  } catch {
    return false;
  }
}

/** Gidişatı yoklar; sekme arkadayken durur, öne gelince hemen tazeler. */
function useTaskGroups(project: string | null, address: string): TaskGroup[] {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const hasTasks = (answer?.gidisat?.tasks.length ?? 0) > 0;
  useEffect(() => {
    let cancel = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(address, { cache: "no-store" });
        if (!res.ok) return;
        const v = (await res.json()) as Answer;
        if (!cancel) setAnswer(v);
      } catch {
        // Sunucu yeniden başlıyor olabilir: son bilinen liste kalır, sıradaki yoklama dener.
      }
    };
    void load();
    const id = window.setInterval(() => void load(), hasTasks ? LIVE_MS : IDLE_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      cancel = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", load);
    };
  }, [address, hasTasks]);
  if (!answer?.gidisat) return [];
  return taskLists(answer.gidisat, answer.projeler ?? [], project);
}

/** İşin durum işareti: sürüyor dönen yay, cevap bekliyor soru, bitti dolu daire + onay. */
function TaskMarker({ durum: status }: { durum: TaskCard["durum"] }) {
  if (status === "bitti")
    return (
      <span className="bg-muted-foreground text-background inline-flex size-4 shrink-0 items-center justify-center rounded-full">
        <Check className="size-2.5" strokeWidth={3.25} aria-hidden />
      </span>
    );
  if (status === "bekliyor")
    return (
      <CircleHelp className="text-status-waiting size-4 shrink-0" strokeWidth={1.5} aria-hidden />
    );
  return (
    <span className="relative inline-flex size-4 shrink-0" aria-hidden>
      <span className="border-border-strong absolute inset-0 rounded-full border-[1.5px]" />
      <span className="border-t-foreground absolute inset-0 animate-spin rounded-full border-[1.5px] border-transparent [animation-duration:900ms] motion-reduce:animate-none" />
    </span>
  );
}

function TaskItem({
  is,
  yeni: newValue,
  openStarts,
  ad: name,
}: {
  is: TaskCard;
  yeni: boolean;
  /** Süren iş kendiliğinden açık mı (yer varsa); biten iş hep katlı başlar. */
  openStarts: boolean;
  ad: string;
}) {
  const done = is.durum === "bitti";
  // Elle açma/kapama işin o hâli için geçerlidir: iş bitince tercih düşer, satır kendiliğinden katlanır.
  const [manual, setManual] = useState<{ bitti: boolean; acik: boolean } | null>(null);
  const open = manual && manual.bitti === done ? manual.acik : !done && openStarts;
  const dropdown = is.total > 0;
  // Katlıyken süren adım alt satırda yazar: liste kapalı da olsa işin nerede olduğu okunur.
  const ongoingStep = is.adimlar.find((a) => a.status === "suruyor")?.text;
  const now = done
    ? null
    : is.durum === "bekliyor"
      ? t.cevapBekliyor
      : open
        ? is.simdi
        : (ongoingStep ?? is.simdi);
  // Kim, kaçıncı adımda, ne zamandır: tek soluk bilgi, başlığın sağında.
  const info = [name, dropdown && `${is.complete}/${is.total}`, durationText(is.sureMs)]
    .filter(Boolean)
    .join(" · ");
  const hint = is.kalan ? `${is.baslik} · ${t.kalan(is.kalan)}` : is.baslik;
  const upper = (
    <>
      <span className="flex h-5 items-center">
        <TaskMarker durum={is.durum} />
      </span>
      <span
        data-is-baslik
        className={cn(
          "min-w-0 flex-1 truncate transition-colors duration-(--sure-orta) ease-out",
          done ? "text-muted-foreground" : "text-foreground",
        )}
        title={hint}
      >
        {is.baslik}
      </span>
      <span data-is-bilgi className="text-muted-foreground shrink-0 text-[12px] tabular-nums">
        {info}
      </span>
      {dropdown && <ChevronRight className="s-ok text-muted-foreground" aria-hidden />}
    </>
  );
  const className =
    "flex min-h-7 w-full items-center gap-2 px-3 py-1 text-left text-[13px] leading-5";
  return (
    <li data-is={is.no} data-is-durum={is.durum} className={cn(newValue && "s-gir")}>
      {dropdown ? (
        <button
          type="button"
          aria-expanded={open}
          aria-label={t.ac(is.baslik)}
          onClick={() => setManual({ bitti: done, acik: !open })}
          className={cn(
            className,
            "hover:bg-muted/60 active:bg-muted focus-visible:ring-brand/40 rounded-lg outline-none transition-colors duration-(--sure-hizli) ease-out focus-visible:ring-2",
          )}
        >
          {upper}
        </button>
      ) : (
        <div className={className}>{upper}</div>
      )}
      {now && (
        <p
          data-is-simdi
          className="text-muted-foreground truncate pr-3 pb-1 pl-9 text-[12px] leading-4"
          title={now}
        >
          {now}
        </p>
      )}
      {dropdown && (
        <Dropdown acik={open}>
          <ol className="pr-3 pb-1 pl-9">
            {is.adimlar.map((a, i) => (
              <Entry key={i} y={{ id: String(i), text: a.text, status: a.status }} />
            ))}
          </ol>
        </Dropdown>
      )}
    </li>
  );
}

function Group({
  grup: group,
  firstNumbers,
  openStarts,
}: {
  grup: TaskGroup;
  firstNumbers: ReadonlySet<number>;
  openStarts: boolean;
}) {
  const names = useVisibleSetup()?.ekip.adlar;
  return (
    <div data-is-grubu={group.slug ?? "genel"} className="border-border border-t first:border-t-0">
      <h3 className="text-muted-foreground flex h-8 items-center gap-2 px-3 pt-1 text-[12px] leading-4 font-medium">
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            group.renk ? accentClass(group.renk) : "bg-border-strong",
          )}
        />
        <span className="min-w-0 truncate">{group.ad}</span>
        <span className="ml-auto shrink-0 font-normal tabular-nums">
          {t.isSayisi(group.isler.length)}
        </span>
      </h3>
      <ul className="px-0 pb-1">
        {group.isler.map((k) => (
          <TaskItem
            key={k.no}
            is={k}
            yeni={!firstNumbers.has(k.no)}
            openStarts={openStarts}
            ad={names?.[k.rol] ?? k.calisan}
          />
        ))}
      </ul>
    </div>
  );
}

export function TaskLists({
  proje: project,
  compact = false,
  address = "/api/team/progress",
}: {
  /** Sohbetin projesi (slug); null → Genel sohbet, bütün projeler gruplu. */
  proje: string | null;
  /** Soru kartı cevap beklerken yalnız başlık satırı. */
  compact?: boolean;
  address?: string;
}) {
  const groups = useTaskGroups(project, address);
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== "undefined" && readCollapsed(),
  );
  // İlk veride gelen işler animasyonsuz çizilir; sonradan verilen iş belirerek girer.
  const [firstNumbers, setFirstNumbers] = useState<ReadonlySet<number> | null>(null);
  if (groups.length === 0) return null;
  const first = firstNumbers ?? new Set(groups.flatMap((x) => x.isler.map((k) => k.no)));
  if (firstNumbers === null) setFirstNumbers(first);

  const summary = listSummary(groups);
  // Tek iş sürerken adımları açık başlar. Birden çok işte her iş katlı başlar (süren adım alt satırda
  // yazar): bütün projeler tek bakışta görünür, sohbete de yer kalır; istenen iş tıklanıp açılır.
  const openStarts = summary.ongoing <= 1;
  const open = !collapsed && !compact;
  const change = () => {
    const newValue = !collapsed;
    setCollapsed(newValue);
    try {
      localStorage.setItem(COLLAPSED_KEY, newValue ? "1" : "0");
    } catch {
      // gizli pencere: tercih yalnız bu oturumda
    }
  };

  return (
    <section
      aria-label={t.baslik}
      data-is-listeleri
      className="bg-card shadow-composer animate-rozet relative z-10 mb-2 rounded-xl border font-sans"
    >
      {/* Sohbetin bu kutuya doğru solması (alttaki kutuların solgusu bu kutu varken çizilmez). */}
      <span
        aria-hidden
        className="from-background pointer-events-none absolute inset-x-0 bottom-[calc(100%+1px)] h-7 bg-linear-to-t to-transparent"
      />
      <button
        type="button"
        onClick={change}
        aria-expanded={open}
        disabled={compact}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-brand/40 flex h-9 w-full items-center gap-2 rounded-xl px-3 text-[13px] font-medium outline-none transition-colors duration-(--sure-hizli) ease-out focus-visible:ring-2"
      >
        <span className="text-foreground-soft shrink-0">{t.baslik}</span>
        <span className="min-w-0 truncate font-normal tabular-nums">
          {[
            summary.ongoing > 0 && t.suruyor(summary.ongoing),
            summary.biten > 0 && t.bitti(summary.biten),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <ChevronRight className="s-ok ml-auto" aria-hidden />
      </button>
      <Dropdown acik={open}>
        {/* Koordinatörün kendi yapılacaklar kutusu da açıkken liste kısalır: sohbete yer kalır. */}
        <div className="s-is-govde overflow-y-auto overscroll-contain border-t">
          {groups.map((x) => (
            <Group
              key={x.slug ?? `?${x.ad}`}
              grup={x}
              firstNumbers={first}
              openStarts={openStarts}
            />
          ))}
        </div>
      </Dropdown>
    </section>
  );
}
