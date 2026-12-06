"use client";
// Türkçe tarih alanı: tarayıcının yerel denetimi Electron'da "mm/dd/yyyy" gösteriyordu. Elle
// "gg.aa.yyyy" yazılır ya da sağdaki düğmeyle Pazartesiyle başlayan takvim açılır. Değer ISO kalır
// ("2026-12-05"; boş = tarih yok), böylece eski input[type=date] yerine doğrudan geçer.
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dateExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import {
  months,
  weekDays,
  PANEL_Y,
  type PanelPlace,
  monthGrid,
  showToIso,
  showIsoTo,
  makeIso,
  panelPlace,
} from "./date";

const todayIso = () => {
  const d = new Date();
  return makeIso(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

// Kenarlık dahil içerik yüksekliği (panel kendi içinde kayarken de tam boy).
const panelHeight = (p: HTMLDivElement | null) =>
  p ? p.scrollHeight + p.offsetHeight - p.clientHeight : PANEL_Y;

export function DateField({
  value,
  onChange,
  className,
  container,
  placeholder = dateExtraText.placeholder,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (iso: string) => void;
  /** Alanın kendisi (yükseklik, yazı boyu, kenarlık) çağıranın sınıfıyla gelir. */
  className?: string;
  /** Dış kutunun yerleşimi (flex-1, en az genişlik). */
  container?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(() => showIsoTo(value));
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => {
    const [y, a] = (value || todayIso()).split("-").map(Number);
    return { y: y!, a: a! };
  });
  const [place, setPlace] = useState<PanelPlace | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  // Dışarıdan gelen değer (kaydet/sıfırla) yazılı metni günceller.
  // Render sırasında önceki değerle karşılaştırılır (efektte setState yok); yazarken metin ezilmez,
  // çünkü yazılan geçerli tarih zaten aynı değeri üretir.
  const [previousValue, setPreviousValue] = useState(value);
  if (value !== previousValue) {
    setPreviousValue(value);
    if (showToIso(text) !== value && !(value === "" && text.trim() === "")) {
      setText(showIsoTo(value));
    }
  }

  useLayoutEffect(() => {
    if (!open) return;
    // Panel her durumda bağlı olduğu alana bitişik açılır ve alanı örtmez: altta yer varsa altta,
    // yoksa üstte; ikisine de sığmazsa alanın yanında (sağda, olmazsa solda); o da olmazsa geniş
    // taraf seçilir ve panel o boşluğa sığacak yükseklikte kendi içinde kayar. Yükseklik ölçülür.
    const measure = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      setPlace(panelPlace(r, panelHeight(panel.current), window.innerWidth, window.innerHeight));
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const out = (e: PointerEvent) => {
      const h = e.target as Node;
      if (!box.current?.contains(h) && !panel.current?.contains(h)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (panel.current?.contains(document.activeElement)) field.current?.focus();
      setOpen(false);
    };
    window.addEventListener("pointerdown", out);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("pointerdown", out);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  // Panel seçimle ya da Esc ile kapanınca odak alana döner (form odağı kaybedip kapanmasın).
  const close = () => {
    setOpen(false);
    field.current?.focus();
  };
  const select = (iso: string) => {
    setText(showIsoTo(iso));
    onChange(iso);
    close();
  };
  const changeMonth = (diff: number) =>
    setMonth(({ y, a }) => {
      const d = new Date(y, a - 1 + diff, 1);
      return { y: d.getFullYear(), a: d.getMonth() + 1 };
    });
  const today = todayIso();

  return (
    <div ref={box} className={cn("relative min-w-0", container)}>
      <input
        ref={field}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          const m = e.target.value;
          setText(m);
          if (!m.trim()) onChange("");
          else {
            const iso = showToIso(m);
            if (iso) onChange(iso);
          }
        }}
        onBlur={() => {
          // yarım ya da hatalı yazım kalıcı değere dönmez: son geçerli tarih geri yazılır
          if (text.trim() && !showToIso(text)) setText(showIsoTo(value));
        }}
        className={cn("w-full pr-8 tabular-nums", className)}
      />
      <button
        type="button"
        aria-label={dateExtraText.openCalendar}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          if (!open && value) {
            const [y, a] = value.split("-").map(Number);
            setMonth({ y: y!, a: a! });
          }
          setOpen((v) => !v);
        }}
        className="basilir text-muted-foreground hover:text-foreground hover:bg-muted absolute top-1/2 right-1 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md"
      >
        <CalendarDays className="size-3.5" strokeWidth={1.75} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            id={panelId}
            role="dialog"
            aria-label={dateExtraText.calendar}
            style={
              place
                ? { left: place.left, top: place.top, maxHeight: place.maxHeight }
                : { visibility: "hidden" }
            }
            className="bg-popover border-popover-border shadow-pop animate-buyu fixed z-[70] flex w-[264px] flex-col overflow-y-auto overscroll-contain gap-2 rounded-xl border p-3 text-[13px]"
            data-tarih-paneli
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label={dateExtraText.previousMonth}
                onClick={() => changeMonth(-1)}
                className="basilir hover:bg-popover-hover text-muted-foreground hover:text-foreground inline-flex size-8 items-center justify-center rounded-md"
              >
                <ChevronLeft className="size-4" aria-hidden />
              </button>
              <span className="text-[13px] font-semibold" aria-live="polite">
                {months()[month.a - 1]} {month.y}
              </span>
              <button
                type="button"
                aria-label={dateExtraText.nextMonth}
                onClick={() => changeMonth(1)}
                className="basilir hover:bg-popover-hover text-muted-foreground hover:text-foreground inline-flex size-8 items-center justify-center rounded-md"
              >
                <ChevronRight className="size-4" aria-hidden />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-0.5" role="grid">
              {weekDays().map((g) => (
                <span
                  key={g}
                  className="text-muted-foreground flex h-8 items-center justify-center text-[12px]"
                >
                  {g}
                </span>
              ))}
              {monthGrid(month.y, month.a).map((g) => {
                const selected = g.iso === value;
                return (
                  <button
                    key={g.iso}
                    type="button"
                    onClick={() => select(g.iso)}
                    aria-label={dateExtraText.fullDate(
                      g.gun,
                      months()[Number(g.iso.slice(5, 7)) - 1]!,
                      g.iso.slice(0, 4),
                    )}
                    aria-pressed={selected}
                    className={cn(
                      "basilir flex h-8 items-center justify-center rounded-md text-[13px] tabular-nums",
                      selected
                        ? "bg-primary text-primary-foreground font-semibold"
                        : "hover:bg-popover-hover",
                      !selected && !g.thisMonth && "text-subtle-foreground",
                      !selected && g.iso === today && "ring-border-strong ring-1 ring-inset",
                    )}
                  >
                    {g.gun}
                  </button>
                );
              })}
            </div>
            <div className="border-popover-border flex items-center justify-between border-t pt-2">
              <button
                type="button"
                onClick={() => select(today)}
                className="basilir hover:bg-popover-hover h-8 rounded-md px-2 text-[13px] font-medium"
              >
                {dateExtraText.bugun}
              </button>
              {value && (
                <button
                  type="button"
                  onClick={() => {
                    setText("");
                    onChange("");
                    close();
                  }}
                  className="basilir hover:bg-popover-hover text-muted-foreground hover:text-foreground h-8 rounded-md px-2 text-[13px]"
                >
                  {dateExtraText.clear}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
