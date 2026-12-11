// Kenar çubuğu gezinme satırı: sayfalar ve projeler. Sunucu kabuğunda ve istemci proje listesinde ortak.
import Link from "next/link";
import { cn } from "@/lib/utils";
import { NavPending } from "./nav-pending";

export function NavItem({
  href,
  active,
  icon,
  label,
  badge,
  extra,
  sira: order,
  describedBy,
  highlighted = false,
}: {
  href: string;
  active: boolean;
  /** Listedeki sırası: seçim zemini (NavGostergesi) buna göre kayar. */
  sira: number;
  icon?: React.ReactNode;
  label: string;
  badge?: number;
  extra?: React.ReactNode;
  /** Ekran okuyucu ipucu (ör. klavyeyle taşıma kısayolu). */
  describedBy?: string;
  /** Okunmamış var: ad seçili öğe gibi koyu yazılır (nokta `extra` ile gelir). */
  highlighted?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={label}
      data-nav-sira={order}
      aria-describedby={describedBy}
      className={cn(
        // Seçili zemin ayrı katmanda kayar (NavGostergesi); öğe yalnız yazı rengini değiştirir.
        "relative isolate flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[14px] font-[435]",
        "collapsed:w-8 collapsed:justify-center collapsed:px-0",
        active || highlighted
          ? "text-foreground"
          : "text-foreground-soft hover:bg-sidebar-hover hover:text-foreground",
        highlighted && !active && "hover:bg-sidebar-hover",
      )}
    >
      <NavPending />
      {icon}
      <span
        className={cn("collapsed:hidden min-w-0 flex-1 truncate", highlighted && "font-medium")}
      >
        {label}
      </span>
      {extra}
      {badge !== undefined && badge > 0 && (
        <span className="bg-brand-strong collapsed:absolute collapsed:-top-0.5 collapsed:-right-0.5 collapsed:h-4 collapsed:min-w-4 collapsed:px-1 collapsed:text-[11px] inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white tabular-nums">
          {badge}
        </span>
      )}
    </Link>
  );
}
