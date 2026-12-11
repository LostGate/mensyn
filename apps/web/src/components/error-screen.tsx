// Bulunamadı ve hata sayfalarının ortak gövdesi: ikon, tek başlık, tek cümle, tek birincil eylem.
// Kabuk içinde içerik alanını, kabuk dışında tüm ekranı ortalar; renkler temanın kendi değişkenleri.
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./ui/button";

export function ErrorScreen({
  icon,
  baslik: title,
  aciklama: description,
  eylem: action,
  ek: extra,
  fullScreen = false,
}: {
  icon: ReactNode;
  baslik: string;
  aciklama: string;
  /** Bağlantı ({ href, label }) ya da hazır düğme. */
  eylem: { href: string; label: string } | ReactNode;
  /** Küçük ek satır (ör. hata kodu). */
  ek?: string;
  fullScreen?: boolean;
}) {
  const connection =
    !!action && typeof action === "object" && "href" in action
      ? (action as { href: string; label: string })
      : null;
  return (
    <div
      className={cn(
        "flex flex-1 items-center justify-center px-6 py-16",
        fullScreen && "bg-background text-foreground min-h-dvh",
      )}
      data-hata-ekrani
    >
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <span className="bg-muted text-muted-foreground inline-flex size-12 items-center justify-center rounded-full">
          {icon}
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[20px] font-semibold tracking-tight text-balance">{title}</h1>
          <p className="text-muted-foreground text-[14px] leading-[1.5] text-pretty">
            {description}
          </p>
        </div>
        {connection ? (
          <Link
            href={connection.href}
            className={cn(
              buttonVariants({ variant: "primary", size: "lg" }),
              "mt-2 inline-flex items-center rounded-lg font-medium",
            )}
          >
            {connection.label}
          </Link>
        ) : (
          (action as ReactNode)
        )}
        {extra && <p className="text-subtle-foreground text-[12px] tabular-nums">{extra}</p>}
      </div>
    </div>
  );
}
