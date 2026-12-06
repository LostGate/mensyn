// Ana ekran panel genişlikleri (panel-divider.tsx): kenar çubuğu ve sohbet sütunu. Değerler
// <html> üzerinde CSS değişkeni olarak durur (--kenar-w, --sohbet-w); React yeniden çizmez.
// Tarayıcıda saklanır; layout'taki satır içi betik ilk boyamadan önce uygular (kayma yok).

export const EDGE_W_KEY = "ws-kenar-w";
export const CHAT_W_KEY = "ws-sohbet-w";

export const EDGE = { defaultValue: 270, min: 200, max: 400 } as const;
/** Sohbet en az bu kadar; sağdaki kart alanı en az TERIM_MIN kalır (grid'de CSS clamp da korur). */
export const CHAT_MIN = 400;
export const TERMINAL_MIN = 340;

export const limit = (v: number, min: number, max: number) =>
  Math.round(Math.min(Math.max(v, min), Math.max(min, max)));

/** İlk boyamadan önce çalışan betik (layout.tsx); sınırlar burada da uygulanır. */
export const panelScript = `try{var d=document.documentElement.style,k=Number(localStorage.getItem(${JSON.stringify(
  EDGE_W_KEY,
)})),s=Number(localStorage.getItem(${JSON.stringify(CHAT_W_KEY)}));if(k>0)d.setProperty("--kenar-w",Math.min(Math.max(k,${EDGE.min}),${EDGE.max})+"px");if(s>0)d.setProperty("--sohbet-w",Math.max(s,${CHAT_MIN})+"px")}catch(e){}`;
