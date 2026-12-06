"use client";
// Kabuk içinde beklenmeyen hata: kenar çubuğu çalışmaya devam eder, içerikte "Yeniden dene".
import { TriangleAlert } from "lucide-react";
import { ErrorScreen } from "@/components/error-screen";
import { Button } from "@/components/ui/button";
import { texts } from "@/lib/strings";
import { lazy } from "@/lib/language";

const t = lazy(() => texts.errorPage);

export default function ShellError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <ErrorScreen
      icon={<TriangleAlert className="size-5" strokeWidth={1.75} aria-hidden />}
      baslik={t.hata}
      aciklama={t.errorDescription}
      eylem={
        <Button variant="primary" size="lg" className="mt-2 rounded-lg" onClick={() => retry()}>
          {t.retry}
        </Button>
      }
      ek={error.digest ? t.errorCode(error.digest) : undefined}
    />
  );
}
