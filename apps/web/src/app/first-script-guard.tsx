"use client";
// <head>'deki ilk boyama betiği (tema, kenar çubuğu, panel genişlikleri) sunucu çizimi hata/404 ile
// istemciye düştüğünde (html#__next_error__) React tarafından eklenir ve çalışmaz: koyu tema seçiliyken
// sayfa açık temaya düşüyordu (arayüz denetimi E68). Betik çalışmamışsa burada boyamadan önce çalıştırılır.
import { useLayoutEffect } from "react";

export function FirstScriptGuarantee({ script }: { script: string }) {
  useLayoutEffect(() => {
    if (document.documentElement.dataset.tema) return;
    try {
      new Function(script)();
    } catch {
      // betik çalışmazsa sistem teması kalır
    }
  }, [script]);
  return null;
}
