// Özet önizlemesinin saf yardımcıları (React yok): tür tanıma, sayı/boyut biçimi, meta satırları.
import { local } from "@/lib/language";
import { deliveryExtraText } from "@/lib/strings-extra";
import type { DeliverySummary } from "@/lib/delivery-summary";

export const number = (n: number) => n.toLocaleString(local());

/** Özeti çıkarılabilen uzantılar. */
export function summaryType(name: string): DeliverySummary["tur"] | null {
  const m = /\.(docx|pptx|xlsx|zip|ipynb)$/i.exec(name);
  return m ? (m[1].toLowerCase() as DeliverySummary["tur"]) : null;
}

/** Boyut: B / KB / MB / GB, tr-TR ondalık. */
export function writeSize(byte: number): string {
  if (byte < 1024) return `${number(byte)} B`;
  const forward = (v: number) => v.toLocaleString(local(), { maximumFractionDigits: 1 });
  if (byte < 1024 * 1024) return `${number(Math.round(byte / 1024))} KB`;
  if (byte < 1024 ** 3) return `${forward(byte / 1024 ** 2)} MB`;
  return `${forward(byte / 1024 ** 3)} GB`;
}

/** "ve 5 dosya daha"; kalan yoksa null. */
export function more(
  total: number,
  shown: number,
  unit: "dosya" | "slayt" | "hucre" = "dosya",
): string | null {
  const remaining = total - shown;
  return remaining > 0 ? deliveryExtraText.ozet.dahaFazla(remaining, unit) : null;
}

/** Zip girdisinin görünen adı: klasörse sonda "/". */
export function inputName(g: { ad: string; klasor: boolean }): string {
  return g.klasor && !g.ad.endsWith("/") ? `${g.ad}/` : g.ad;
}

const LANGUAGE: Record<string, string> = { python: "Python", r: "R", julia: "Julia" };
export function languageName(language?: string): string | undefined {
  if (!language) return undefined;
  return LANGUAGE[language.toLowerCase()] ?? language;
}

/** Kart altındaki kısa meta metni ("12 sayfa · 3.400 kelime"). */
export function cardMeta(o: DeliverySummary): string {
  switch (o.tur) {
    case "docx":
      return [
        o.sayfa !== undefined && deliveryExtraText.ozet.sayfa(o.sayfa),
        o.kelime !== undefined && deliveryExtraText.ozet.kelime(o.kelime),
      ]
        .filter(Boolean)
        .join(" · ");
    case "pptx":
      return deliveryExtraText.ozet.slayt(o.slayt);
    case "xlsx":
      return deliveryExtraText.ozet.sayfa(o.sayfalar.length);
    case "zip":
      return `${deliveryExtraText.ozet.dosya(o.girdiSayisi)} · ${writeSize(o.toplamBoyut)}`;
    case "ipynb":
      return [languageName(o.dil), deliveryExtraText.ozet.hucre(o.hucre)]
        .filter(Boolean)
        .join(" · ");
  }
}

/** Panel üst satırı: tür, sayım, dosya boyutu. */
export function panelMeta(o: DeliverySummary, fileSize: number): string {
  const name = deliveryExtraText.ozet.tur[o.tur];
  const count = o.tur === "zip" ? deliveryExtraText.ozet.dosya(o.girdiSayisi) : cardMeta(o);
  return [name, count, writeSize(fileSize)].filter(Boolean).join(" · ");
}
