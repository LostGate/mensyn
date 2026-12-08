// Cevap gövdesinin serif yazı tipi: Source Serif 4 (Adobe, SIL Open Font License 1.1).
// Derlemede indirilip uygulamayla birlikte sunulur (çalışırken dış istek yok).
import { Source_Serif_4 } from "next/font/google";

export const chatSerif = Source_Serif_4({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sohbet-serif",
  display: "swap",
  style: ["normal", "italic"],
});
