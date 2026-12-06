"use client";
// Kök yerleşimin kendisi çöktüğünde: Next'in ham hata ekranı yerine uygulamanın yazı tipi ve
// renkleriyle, arayüz dilinde sayfa. Kök yerleşimin yerine geçtiği için kendi <html>/<body>'si ve tema betiği var.
import "./globals.css";
import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { texts } from "@/lib/strings";
import { themeScript } from "@/lib/theme";
import { activeLanguage, lazy } from "@/lib/language";

const t = lazy(() => texts.errorPage);

export default function GeneralError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // İstemcide sonradan çizilince <script> çalışmaz: tema burada da uygulanır.
  useEffect(() => {
    try {
      new Function(themeScript)();
    } catch {
      // tema uygulanamazsa sistem teması kalır
    }
  }, []);
  return (
    <html lang={activeLanguage()} suppressHydrationWarning>
      <head>
        <title>{`${t.hata} · ${texts.appName}`}</title>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="bg-background text-foreground min-h-dvh">
        <div className="flex min-h-dvh items-center justify-center px-6 py-16" data-hata-ekrani>
          <div className="flex max-w-sm flex-col items-center gap-4 text-center">
            <span className="bg-muted text-muted-foreground inline-flex size-12 items-center justify-center rounded-full">
              <TriangleAlert className="size-5" strokeWidth={1.75} aria-hidden />
            </span>
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[20px] font-semibold tracking-tight text-balance">{t.hata}</h1>
              <p className="text-muted-foreground text-[14px] leading-[1.5] text-pretty">
                {t.errorDescription}
              </p>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => retry()}
                className="bg-primary text-primary-foreground inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium hover:opacity-85"
              >
                {t.retry}
              </button>
              {/* Kök çöktüğünde istemci yönlendirmesine güvenilmez: tam sayfa yükleme. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex h-10 items-center rounded-lg px-4 text-sm"
              >
                {t.backToHome}
              </a>
            </div>
            {error.digest && (
              <p className="text-subtle-foreground text-[12px] tabular-nums">
                {t.errorCode(error.digest)}
              </p>
            )}
          </div>
        </div>
      </body>
    </html>
  );
}
