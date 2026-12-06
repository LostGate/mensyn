"use client";

// Ctrl+, (Mac'te Cmd+,) her sayfadan Ayarlar'ı açar (Claude Code ve çoğu masaüstü uygulamasındaki gibi).
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { settingsHref } from "./section-ids";

export function SettingsShortcut() {
  const router = useRouter();
  useEffect(() => {
    router.prefetch(settingsHref());
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === ",") {
        e.preventDefault();
        router.push(settingsHref());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  return null;
}
