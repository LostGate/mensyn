// Kabuk içinde bulunamayan kayıt (olmayan görev, onay, terminal): kenar çubuğu ve tema yerinde kalır,
// içerik alanında tek cümle + "Gündem'e dön".
import { FileQuestion } from "lucide-react";
import { ErrorScreen } from "@/components/error-screen";
import { texts } from "@/lib/strings";
import { lazy } from "@/lib/language";

const t = lazy(() => texts.errorPage);

export default function ShellNotFound() {
  return (
    <ErrorScreen
      icon={<FileQuestion className="size-5" strokeWidth={1.75} aria-hidden />}
      baslik={t.noRecord}
      aciklama={t.noRecordDescription}
      eylem={{ href: "/toplanti", label: t.backToAgenda }}
    />
  );
}
