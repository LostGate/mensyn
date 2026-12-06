"use client";

// Tema seçimi: kenar çubuğunun altında, profilin yanında simge düğme. Seçim tarayıcıda saklanır;
// layout.tsx'teki satır içi betik (lib/theme.ts themeScript) ilk boyamadan önce uygular, Sistem
// seçiliyken cihaz değişimini izler ve masaüstü penceresine iletir. Önizlemeli seçici Ayarlar > Tema'da.
import { Check, Contrast, Monitor, Moon, MoonStar, Circle, ScrollText, Sun } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { texts } from "@/lib/strings";
import { selectTheme, useThemeSelection } from "@/lib/use-theme";
import { cn } from "@/lib/utils";

const options = () =>
  [
    { id: "sistem", Icon: Monitor, label: texts.upper.themeSystem },
    { id: "acik", Icon: Sun, label: texts.upper.themeOpen },
    { id: "koyu", Icon: Moon, label: texts.upper.themeDark },
    { id: "oled", Icon: Circle, label: texts.upper.themeOled },
    { id: "gece", Icon: MoonStar, label: texts.upper.themeNight },
    { id: "kagit", Icon: ScrollText, label: texts.upper.themePaper },
    { id: "kontrast", Icon: Contrast, label: texts.upper.themeContrast },
  ] as const;

/** `compact`: telefon üst şeridinde; menü aşağı doğru açılır. */
export function ThemeButton({ compact = false }: { compact?: boolean }) {
  const t = texts.upper;
  const [open, setOpen] = useState(false);
  const selection = useThemeSelection();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const Icon = options().find((s) => s.id === selection)?.Icon ?? Monitor;

  return (
    <div ref={ref} className="relative shrink-0">
      {open && (
        <div
          role="menu"
          aria-label={t.theme}
          className={cn(
            "bg-popover border-popover-border shadow-pop absolute z-20 flex flex-col rounded-xl border p-[5px] w-48 text-[14px]",
            compact
              ? "top-full right-0 mt-1"
              : "collapsed:right-auto collapsed:left-0 right-0 bottom-full mb-1.5",
          )}
        >
          {options().map(({ id, Icon, label }, i) => (
            <Fragment key={id}>
              {/* Ek temalar temel üçlüden ince çizgiyle ayrılır. */}
              {i === 3 && <div role="separator" className="bg-border mx-2 my-1 h-px" />}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={selection === id}
                onClick={() => {
                  selectTheme(id);
                  setOpen(false);
                }}
                className="hover:bg-popover-hover flex h-7 items-center rounded-md px-2.5 mobil:h-11 gap-2.5 text-left"
              >
                <Icon className="text-muted-foreground size-4" strokeWidth={1.75} aria-hidden />
                <span className="flex-1">{label}</span>
                {selection === id && <Check className="size-4" strokeWidth={2} aria-hidden />}
              </button>
            </Fragment>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t.theme}
        title={t.theme}
        className={cn(
          "basilir text-muted-foreground hover:bg-sidebar-hover hover:text-foreground inline-flex shrink-0 items-center justify-center rounded-lg",
          compact ? "size-11" : "size-7",
          open && "bg-sidebar-hover text-foreground",
        )}
      >
        <Icon className="size-[18px]" strokeWidth={1.75} />
      </button>
    </div>
  );
}
