"use client";

// Telefonda görünür alan: iOS'ta yazılım klavyesi açılınca düzen alanı (100dvh) küçülmez, yalnız
// visualViewport küçülür. Kabuk yüksekliği --app-h ile görünür alana eşitlenir; giriş kutusu
// klavyenin üstünde kalır. Klavye açıkken <html data-klavye="acik"> (alt sekme çubuğu gizlenir).
import { useEffect } from "react";

function textField(e: Element | null): boolean {
  if (!e) return false;
  if (e instanceof HTMLTextAreaElement) return true;
  if (e instanceof HTMLInputElement)
    return !["checkbox", "radio", "range", "button"].includes(e.type);
  return (e as HTMLElement).isContentEditable;
}

export function MobileView() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const keyboard = textField(document.activeElement) && vv.height < window.innerHeight * 0.8;
        if (keyboard) {
          root.style.setProperty("--app-h", `${Math.round(vv.height)}px`);
          root.dataset.klavye = "acik";
          // iOS odaklanınca sayfayı kaydırır; kabuk görünür alana sığdığı için başa dön.
          if (window.scrollY !== 0) window.scrollTo(0, 0);
        } else {
          root.style.removeProperty("--app-h");
          delete root.dataset.klavye;
        }
      });
    };
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  return null;
}
