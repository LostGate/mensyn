"use client";

// Çalışma adımları (galeri 01/03/04/05/06): koordinatörün araç çağrıları ve düşünmesi sohbette
// TEK satırdır. Sürerken satır o anki adımı şimdiki zamanla gösterir ("Okuyor durum.md"), bitince
// geçmiş zamanlı özete döner ("3 dosya okudu, 2 komut çalıştırdı"); satır yüksekliği değişmez.
// Tıklayınca dikey çizgiye dizili adım listesi açılır; adıma tıklayınca komut ve çıktısı (etiketli
// iki kutu), düzenlemede fark, düşünmede metni görünür. Uzun çıktı yan panelde açılır.
import { ChevronRight } from "lucide-react";
import { memo, useState } from "react";
import { thinkingSteps } from "@workspace/shared";
import { toolCommand, toolParts, toolLineCount } from "@/lib/tool-steps";
import { cn } from "@/lib/utils";
import { stepText, stepOngoing, stepType, workSummary, resultSites } from "./step-summary";
import { chatExtraText } from "@/lib/strings-extra";
import { Dropdown, Appear } from "./collapsible";
import { DiffView } from "./diff-display";
import { useSidePanel } from "./side-panel-context";
import { sameItems, type StepItem } from "./timeline";

type Tool = Extract<StepItem, { kind: "arac" }>;

const OUTPUT_MAX = 40;

function Numbers({ add, del }: { add: number; del: number }) {
  if (!add && !del) return null;
  return (
    <span className="inline-flex shrink-0 gap-2 text-[13px] tabular-nums">
      <span className="text-diff-add">+{add}</span>
      <span className="text-diff-del">−{del}</span>
    </span>
  );
}

/** Arama satırında üst üste binmiş site baş harfleri (dış istek yok: simge indirilmez). */
function Sites({ arac: tool }: { arac: Tool }) {
  const { sites, toplam: total } = resultSites(tool);
  if (sites.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className="flex items-center" aria-hidden>
        {sites.map((s, i) => (
          <span
            key={s}
            className="bg-bubble text-foreground-soft border-card inline-flex size-5 items-center justify-center rounded-full border-2 text-xs font-semibold uppercase"
            style={{ marginLeft: i ? -6 : 0, zIndex: 3 - i }}
          >
            {s.slice(0, 1)}
          </span>
        ))}
      </span>
      <span className="text-muted-foreground text-[13px] tabular-nums">{total} kaynak</span>
    </span>
  );
}

function Box({ etiket: label, metin: text }: { etiket: string; metin: string }) {
  const panel = useSidePanel();
  const lines = text.replace(/\s+$/, "").split(/\r?\n/);
  const cut = lines.length > OUTPUT_MAX;
  return (
    <div className="s-kutu">
      <span className="s-kutu-etiket">{label}</span>
      <pre tabIndex={0}>{cut ? lines.slice(0, OUTPUT_MAX).join("\n") : lines.join("\n")}</pre>
      {cut && (
        <button
          type="button"
          className="s-satir mt-2 text-[13px]"
          onClick={() => panel?.ac({ tur: "metin", baslik: label, metin: lines.join("\n") })}
          disabled={!panel}
        >
          {chatExtraText.lineMore(lines.length - OUTPUT_MAX)}
        </button>
      )}
    </div>
  );
}

function Detail({ step }: { step: StepItem }) {
  if (step.kind === "dusunme") {
    return (
      <div className="text-foreground-soft flex flex-col gap-2 pt-2 text-[14px] leading-5">
        {thinkingSteps(step.text).map((a, i) => (
          <div key={i}>
            <p className={a.detail?.length ? "font-medium" : undefined}>{a.summary}</p>
            {a.detail?.map((s, j) => (
              <p key={j} className="text-muted-foreground">
                {s}
              </p>
            ))}
          </div>
        ))}
      </div>
    );
  }
  const command = toolCommand(step);
  const { input, sonuc: result } = toolParts(step);
  if (command) {
    return (
      <>
        <Box etiket={step.name === "PowerShell" ? "powershell" : "bash"} metin={command} />
        {result?.trim() && <Box etiket={chatExtraText.cikti} metin={result} />}
      </>
    );
  }
  if (input && (step.name === "Edit" || step.name === "Write" || step.name === "MultiEdit")) {
    const pieces =
      step.name === "Write"
        ? [{ eski: "", yeni: String(input.content ?? "") }]
        : step.name === "MultiEdit" && Array.isArray(input.edits)
          ? (input.edits as Record<string, unknown>[]).map((e) => ({
              eski: String(e.old_string ?? ""),
              yeni: String(e.new_string ?? ""),
            }))
          : [{ eski: String(input.old_string ?? ""), yeni: String(input.new_string ?? "") }];
    return (
      <div className="flex flex-col gap-2 pt-2">
        {pieces.map((p, i) => (
          <DiffView
            key={i}
            eski={p.eski}
            yeni={p.yeni}
            {...(i === 0 && typeof input.file_path === "string" ? { dosya: input.file_path } : {})}
          />
        ))}
      </div>
    );
  }
  const body = result?.trim() || (input ? "" : (step.detail ?? step.text));
  return body ? <Box etiket={chatExtraText.sonuc} metin={body} /> : null;
}

const hasDetail = (a: StepItem) =>
  a.kind === "dusunme" ? !!a.text.trim() : !!(a.detail ?? a.text).trim();

function Step({
  step,
  suruyor: inProgress,
  yeni: newValue,
}: {
  step: StepItem;
  suruyor: boolean;
  yeni?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const type = stepType(step);
  const { verb, hedef: target } = stepText(step, inProgress);
  const error = step.kind === "arac" && !!step.error;
  const number = step.kind === "arac" ? toolLineCount(step) : null;
  const dropdown = hasDetail(step);
  const title = (
    <>
      <span className={cn("shrink-0", inProgress ? "s-isilti" : "text-muted-foreground")}>
        {verb}
      </span>
      {target && (
        <span
          className={cn("min-w-0 truncate", error && "text-status-error")}
          title={step.kind === "arac" ? step.summary : undefined}
        >
          {target}
        </span>
      )}
      {error && <span className="text-status-error shrink-0">{chatExtraText.failed}</span>}
      {number && <Numbers {...number} />}
      {step.kind === "arac" && type === "web-ara" && <Sites arac={step} />}
      {dropdown && <ChevronRight className="s-ok text-muted-foreground" aria-hidden />}
    </>
  );
  return (
    <li
      className={cn("s-adim", newValue && "s-gir")}
      data-adim={type}
      data-suruyor={inProgress || undefined}
    >
      <div className="min-w-0">
        {dropdown ? (
          <button
            type="button"
            className="s-adim-baslik"
            aria-expanded={open}
            onClick={() => setOpen((a) => !a)}
          >
            {title}
          </button>
        ) : (
          <div className="s-adim-baslik">{title}</div>
        )}
        {/* Ayrıntı yalnız açıkken (ve kapanış geçişi bitene dek) çizilir: kapalı adım DOM'da yer tutmaz. */}
        {dropdown && (
          <Dropdown acik={open}>
            <div className="pb-2">
              <Detail step={step} />
            </div>
          </Dropdown>
        )}
      </div>
    </li>
  );
}

/** Açılışta gelen adımlar animasyonsuz; grup açıkken ve canlıyken eklenenler belirir. */
function StepList({ adimlar: steps, canli: live }: { adimlar: StepItem[]; canli: boolean }) {
  const [first] = useState(() => new Set<StepItem["id"]>(steps.map((a) => a.id)));
  return (
    <ol className="s-adimlar">
      {steps.map((a, i) => (
        <Step
          key={a.id}
          step={a}
          suruyor={stepOngoing(a, live && i === steps.length - 1)}
          yeni={live && !first.has(a.id)}
        />
      ))}
    </ol>
  );
}

export const WorkGroup = memo(
  function WorkGroup({ adimlar: steps, canli: live }: { adimlar: StepItem[]; canli: boolean }) {
    const [open, setOpen] = useState(false);
    const last = steps.at(-1)!;
    const lastOngoing = stepOngoing(last, live);
    const summary = workSummary(steps);
    const ongoing = lastOngoing ? stepText(last, true) : null;
    return (
      <div data-calisma={lastOngoing ? "suruyor" : "bitti"} className="font-sans">
        <button
          type="button"
          className="s-satir"
          aria-expanded={open}
          onClick={() => setOpen((a) => !a)}
        >
          {/* Tek parça: adım değişince yalnız opacity ile belirir, satır boyu oynamaz. */}
          <Appear
            anahtar={ongoing ? `s:${ongoing.verb}:${ongoing.hedef ?? ""}` : "b"}
            className="min-w-0 truncate"
          >
            {ongoing ? (
              <>
                <span className="s-isilti">{ongoing.verb}</span>
                {ongoing.hedef && ` ${ongoing.hedef}`}
              </>
            ) : (
              summary.metin
            )}
          </Appear>
          {ongoing ? (
            steps.length > 1 && (
              <span className="shrink-0 tabular-nums">
                {chatExtraText.stepOrdinal(steps.length)}
              </span>
            )
          ) : (
            <Numbers add={summary.add} del={summary.del} />
          )}
          <ChevronRight className="s-ok" aria-hidden />
        </button>
        <Dropdown acik={open}>
          <StepList adimlar={steps} canli={live} />
        </Dropdown>
      </div>
    );
  },
  (a, b) => a.canli === b.canli && sameItems(a.adimlar, b.adimlar),
);
