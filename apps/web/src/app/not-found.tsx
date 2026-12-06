// Hiçbir sayfaya uymayan adres: kök yerleşimin içinde (tema betiği ve yazı tipi geçerli), kabuk dışında.
// Next'in İngilizce varsayılan sayfası yerine Türkçe, uygulamanın renkleriyle tam ekran.
import { Compass } from "lucide-react";
import { ErrorScreen } from "@/components/error-screen";
import { texts } from "@/lib/strings";
import { lazy } from "@/lib/language";

const t = lazy(() => texts.errorPage);

export default function NotFound() {
  return (
    <ErrorScreen
      fullScreen
      icon={<Compass className="size-5" strokeWidth={1.75} aria-hidden />}
      baslik={t.notFound}
      aciklama={t.notFoundDescription}
      eylem={{ href: "/", label: t.backToHome }}
    />
  );
}
