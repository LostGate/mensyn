// Telefonda proje seçici (kenar çubuğu yalnız masaüstünde): üst şeridin altında yatay kaydırılan çipler.
import Link from "next/link";
import type { Project } from "@workspace/db";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { ChatUnreadDot } from "./unread-dot";
import { accentClass } from "./status";

/** Telefonda proje seçici: kenar çubuğu yok; üst şeridin altında yatay kaydırılan proje çipleri. */
export function MobileProjects({
  projects,
  activeSlug,
  href,
}: {
  projects: Project[];
  activeSlug: string | undefined;
  href: (slug?: string) => string;
}) {
  // Dokunma alanı bağlantının kendisi (44 px yüksek); görünen hap içteki 32 px'lik kutu.
  const target = "group flex h-11 shrink-0 items-center";
  const chip =
    "flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap transition-transform duration-(--sure-hizli) ease-out group-active:scale-[0.96]";
  const on = "bg-foreground text-background border-foreground";
  const off = "text-muted-foreground bg-background";
  return (
    <nav
      aria-label={texts.upper.projeler}
      data-mobil-projeler
      className="bg-background hidden shrink-0 gap-1.5 overflow-x-auto overscroll-x-contain border-b px-4 pb-1 [scrollbar-width:none] mobil:flex [@media(max-height:540px)]:hidden [&::-webkit-scrollbar]:hidden"
    >
      <Link href={href()} className={target} aria-current={!activeSlug ? "page" : undefined}>
        <span className={cn(chip, !activeSlug ? on : off)}>
          {texts.upper.tumu}
          <ChatUnreadDot anahtar="" className="-mr-0.5" />
        </span>
      </Link>
      {projects.map((p) => (
        <Link
          key={p.id}
          href={href(p.slug)}
          className={target}
          aria-current={activeSlug === p.slug ? "page" : undefined}
        >
          <span className={cn(chip, activeSlug === p.slug ? on : off)}>
            <span
              className={cn("size-2 shrink-0 rounded-full", accentClass(p.accentColor))}
              aria-hidden
            />
            {p.name}
            <ChatUnreadDot anahtar={p.slug} className="-mr-0.5" />
          </span>
        </Link>
      ))}
    </nav>
  );
}
