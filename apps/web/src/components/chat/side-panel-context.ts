"use client";

// Yan panelin bağlamı: sohbetteki bileşenler (kod bloğu, tablo, adım çıktısı, sonuç dosyası)
// uzun içeriği sohbete dökmek yerine panelde açar. Sağlayıcı yoksa (ör. başka sayfa) null döner
// ve "Panelde aç" düğmeleri görünmez.
import { createContext, useContext } from "react";
import type { Alignment } from "./markdown-parse";

export type PanelContent =
  | { tur: "kod"; baslik: string; dil: string; kod: string }
  | { tur: "metin"; baslik: string; metin: string }
  | { tur: "tablo"; baslik: string; satirlar: string[][]; alignment: Alignment[] }
  | {
      tur: "dosya";
      baslik: string;
      url: string;
      downloadUrl: string;
      dosyaTuru: "gorsel" | "video" | "pdf" | "belge" | "diger";
      /** Başlığın yanındaki küçük bilgi (tür, boyut). */
      bilgi?: string;
    };

export type SidePanelAudit = {
  ac: (content: PanelContent) => void;
  kapat: () => void;
  acik: boolean;
};

export const SidePanelContext = createContext<SidePanelAudit | null>(null);

export const useSidePanel = () => useContext(SidePanelContext);
