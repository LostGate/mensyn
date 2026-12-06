"use client";

// Kenar çubuğunun istemci parçaları: daralt/genişlet düğmesi ve alttaki profil menüsü
// (Claude Desktop kalıbı). Daraltma tercihi tarayıcıda saklanır; layout'taki satır içi betik
// ilk boyamadan önce uygular, böylece sayfa açılırken kayma olmaz.
import { useVisibleSetup } from "@/components/first-setup";
import { ChevronDown, Gauge, PanelLeft, Settings } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { settingsText } from "@/lib/strings-settings";
import { settingsHref } from "./settings/section-ids";
import { StatusDot } from "./status";

export const SIDEBAR_KEY = "ws-sidebar";
/** Aç/kapa bitince yayılır; terminaller boyutlarını o an bir kez ölçer. */
export const EDGE_DONE = "ws-kenar-bitti";

/** Açık genişlik kullanıcı ayarlı olabilir (panel-ayirici, --kenar-w). */
const openWidth = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--kenar-w")) || 270;
const CLOSED_WIDTH = 56;

/**
 * Claude Desktop'ta aç/kapa anında (ölçüldü, ara kare yok); kenar çubuğunda geçiş süresi yoksa
 * sütun hemen yerleşir ve KENAR_BITTI bir sonraki karede yayılır. Geçiş verilirse: animasyon boyunca yalnız kenar çubuğunun genişliği kayar. Sağdaki sütun tıklama
 * anında son genişliğine bir kez yerleşir ve sağa yaslı, akış dışı (absolute) durur; böylece
 * sayfa ve terminaller her karede yeniden yerleşmez. Animasyon yarıda kesilirse yeni hedefle
 * yeniden kurulur; geçiş bittiğinde (ya da güvenlik süresinde) sütun akışa döner.
 */
let finish: (() => void) | null = null;

function edgeTransition(next: "acik" | "kapali") {
  const root = document.documentElement;
  const aside = document.querySelector<HTMLElement>("[data-kenar]");
  const column = document.querySelector<HTMLElement>("[data-kenar-kolon]");
  const container = column?.parentElement;
  const duration = aside ? parseFloat(getComputedStyle(aside).transitionDuration) : 0;
  finish?.();
  root.dataset.sidebar = next;
  if (!aside || !column || !container || !aside.offsetWidth) return;
  if (!duration) {
    requestAnimationFrame(() => window.dispatchEvent(new Event(EDGE_DONE)));
    return;
  }

  const width = container.clientWidth - (next === "kapali" ? CLOSED_WIDTH : openWidth());
  root.dataset.kenarHareket = "";
  aside.style.overflow = "hidden";
  Object.assign(column.style, {
    position: "absolute",
    top: "0",
    bottom: "0",
    right: "0",
    width: `${width}px`,
  });

  const clear = () => {
    aside.removeEventListener("transitionend", onEnd);
    clearTimeout(time);
    aside.style.overflow = "";
    for (const k of ["position", "top", "bottom", "right", "width"] as const) column.style[k] = "";
    delete root.dataset.kenarHareket;
    finish = null;
  };
  const onEnd = (e: TransitionEvent) => {
    if (e.target !== aside || e.propertyName !== "width") return;
    clear();
    window.dispatchEvent(new Event(EDGE_DONE));
  };
  // transitionend gelmezse (sekme gizli, geçiş iptal) sütun takılı kalmasın.
  const time = setTimeout(
    () => onEnd({ target: aside, propertyName: "width" } as never),
    duration * 1000 + 200,
  );
  aside.addEventListener("transitionend", onEnd);
  finish = clear;
}

export function SidebarToggle() {
  const toggle = () => {
    const root = document.documentElement;
    const next = root.dataset.sidebar === "kapali" ? "acik" : "kapali";
    edgeTransition(next);
    try {
      localStorage.setItem(SIDEBAR_KEY, next);
    } catch {
      // gizli pencere: tercih saklanmaz
    }
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={texts.upper.edgeBar}
      title={texts.upper.edgeBar}
      className="basilir text-muted-foreground hover:bg-sidebar-hover hover:text-foreground inline-flex size-7 shrink-0 items-center justify-center rounded-lg"
    >
      <PanelLeft className="size-[18px]" strokeWidth={1.75} />
    </button>
  );
}

/** `compact`: telefon üst şeridinde yalnız avatar; menü aşağı doğru açılır. */
export function ProfileMenu({
  coordinatorDown,
  compact = false,
}: {
  coordinatorDown: boolean;
  compact?: boolean;
}) {
  const t = texts.upper;
  // Ad ve unvan kurulumdan (kök layout ilk kareye gömer; değer yoksa alan boş kalır).
  const user = useVisibleSetup()?.kullanici;
  const [open, setOpen] = useState(false);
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

  return (
    <div ref={ref} className="relative">
      {open && (
        <div
          className={cn(
            "bg-popover border-popover-border shadow-pop absolute z-20 flex flex-col rounded-xl border p-[5px] w-64 text-[14px]",
            compact ? "top-full right-0 mt-1" : "bottom-full left-0 mb-1.5",
          )}
        >
          <div className="text-muted-foreground flex h-7 items-center gap-2 px-2.5 text-[13px]">
            <StatusDot tone={coordinatorDown ? "error" : "done"} hollow={coordinatorDown} />
            {coordinatorDown ? t.coordinatorClosed : t.coordinatorOpen}
          </div>
          <div className="bg-popover-border mx-1 my-[5px] h-px" />
          <Link
            href="/kullanim"
            onClick={() => setOpen(false)}
            className="hover:bg-popover-hover flex h-7 items-center rounded-md px-2.5 mobil:h-11"
          >
            <Gauge className="text-muted-foreground mr-2.5 size-4" strokeWidth={1.75} aria-hidden />
            {t.kullanim}
          </Link>
          {/* Dil, günlük özet ve bildirim ayarları Ayarlar sayfasında (Ctrl+,). */}
          <Link
            href={settingsHref()}
            onClick={() => setOpen(false)}
            data-ayarlar-baglantisi
            className="hover:bg-popover-hover flex h-7 items-center rounded-md px-2.5 mobil:h-11"
          >
            <Settings
              className="text-muted-foreground mr-2.5 size-4"
              strokeWidth={1.75}
              aria-hidden
            />
            <span className="flex-1">{settingsText.open}</span>
            <span className="text-subtle-foreground text-[12px] mobil:hidden">Ctrl+,</span>
          </Link>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={compact ? t.profil : undefined}
        className={cn(
          "basilir hover:bg-sidebar-hover flex items-center gap-2 rounded-lg text-left",
          compact
            ? "size-11 justify-center"
            : "collapsed:w-8 collapsed:justify-center collapsed:px-0 h-8 w-full px-2",
          open && "bg-sidebar-hover",
        )}
      >
        <span
          className={cn(
            "bg-avatar text-sidebar relative flex shrink-0 items-center justify-center rounded-full font-semibold",
            compact ? "size-8 text-[13px]" : "size-5 text-[11px]",
          )}
        >
          {user?.ad.slice(0, 1)}
          {coordinatorDown && (
            <span className="bg-status-error ring-sidebar absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2" />
          )}
        </span>
        <span
          className={cn(
            "collapsed:hidden flex min-w-0 items-center gap-1.5 text-[14px]",
            compact && "hidden",
          )}
        >
          {/* Claude Desktop: "Ad · plan" tek satır, plan ikincil yazıda. */}
          <span className="truncate" data-kullanici-adi>
            {user?.ad}
          </span>
          {user?.unvan && <span className="text-muted-foreground truncate">· {user.unvan}</span>}
        </span>
        {!compact && (
          <ChevronDown
            className="text-muted-foreground collapsed:hidden size-3.5 shrink-0"
            aria-hidden
          />
        )}
      </button>
    </div>
  );
}
