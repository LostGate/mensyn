// Uygulama olarak yükleme (PWA, PLAN Aşama 3): iPhone'da "Ana Ekrana Ekle", masaüstünde "Uygulamayı yükle".
import type { MetadataRoute } from "next";
import { activeLanguage } from "@/lib/language";
import { texts } from "@/lib/strings";
import { icon } from "@/lib/icon";

// Açıklama ve dil o anki arayüz dilinde (lib/dil.ts); derlemede tek dile donmasın.
export const dynamic = "force-dynamic";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mensyn",
    short_name: "Mensyn",
    description: texts.aciklama,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#191919",
    theme_color: "#191919",
    lang: activeLanguage(),
    // Paylaş menüsünde "Mensyn": bağlantı, metin ya da görsel koordinatör sohbetine düşer
    // (Android/Chrome; iPhone'da Kestirmeler ile, bkz. teslim/jarvis-kestirme.md).
    share_target: {
      action: "/api/share",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "files", accept: ["image/*", "application/pdf", "text/*", "video/*"] }],
      },
    },
    icons: [
      { src: icon("/ikon-192.png"), sizes: "192x192", type: "image/png" },
      { src: icon("/ikon-512.png"), sizes: "512x512", type: "image/png" },
      { src: icon("/ikon-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
