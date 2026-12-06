// Uygulamanın yazı tipleri (apps/web/src/app/layout.tsx): Hanken Grotesk, Source Serif 4, Geist Mono.
import { loadFont as loadHanken } from "@remotion/google-fonts/HankenGrotesk";
import { loadFont as loadSerif } from "@remotion/google-fonts/SourceSerif4";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";

const sans = loadHanken("normal", {
  weights: ["400", "500", "600", "700"],
  subsets: ["latin", "latin-ext"],
});
const serif = loadSerif("normal", {
  weights: ["400", "500", "600"],
  subsets: ["latin", "latin-ext"],
});
const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] });

export const SANS = sans.fontFamily;
export const SERIF = serif.fontFamily;
export const MONO = mono.fontFamily;
