"use client";

// Kenar çubuğunda proje satırı: sağ tık ya da ⋯ menüsünden "Yeniden adlandır", satır içinde düzenleme
// (Enter kaydeder, Esc ve odak kaybı vazgeçer). Satırın kendisi (NavItem) sunucuda çizilir, buraya
// children olarak gelir; düzenlerken görünmez kalır ki seçili zemin göstergesi yerinden oynamasın.
import { MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

/** w-48 */
const MENU_WIDTH = 192;

export function ProjectName({
  slug,
  ad: name,
  badge,
  tasi: move,
  children,
}: {
  slug: string;
  ad: string;
  /** Düzenleme satırında adın solunda kalan renkli harf kutusu. */
  badge: React.ReactNode;
  /** Menüdeki "Yukarı/Aşağı taşı"; uçtaki yön null (öğe devre dışı). */
  tasi?: { up: (() => void) | null; down: (() => void) | null };
  children: React.ReactNode;
}) {
  const t = texts.upper;
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null);
    };
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  /** Menü satırın sağ altına hizalanır; fixed, kaydırılan liste kırpmasın diye. */
  const openMenu = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setMenu({ x: r.right - MENU_WIDTH, y: r.bottom + 4 });
  };

  const start = () => {
    setMenu(null);
    setValue(name);
    setError(null);
    setEdit(true);
  };

  const save = async () => {
    const newValue = value.trim();
    if (!newValue || newValue === name) return setEdit(false);
    setWait(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: newValue }),
      });
      if (!res.ok) throw new Error();
      setEdit(false);
      router.refresh();
    } catch {
      setError(t.nameSaveFailed);
    } finally {
      setWait(false);
    }
  };

  return (
    <div
      ref={ref}
      className="group/proje relative"
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu();
      }}
    >
      <div className={cn(edit && "invisible")}>{children}</div>
      {edit ? (
        <div className="absolute inset-0 flex items-center gap-3 rounded-lg px-2.5">
          {badge}
          <input
            autoFocus
            value={value}
            maxLength={60}
            readOnly={wait}
            aria-label={t.projeAdi}
            aria-invalid={error ? true : undefined}
            title={error ?? undefined}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void save();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setEdit(false);
              }
            }}
            onBlur={() => !wait && setEdit(false)}
            className={cn(
              "bg-input text-foreground focus-visible:border-border-strong -ml-2 h-7 min-w-0 flex-1 rounded-md border px-[7px] text-[13px] outline-none",
              error && "border-status-error focus-visible:border-status-error",
            )}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => (menu ? setMenu(null) : openMenu())}
          aria-label={t.projectOptions}
          aria-expanded={!!menu}
          title={t.projectOptions}
          className={cn(
            "basilir text-subtle-foreground hover:text-foreground hover:bg-sidebar-hover collapsed:hidden absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-(--sure-hizli)",
            "opacity-0 group-hover/proje:opacity-100 focus-visible:opacity-100",
            menu && "bg-sidebar-hover text-foreground opacity-100",
          )}
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      )}
      {menu && (
        <div
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          className="bg-popover border-popover-border shadow-pop fixed z-50 flex w-48 flex-col rounded-xl border p-[5px] text-[14px]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={start}
            className="hover:bg-popover-hover flex h-7 items-center rounded-md px-2.5 text-left"
          >
            {t.rename}
          </button>
          {move && (
            <>
              <div className="bg-popover-border mx-1 my-[5px] h-px" role="separator" />
              {(
                [
                  [t.moveUp, "Alt ↑", move.up],
                  [t.moveDown, "Alt ↓", move.down],
                ] as const
              ).map(([label, shortcut, is]) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  disabled={!is}
                  onClick={() => {
                    setMenu(null);
                    is?.();
                  }}
                  className="hover:bg-popover-hover flex h-7 items-center justify-between rounded-md px-2.5 text-left disabled:pointer-events-none disabled:opacity-40"
                >
                  {label}
                  <kbd className="text-muted-foreground font-sans text-[12px]">{shortcut}</kbd>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
