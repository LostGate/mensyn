"use client";

// Pencere şu an görünür mü: sekme/pencere arka planda değil (Page Visibility) ve Electron penceresi
// küçültülmüş ya da gizli değil (desktop/window-visible.cjs → workspaceMasaustu.onPencereGorunur;
// sesli mod için arka plan kısıtlaması kapalı olduğundan Electron'da Page Visibility tek başına yetmez).
import { useEffect, useState } from "react";

type Bridge = { onPencereGorunur?: (fn: (v: boolean) => void) => () => void };

export function useWindowVisible(): boolean {
  const [tab, setTab] = useState(true);
  const [win, setWindow] = useState(true);
  useEffect(() => {
    const update = () => setTab(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    const bridge = (window as { workspaceMasaustu?: Bridge }).workspaceMasaustu;
    const release = bridge?.onPencereGorunur?.(setWindow);
    return () => {
      document.removeEventListener("visibilitychange", update);
      release?.();
    };
  }, []);
  return tab && win;
}
