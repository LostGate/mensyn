"use client";

// Yapılacaklar kartı: görünüm (başlık, not, etiket, tarih, tek tıkla Yapıldı) ve yerinde düzenleme.
import { Calendar, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Todo } from "@workspace/db";
import {
  TODO_COLUMNS,
  TODO_TITLE_MAX,
  TODO_NOT_MAX,
  labelName,
  delayed,
  localDay,
  type TodoColumn,
} from "@workspace/shared";
import { accentClass } from "@/components/status";
import { Button } from "@/components/ui/button";
import { local } from "@/lib/language";
import { todoText as t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { DateField } from "../ui/date-field";

export interface BoardLabel {
  slug: string;
  ad: string;
  renk: string;
}

export type CardCorrection = {
  title: string;
  note: string | null;
  project: string | null;
  date: string | null;
  column: TodoColumn;
};

export function labelInfo(slug: string, labels: BoardLabel[]): BoardLabel {
  return labels.find((e) => e.slug === slug) ?? { slug, ad: labelName(slug), renk: "neutral" };
}

const dayFmt = () => new Intl.DateTimeFormat(local(), { day: "numeric", month: "short" });

/** "Bugün", "Yarın", "Dün" ya da "20 Kas". */
export function dateText(date: string, now: Date): string {
  const day = (diff: number) =>
    localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff));
  if (date === day(0)) return t.bugun;
  if (date === day(1)) return t.tomorrow;
  if (date === day(-1)) return t.dun;
  return dayFmt().format(new Date(`${date}T00:00:00`));
}

export function LabelDot({ renk: color, className }: { renk: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full", accentClass(color), className)}
    />
  );
}

/** Kartın salt görünümü (sürüklenen kopya da bunu çizer). */
export function CardBody({
  kart: card,
  etiketler: labels,
  simdi: now,
  isaretli: marked,
  onMark,
  onOpen,
}: {
  kart: Todo;
  etiketler: BoardLabel[];
  simdi: Date;
  /** Yapıldı onay dairesi dolu mu (tıklanınca, taşınmadan önce de dolu görünür). */
  isaretli: boolean;
  onMark?: () => void;
  onOpen?: () => void;
}) {
  const label = card.project ? labelInfo(card.project, labels) : null;
  const late = delayed(card, now);
  const today = card.date === localDay(now) && card.column !== "yapildi";
  const done = card.column === "yapildi";
  return (
    <div className="flex items-start gap-2.5">
      <button
        type="button"
        data-kontrol
        onClick={onMark}
        aria-label={done ? t.undo(card.title) : t.markDone(card.title)}
        aria-pressed={marked}
        className={cn(
          "group/isaret relative z-10 -m-1 mt-[-2px] flex size-6 shrink-0 items-center justify-center rounded-full",
          // Dokunmatikte düğme 44 px olur (globals.css); eksi pay kartın yüksekliğini şişirmesin diye.
          "[@media(pointer:coarse)]:-m-3.5 [@media(pointer:coarse)]:-mt-3",
          "transition-transform duration-(--sure-hizli) ease-out active:scale-90",
        )}
      >
        <span
          className={cn(
            "flex size-4 items-center justify-center rounded-full border-[1.5px] transition-[background-color,border-color] duration-(--sure-orta) ease-out",
            marked
              ? "border-status-done bg-status-done text-white"
              : "border-border-strong group-hover/isaret:border-status-done",
          )}
        >
          <Check
            strokeWidth={3}
            className={cn(
              "size-2.5 transition-[opacity,transform] duration-(--sure-orta) ease-out",
              marked
                ? "scale-100 opacity-100"
                : "text-status-done scale-75 opacity-0 group-hover/isaret:opacity-60",
            )}
            aria-hidden
          />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          aria-label={t.duzenle(card.title)}
          data-dokunma="serbest"
          className={cn(
            "block w-full rounded-sm text-left text-[13px] leading-[1.45] font-medium [overflow-wrap:anywhere]",
            // Telefon: dokunma alanı kartın dolgusuna taşar (kart en az 44 px), yazı 15 px.
            "mobil:-my-3 mobil:min-h-11 mobil:py-3 mobil:text-[15px] mobil:leading-5",
            done && "text-muted-foreground line-through decoration-border-strong",
          )}
        >
          {card.title}
        </button>
        {card.note && (
          <p className="text-muted-foreground pointer-events-none relative mt-1 line-clamp-2 text-[13px] leading-[1.45] [overflow-wrap:anywhere]">
            {card.note}
          </p>
        )}
        {(label || card.date) && (
          <div className="text-muted-foreground pointer-events-none relative mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-4 mobil:mt-1.5 mobil:text-[13px]">
            {label && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <LabelDot renk={label.renk} />
                <span className="truncate">{label.ad}</span>
              </span>
            )}
            {card.date && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 tabular-nums",
                  late && "text-status-error",
                  today && "text-foreground-soft",
                )}
                title={late ? t.delayed : undefined}
              >
                {/* Bugün: renk yalnız ikonda (turuncu yazı açık temada 4,5:1'i tutmuyor). */}
                <Calendar
                  className={cn("size-3", today && "text-status-waiting")}
                  strokeWidth={1.75}
                  aria-hidden
                />
                {dateText(card.date, now)}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const field =
  "rounded-input bg-input placeholder:text-subtle-foreground focus-visible:border-border-strong w-full border px-3 outline-none";

/** Etiket seçimi (yerel select: telefonda sistem seçicisi açılır). */
export function LabelSelector({
  deger: value,
  etiketler: labels,
  onChange,
  className,
}: {
  deger: string | null;
  etiketler: BoardLabel[];
  onChange: (v: string | null) => void;
  className?: string;
}) {
  const list =
    value && !labels.some((e) => e.slug === value)
      ? [...labels, labelInfo(value, labels)]
      : labels;
  return (
    <select
      aria-label={t.etiket}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className={cn(field, "h-8 min-w-0 cursor-pointer pr-7 text-[12px]", className)}
    >
      <option value="">{t.noLabel}</option>
      {list.map((e) => (
        <option key={e.slug} value={e.slug}>
          {e.ad}
        </option>
      ))}
    </select>
  );
}

export function EditCard({
  kart: card,
  etiketler: labels,
  onSave,
  onDismiss,
  onDelete,
}: {
  kart: Todo;
  etiketler: BoardLabel[];
  onSave: (d: CardCorrection) => void;
  onDismiss: () => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(card.title);
  const [not, setNot] = useState(card.note ?? "");
  const [project, setProject] = useState(card.project);
  const [date, setDate] = useState(card.date ?? "");
  const [column, setColumn] = useState<TodoColumn>(card.column);
  const [deleteApproval, setDeleteApproval] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    // Form sütunun altında açılırsa düğmeleri de görünür kıl.
    form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    first.current?.select();
  }, []);

  const save = () => {
    if (!title.trim()) return;
    onSave({ title, note: not.trim() || null, project, date: date || null, column });
  };

  return (
    <form
      ref={form}
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
    >
      <input
        ref={first}
        aria-label={t.titleLabel}
        value={title}
        maxLength={TODO_TITLE_MAX}
        onChange={(e) => setTitle(e.target.value)}
        className={cn(field, "h-9 text-[13px] font-medium")}
      />
      <textarea
        aria-label={t.notePlace}
        placeholder={t.notePlace}
        value={not}
        maxLength={TODO_NOT_MAX}
        rows={2}
        onChange={(e) => setNot(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        }}
        className={cn(field, "resize-none py-2 text-[12px] leading-[1.45]")}
      />
      <div className="flex flex-col gap-2">
        <LabelSelector deger={project} etiketler={labels} onChange={setProject} />
        <DateField
          aria-label={t.tarih}
          value={date}
          onChange={setDate}
          className={cn(field, "h-8 min-w-0 text-[12px]")}
        />
      </div>
      <div
        role="radiogroup"
        aria-label={t.tasi}
        className="bg-muted grid grid-cols-2 gap-0.5 rounded-lg p-0.5"
      >
        {TODO_COLUMNS.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={column === s}
            onClick={() => setColumn(s)}
            className={cn(
              "h-7 truncate rounded-md px-1 text-[12px] font-medium transition-[background-color,color] duration-(--sure-hizli)",
              column === s
                ? "bg-card text-foreground shadow-[0_0_0_1px_var(--border)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.sutun[s]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1 pt-1">
        {deleteApproval ? (
          <>
            <span className="text-muted-foreground mr-1 text-[12px]">{t.deleteApproval}</span>
            <Button size="sm" variant="danger" onClick={onDelete}>
              {t.yesDelete}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeleteApproval(false)}>
              {t.giveUp}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="danger" onClick={() => setDeleteApproval(true)}>
              {t.del}
            </Button>
            <div className="flex-1" />
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              {t.giveUp}
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={!title.trim()}>
              {t.save}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
