// Sayfa üstü ince başlık şeridi; sunucu sayfalarında kullanılır (kabuk ortak yerleşimde, app-shell.tsx).
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** Sayfa üstü ince başlık şeridi (Toplantı, Dosyalar, Kullanım, Ekip, Görev, Onay). */
export function PageHeader({
  title,
  eyebrow,
  right,
  back,
  wide = false,
  description,
}: {
  /** Başlığın altında tek satır açıklama (pano sayfaları). */
  description?: React.ReactNode;
  title: React.ReactNode;
  /** Pano sayfaları (Kullanım vb.): içerikle aynı geniş sütun (max-w-[1680px]). */
  wide?: boolean;
  eyebrow?: React.ReactNode;
  right?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full shrink-0 items-end gap-4 px-6 pt-8 pb-1 mobil:px-4 mobil:pt-2 mobil:flex-wrap mobil:gap-y-2",
        wide ? "max-w-[1680px] px-8" : "max-w-3xl",
        // Telefonda sekme sayfasının adı üst şeritte durur; başlık ve açıklaması burada yinelenmez.
        !back && !right && "mobil:hidden",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {(eyebrow || back) && (
          <div className="text-muted-foreground flex items-center gap-2 text-xs">
            {/* Telefonda geri bağlantısı üst şeritte (AppShell geri). */}
            {back && (
              <Link
                href={back.href}
                data-geri
                className="text-foreground/80 hover:text-foreground hover:bg-muted -my-1 -ml-2 inline-flex h-7 items-center gap-1 rounded-md pr-2 pl-1 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 active:scale-[0.97] mobil:hidden"
              >
                <ChevronLeft className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                {back.label}
              </Link>
            )}
            {back && eyebrow && <span className="text-subtle-foreground mobil:hidden">/</span>}
            {eyebrow}
          </div>
        )}
        <h1
          className={cn(
            "truncate font-serif text-[24px] leading-8 font-medium mobil:whitespace-normal mobil:[overflow-wrap:anywhere]",
            !back && "mobil:sr-only",
          )}
        >
          {title}
        </h1>
        {description && (
          <p
            className={cn(
              "text-muted-foreground text-[13px] mobil:text-[14px] mobil:leading-snug",
              !back && "mobil:hidden",
            )}
          >
            {description}
          </p>
        )}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
}
