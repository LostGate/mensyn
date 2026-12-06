"use client";

// Ana ekranın sürüklenebilir ayırıcıları (VS Code / Linear kalıbı): kenar çubuğu | sohbet ve
// sohbet | çalışan kartları. Görünmez ince şerit; üzerine gelince ince çizgi, col-resize imleci.
// Sürüklerken yalnız <html> üzerindeki CSS değişkeni değişir (karede bir, React çizmez); terminaller
// kenar çubuğu aç/kapasındaki gibi bırakınca bir kez ölçülür. Çift tık varsayılana döndürür.
import { useRef } from "react";
import { shellExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import {
  EDGE,
  EDGE_W_KEY,
  CHAT_MIN,
  CHAT_W_KEY,
  TERMINAL_MIN,
  limit,
} from "./panel-size";
import { EDGE_DONE } from "./sidebar-controls";

type Target = "kenar" | "sohbet";

const STEP = 16;

function keep(key: string, value: number | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    // gizli pencere: tercih saklanmaz
  }
}

const width = (sel: string) =>
  document.querySelector<HTMLElement>(sel)?.getBoundingClientRect().width ?? 0;

/** Sohbet sütununun alabileceği en büyük genişlik (ızgara içi genişlik − kart alanı − aralık). */
function chatMax() {
  const grid = document.querySelector<HTMLElement>("[data-panel-izgara]");
  if (!grid) return CHAT_MIN;
  const cs = getComputedStyle(grid);
  const inner = grid.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  return inner - TERMINAL_MIN - (parseFloat(cs.columnGap) || 0);
}

/** Sohbet yan yana düzende mi (ızgara açık, telefon değil). */
const chatSideBySide = () => {
  const grid = document.querySelector<HTMLElement>("[data-panel-izgara]");
  return !!grid && getComputedStyle(grid).display === "grid";
};

const write = (name: "--kenar-w" | "--sohbet-w", px: number | null) => {
  const s = document.documentElement.style;
  if (px === null) s.removeProperty(name);
  else s.setProperty(name, `${px}px`);
};

function limits(target: Target) {
  return target === "kenar"
    ? { min: EDGE.min, max: EDGE.max }
    : { min: CHAT_MIN, max: Math.max(CHAT_MIN, chatMax()) };
}

export function PanelDivider({ hedef: target, className }: { hedef: Target; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  const label = () => {
    const el = ref.current;
    if (!el) return;
    const { min, max } = limits(target);
    const now = width(target === "kenar" ? "[data-kenar]" : "[data-sohbet-kolon]");
    el.setAttribute("aria-valuemin", String(min));
    el.setAttribute("aria-valuemax", String(Math.round(max)));
    el.setAttribute("aria-valuenow", String(Math.round(now)));
  };

  /**
   * Yeni genişliği uygular. Kenar çubuğu genişleyince sohbetin sağ kenarı yerinde kalır (sohbet
   * soldan daralır), sohbet en dar hâlindeyse sağa itilir; böylece sohbet iki yandan da boyutlanır.
   */
  const apply = (
    start: { edge: number; sohbet: number | null },
    targetPx: number,
    { min, max } = limits(target),
  ) => {
    const w = limit(targetPx, min, max);
    if (target === "kenar") {
      write("--kenar-w", w);
      if (start.sohbet !== null)
        write("--sohbet-w", Math.max(CHAT_MIN, Math.round(start.sohbet - (w - start.edge))));
    } else {
      write("--sohbet-w", w);
    }
  };

  /** Bırakınca: ekranda gerçekten oluşan genişlikler saklanır (CSS sınırı devreye girmiş olabilir). */
  const save = (chatChanged: boolean) => {
    if (target === "kenar") keep(EDGE_W_KEY, Math.round(width("[data-kenar]")));
    if (chatChanged) {
      const s = Math.round(width("[data-sohbet-kolon]"));
      write("--sohbet-w", s);
      keep(CHAT_W_KEY, s);
    }
    label();
    requestAnimationFrame(() => window.dispatchEvent(new Event(EDGE_DONE)));
  };

  const initial = () => {
    const sideBySide = chatSideBySide();
    return {
      edge: width("[data-kenar]"),
      sohbet: sideBySide ? width("[data-sohbet-kolon]") : null,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const root = document.documentElement;
    const start = initial();
    const x0 = e.clientX;
    const first = target === "kenar" ? start.edge : (start.sohbet ?? width("[data-sohbet-kolon]"));
    // Sınırlar başta bir kez ölçülür; her karede yerleşim okunmaz.
    const sin = limits(target);
    let x = x0;
    let frame = 0;
    let played = false;

    el.setPointerCapture(e.pointerId);
    el.dataset.surukleniyor = "";
    root.dataset.panelSurukle = target;
    // Terminaller sürüklerken ölçmez (terminal-pane), bırakınca KENAR_BITTI ile bir kez ölçer.
    root.dataset.kenarHareket = "";

    const draw = () => {
      frame = 0;
      apply(start, first + (x - x0), sin);
    };
    const onMove = (home: PointerEvent) => {
      x = home.clientX;
      if (!played && Math.abs(x - x0) < 2) return;
      played = true;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const finish = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", finish);
      el.removeEventListener("pointercancel", finish);
      el.removeEventListener("lostpointercapture", finish);
      if (frame) {
        cancelAnimationFrame(frame);
        draw();
      }
      delete el.dataset.surukleniyor;
      delete root.dataset.panelSurukle;
      delete root.dataset.kenarHareket;
      if (played) save(start.sohbet !== null);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", finish);
    el.addEventListener("pointercancel", finish);
    el.addEventListener("lostpointercapture", finish);
  };

  const reset = () => {
    if (target === "kenar") {
      write("--kenar-w", null);
      keep(EDGE_W_KEY, null);
    } else {
      write("--sohbet-w", null);
      keep(CHAT_W_KEY, null);
    }
    label();
    requestAnimationFrame(() => window.dispatchEvent(new Event(EDGE_DONE)));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const { min, max } = limits(target);
    const now = width(target === "kenar" ? "[data-kenar]" : "[data-sohbet-kolon]");
    const step = e.shiftKey ? STEP * 4 : STEP;
    const newValue =
      e.key === "ArrowLeft"
        ? now - step
        : e.key === "ArrowRight"
          ? now + step
          : e.key === "Home"
            ? min
            : e.key === "End"
              ? max
              : null;
    if (e.key === "Enter") {
      e.preventDefault();
      reset();
      return;
    }
    if (newValue === null) return;
    e.preventDefault();
    const start = initial();
    apply(start, newValue);
    save(start.sohbet !== null);
  };

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label={target === "kenar" ? shellExtraText.menuWidth : shellExtraText.chatWidth}
      title={shellExtraText.drag}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      onFocus={label}
      className={cn(
        // Tutma şeridi 8 px, görünen çizgi 2 px ve yalnız üzerine gelince / sürüklerken.
        "group/ayirici absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none outline-none select-none",
        "before:pointer-events-none before:absolute before:inset-y-0 before:left-1/2 before:w-0.5 before:-translate-x-1/2 before:bg-transparent before:transition-colors before:duration-(--sure-hizli) before:ease-out",
        "hover:before:bg-subtle-foreground hover:before:delay-100 focus-visible:before:bg-ring data-[surukleniyor]:before:bg-ring data-[surukleniyor]:before:delay-0",
        className,
      )}
    />
  );
}
