"use client";

// Saat seçici (listbox): seçili saat işaretli, klavyeyle gezilir; altta yer yoksa yukarı açılır.
// Günlük özet ayarında kullanılır.
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

/** 08:00–21:00 arası tam saatler. */
export const HOURS = Array.from({ length: 14 }, (_, i) => `${String(i + 8).padStart(2, "0")}:00`);

const PANEL_YUKSEKLIK = 7 * 28 + 10; // 7 satır görünür, gerisi kaydırılır

/** Uygulamanın menü dilinde saat seçici (listbox): seçili saat işaretli, klavyeyle gezilir. */
export function TimePicker({
  deger,
  secenekler,
  onSec,
  dugmeSinifi,
  labelId,
}: {
  deger: string;
  secenekler: string[];
  onSec: (saat: string) => void;
  /** Düğmenin ek sınıfları (çerçeveli alan görünümü). */
  dugmeSinifi?: string;
  /** Seçiciyi adlandıran etiketin kimliği. */
  labelId: string;
}) {
  const id = useId();
  const [acik, setAcik] = useState(false);
  const [aktif, setAktif] = useState(0);
  const [asagi, setAsagi] = useState(false);
  const kapRef = useRef<HTMLDivElement>(null);
  const dugmeRef = useRef<HTMLButtonElement>(null);
  const listeRef = useRef<HTMLDivElement>(null);

  const ac = () => {
    const r = dugmeRef.current?.getBoundingClientRect();
    // Altta yer varsa aşağı, yoksa yukarı açılır.
    setAsagi(
      !r ||
        window.innerHeight - r.bottom >= PANEL_YUKSEKLIK + 8 ||
        window.innerHeight - r.bottom > r.top,
    );
    setAktif(Math.max(0, secenekler.indexOf(deger)));
    setAcik(true);
  };
  const kapat = (odakGeri = true) => {
    setAcik(false);
    if (odakGeri) dugmeRef.current?.focus();
  };
  const sec = (i: number) => {
    const s = secenekler[i];
    if (s && s !== deger) onSec(s);
    kapat();
  };

  useEffect(() => {
    if (!acik) return;
    const onDown = (e: PointerEvent) => {
      if (!kapRef.current?.contains(e.target as Node)) setAcik(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [acik]);

  useLayoutEffect(() => {
    if (acik) listeRef.current?.focus({ preventScroll: true });
  }, [acik]);

  useLayoutEffect(() => {
    if (!acik) return;
    listeRef.current
      ?.querySelector<HTMLElement>(`[data-i="${aktif}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [acik, aktif]);

  const onDugmeKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      ac();
    }
  };

  const onListeKey = (e: KeyboardEvent) => {
    const son = secenekler.length - 1;
    const sinirla = (i: number) => Math.min(son, Math.max(0, i));
    const git = (i: number) => {
      e.preventDefault();
      setAktif(sinirla(i));
    };
    const kaydir = (d: number) => {
      e.preventDefault();
      setAktif((a) => sinirla(a + d));
    };
    switch (e.key) {
      case "ArrowDown":
        return kaydir(1);
      case "ArrowUp":
        return kaydir(-1);
      case "Home":
        return git(0);
      case "End":
        return git(son);
      case "PageDown":
        return kaydir(5);
      case "PageUp":
        return kaydir(-5);
      case "Enter":
      case " ":
        e.preventDefault();
        return sec(aktif);
      case "Escape":
        // Yalnız saat listesi kapansın, profil menüsü açık kalsın. React kökü document olduğundan
        // menünün document dinleyicisi aynı düğümde: stopPropagation yetmez.
        e.preventDefault();
        e.nativeEvent.stopImmediatePropagation();
        return kapat();
      case "Tab":
        return kapat(false);
      default:
        if (/^\d$/.test(e.key)) {
          const i = secenekler.findIndex((s, j) => j > aktif && s.includes(e.key));
          const ilk = secenekler.findIndex((s) => s.includes(e.key));
          if (i >= 0 || ilk >= 0) git(i >= 0 ? i : ilk);
        }
    }
  };

  return (
    <div ref={kapRef} className="relative shrink-0">
      <button
        ref={dugmeRef}
        type="button"
        onClick={() => (acik ? kapat() : ac())}
        onKeyDown={onDugmeKey}
        aria-haspopup="listbox"
        aria-expanded={acik}
        aria-labelledby={`${labelId} ${id}-deger`}
        className={cn(
          "basilir text-foreground hover:bg-popover-hover focus-visible:ring-brand/40 flex h-7 items-center gap-1 rounded-md pr-2 pl-2 text-[13px] tabular-nums outline-none focus-visible:ring-2 mobil:h-11",
          acik && "bg-popover-hover",
          dugmeSinifi,
        )}
      >
        <span id={`${id}-deger`}>{deger}</span>
        <ChevronDown
          className={cn(
            "text-muted-foreground size-3.5 transition-transform duration-150 ease-out",
            acik && "rotate-180",
          )}
          strokeWidth={2}
          aria-hidden
        />
      </button>
      {acik && (
        <div
          ref={listeRef}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          aria-activedescendant={`${id}-${aktif}`}
          onKeyDown={onListeKey}
          style={{ maxHeight: PANEL_YUKSEKLIK }}
          className={cn(
            "bg-popover border-popover-border shadow-pop absolute right-0 z-30 flex w-28 flex-col overflow-y-auto overscroll-contain rounded-xl border p-[5px] text-[13px] outline-none",
            asagi ? "top-full mt-1" : "bottom-full mb-1",
          )}
        >
          {secenekler.map((s, i) => (
            <div
              key={s}
              id={`${id}-${i}`}
              data-i={i}
              role="option"
              aria-selected={s === deger}
              onPointerMove={() => aktif !== i && setAktif(i)}
              onClick={() => sec(i)}
              className={cn(
                "flex h-7 shrink-0 cursor-default items-center gap-2 rounded-md px-3 tabular-nums select-none mobil:h-11",
                i === aktif && "bg-popover-hover",
              )}
            >
              <span className="flex-1">{s}</span>
              {s === deger && <Check className="size-4" strokeWidth={2} aria-hidden />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
