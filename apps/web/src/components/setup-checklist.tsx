"use client";
// İlk açılış kontrol listesi (ana ekran, üst çubuğun altı): Claude girişi, klasör güveni, koordinatör
// ve çalışan terminalleri canlı durumla. Takılan ilk maddenin tek cümlelik çözümü ve tek düğmesi
// altta. Hepsi hazır olunca kısa bir "hazır" anından sonra kapanır; sunucu bayrağı "done" yazar,
// kart bir daha görünmez (Ayarlar > Ekip'ten yeniden açılır).
import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, CircleDashed, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { lazy } from "@/lib/language";
import { DURATION } from "@/lib/motion";
import {
  checklistView,
  type ChecklistAction,
  type ChecklistItem,
  type ChecklistItemId,
  type ChecklistSignals,
  type WaitingFor,
} from "@/lib/setup-checklist";
import { checklistText } from "@/lib/strings-checklist";
import { cn } from "@/lib/utils";

const t = lazy(() => checklistText);

const POLL_MS = 2_500;
/** Hepsi hazır olduktan sonra "hazır" görünümünün ekranda kaldığı süre. */
const DONE_HOLD_MS = 1_600;

type Phase = "open" | "done" | "closing" | "gone";
type ActionState = "idle" | "busy" | "opened" | "failed";

/** Hazır olmayan maddelerin bekleme başlangıcı: yeni sinyalde hazır olan silinir, yeni bekleyen eklenir. */
function nextSince(
  prev: Partial<Record<ChecklistItemId, number>>,
  signals: ChecklistSignals,
  now: number,
): Partial<Record<ChecklistItemId, number>> {
  const next: Partial<Record<ChecklistItemId, number>> = {};
  for (const item of checklistView(signals).items) {
    if (item.state !== "ready") next[item.id] = prev[item.id] ?? now;
  }
  return next;
}

export function SetupChecklist({ initial }: { initial: ChecklistSignals }) {
  const [signals, setSignals] = useState(initial);
  const [since, setSince] = useState(() => nextSince({}, initial, Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [phase, setPhase] = useState<Phase>("open");
  const [action, setAction] = useState<ActionState>("idle");
  const waitingFor: WaitingFor = {};
  for (const [id, at] of Object.entries(since) as [ChecklistItemId, number][]) {
    waitingFor[id] = Math.max(0, now - at);
  }
  const view = checklistView(signals, waitingFor);
  const restart = (id: ChecklistItemId) => setSince((s) => ({ ...s, [id]: Date.now() }));

  // Canlı durum: kart açıkken yoklanır; başka yerden kapatıldıysa (Gizle) kart da kapanır.
  useEffect(() => {
    if (phase !== "open") return;
    let off = false;
    const load = async () => {
      try {
        const r = await fetch("/api/setup-checklist", { cache: "no-store" });
        if (!r.ok || off) return;
        const v = (await r.json()) as { visible: boolean; signals: ChecklistSignals | null };
        if (off) return;
        const at = Date.now();
        setNow(at);
        if (v.signals) {
          const next = v.signals;
          setSignals(next);
          setSince((s) => nextSince(s, next, at));
        } else if (!v.visible) setPhase("closing");
      } catch {
        // ağ hatası: son durum kalır
      }
    };
    const id = setInterval(() => void load(), POLL_MS);
    return () => {
      off = true;
      clearInterval(id);
    };
  }, [phase]);

  // Hepsi hazır: kısa "hazır" anı, sonra kapanış.
  if (view.allReady && phase === "open") setPhase("done");
  useEffect(() => {
    if (phase === "done") {
      const id = setTimeout(() => setPhase("closing"), DONE_HOLD_MS);
      return () => clearTimeout(id);
    }
    if (phase === "closing") {
      const id = setTimeout(() => setPhase("gone"), DURATION.surface + 40);
      return () => clearTimeout(id);
    }
  }, [phase]);

  // Odaktaki madde değişince düğme durumu sıfırlanır.
  const focusKey = view.focus ? `${view.focus.id}:${view.focus.stuck}` : "";
  const [seenFocus, setSeenFocus] = useState(focusKey);
  if (focusKey !== seenFocus) {
    setSeenFocus(focusKey);
    setAction("idle");
  }

  // "Pencere açıldı" bir süre sonra yeniden basılabilir olur (pencere kapatılmış olabilir).
  useEffect(() => {
    if (action !== "opened") return;
    const id = setTimeout(() => setAction("idle"), 8_000);
    return () => clearTimeout(id);
  }, [action]);

  const run = async (kind: ChecklistAction) => {
    setAction("busy");
    try {
      const r =
        kind === "signin"
          ? await fetch("/api/setup-checklist", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "signin" }),
            })
          : await fetch(kind === "start" ? "/api/coordinator/start" : "/api/team/refresh", {
              method: "POST",
            });
      if (!r.ok) {
        setAction("failed");
        return;
      }
      if (kind === "start") restart("coordinator");
      if (kind === "retry") restart("workers");
      setAction(kind === "signin" ? "opened" : "idle");
    } catch {
      setAction("failed");
    }
  };

  const hide = () => {
    setPhase("closing");
    void fetch("/api/setup-checklist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "hide" }),
    }).catch(() => undefined);
  };

  if (phase === "gone") return null;
  const done = phase !== "open";
  const total = view.items.length;

  return (
    // Kapanış: satır yüksekliği 1fr → 0fr ve saydamlık; alttaki ızgara yumuşakça yukarı kayar.
    <div
      data-kurulum-listesi={done ? "hazir" : "acik"}
      className="grid shrink-0 transition-[grid-template-rows,opacity] ease-(--ease-cekmece) motion-reduce:transition-none"
      style={{
        gridTemplateRows: phase === "closing" ? "0fr" : "1fr",
        opacity: phase === "closing" ? 0 : 1,
        transitionDuration: `${DURATION.surface}ms`,
      }}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="px-3 pb-2 pl-4 mobil:px-3">
          <section
            aria-label={done ? t.doneTitle : t.title}
            className="@container/kurulum bg-card border-border relative rounded-xl border"
          >
            <div className="grid @min-[880px]/kurulum:grid-cols-[minmax(180px,210px)_1fr]">
              <header className="flex min-w-0 flex-col justify-center gap-1.5 px-4 pt-3 pb-2.5 pr-12 @min-[880px]/kurulum:pr-4">
                <h2 className="truncate text-[13px] leading-5 font-medium" aria-live="polite">
                  {done ? t.doneTitle : t.title}
                </h2>
                <div className="flex items-center gap-2.5">
                  <Segments ready={view.readyCount} total={total} />
                  <span className="text-subtle-foreground text-xs tabular-nums">
                    {t.progress(view.readyCount, total)}
                  </span>
                </div>
              </header>
              <ol className="border-border grid grid-cols-2 border-t @min-[560px]/kurulum:grid-cols-4 @min-[880px]/kurulum:border-t-0 @min-[880px]/kurulum:border-l @min-[880px]/kurulum:pr-10">
                {view.items.map((item, i) => (
                  <ItemCell key={item.id} item={item} index={i} />
                ))}
              </ol>
            </div>
            {view.focus && !done && (
              <FixRow item={view.focus} state={action} onRun={(k) => void run(k)} />
            )}
            {!done && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-2 right-2 size-7 [&_svg]:size-3.5"
                aria-label={t.hide}
                title={t.hideHint}
                onClick={hide}
              >
                <X aria-hidden />
              </Button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Dört parçalı ince ilerleme çizgisi: hazır parçalar dolu. */
function Segments({ ready, total }: { ready: number; total: number }) {
  return (
    <span className="flex gap-1" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1 w-5 rounded-full transition-colors duration-(--sure-orta)",
            i < ready ? "bg-status-done" : "bg-muted",
          )}
        />
      ))}
    </span>
  );
}

function ItemCell({ item, index }: { item: ChecklistItem; index: number }) {
  const sub =
    item.state === "ready"
      ? t.state.ready
      : item.state === "stuck"
        ? t.state.stuck
        : item.wait
          ? t.wait[item.wait]
          : t.state.waiting;
  return (
    <li
      data-madde={item.id}
      data-durum={item.state}
      className={cn(
        "border-border flex min-w-0 flex-col justify-center gap-0.5 px-4 py-2.5",
        // 2 sütunda: sağ sütun sol çizgi, alt satır üst çizgi; 4 sütunda yalnız sol çizgi.
        index % 2 === 1 && "border-l",
        index >= 2 && "border-t @min-[560px]/kurulum:border-t-0",
        index === 2 && "@min-[560px]/kurulum:border-l",
        index === 0 && "@min-[880px]/kurulum:border-l-0",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <StateIcon item={item} />
        <span className="truncate text-[13px] leading-5">{t.items[item.id]}</span>
      </span>
      <span
        className={cn(
          "truncate pl-[22px] text-xs leading-4",
          item.state === "stuck" ? "text-status-waiting" : "text-subtle-foreground",
        )}
      >
        {item.count ? `${t.count(item.count.ready, item.count.total)} · ${sub}` : sub}
      </span>
    </li>
  );
}

function StateIcon({ item }: { item: ChecklistItem }) {
  const cls = "size-3.5 shrink-0";
  if (item.state === "ready")
    return <CircleCheck className={cn(cls, "text-status-done")} aria-hidden />;
  if (item.state === "stuck")
    return <CircleAlert className={cn(cls, "text-status-waiting")} aria-hidden />;
  // Sırası gelmemiş madde durgun, süren bekleme döner.
  if (item.wait === "afterSignin" || item.wait === "afterCoordinator")
    return <CircleDashed className={cn(cls, "text-subtle-foreground")} aria-hidden />;
  return (
    <LoaderCircle
      className={cn(cls, "text-subtle-foreground animate-spin motion-reduce:animate-none")}
      aria-hidden
    />
  );
}

function FixRow({
  item,
  state,
  onRun,
}: {
  item: ChecklistItem;
  state: ActionState;
  onRun: (kind: ChecklistAction) => void;
}) {
  if (!item.stuck || !item.action) return null;
  const kind = item.action;
  const label =
    state === "busy" ? t.action.busy : state === "opened" ? t.action.opened : t.action[kind];
  return (
    <div
      data-cozum={item.id}
      className="border-border flex items-center gap-3 border-t px-4 py-2"
      role="status"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] leading-5">{t.fix[item.stuck]}</span>
        {state === "failed" && (
          <span className="text-status-error text-xs leading-4">{t.action.failed}</span>
        )}
      </span>
      <Button
        size="sm"
        variant="primary"
        disabled={state === "busy" || state === "opened"}
        onClick={() => onRun(kind)}
        data-cozum-dugme={kind}
      >
        {label}
      </Button>
    </div>
  );
}
