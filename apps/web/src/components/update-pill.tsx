"use client";

// Ana ekranın üst çubuğundaki güncelleme hapı. Eskiden yalnız sunucuda çiziliyordu: güncelleme bitip
// web yeniden başlasa da sayfa yenilenmedikçe (sürüm yenileyici yazı/sesli mod varken bekler) "Workspace
// güncelleniyor" dönüp duruyordu (2026-12-04). Şimdi kaydı /api/update'ten kendisi yoklar, süre sınırını
// istemcide de uygular; kayıt değişince sayfanın geri kalanını (hata uyarısı) tazeler.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  type UpdateStatus,
  desktopDeferred,
  updateCheckMs,
  updateKey,
  updatePillStatus,
  updatePollKey,
  updatePollStep,
} from "@/lib/update-status";

export function UpdatePill({
  initial,
  serverNow,
  healthy = false,
}: {
  /** Sunucunun okuduğu ham kayıt (süresi geçmiş olabilir). */
  initial: UpdateStatus | null;
  /** İlk çizim sunucuyla aynı sonucu versin diye sunucunun saati. */
  serverNow: number;
  /** Sunucunun gördüğü sağlık: ilk yoklama, sunucunun zaten kaldırdığı hata kartı için sayfayı tazelemesin. */
  healthy?: boolean;
}) {
  const router = useRouter();
  const [record, setRecord] = useState(initial);
  const [now, setNow] = useState(serverNow);
  const shownKey = useRef(updatePollKey(initial, serverNow, healthy));
  // Sunucu tazelemesiyle gelen yeni kayıt da benimsenir.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (updateKey(initial) !== updateKey(prevInitial)) {
    setPrevInitial(initial);
    setRecord(initial);
  }

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let latest = record;
    let running = false;
    const tick = async () => {
      // Odak olayı süren bir yoklamanın üstüne ikinci bir döngü açmasın.
      if (running) return;
      running = true;
      if (timer !== undefined) window.clearTimeout(timer);
      let fetched: UpdateStatus | null | undefined;
      // Taze sürüm durumu: koordinatör ayakta, çalışan sürüm sağlıklı (hata kartı 10 dk'da kalkar).
      let healthy = false;
      try {
        const res = await fetch("/api/update", { cache: "no-store" });
        if (res.ok) {
          const body = (await res.json()) as { record: UpdateStatus | null; summary: unknown };
          fetched = body.record;
          healthy = !!body.summary;
        }
      } catch {
        // sunucu yeniden başlıyor olabilir; süre sınırı yine de işler
      }
      running = false;
      if (cancelled) return;
      const at = Date.now();
      const step = updatePollStep(shownKey.current, latest, fetched, at, healthy);
      latest = step.record;
      setNow(at);
      setRecord(step.record);
      if (step.refresh) {
        shownKey.current = step.key;
        router.refresh();
      }
      timer = window.setTimeout(() => void tick(), step.nextMs);
    };
    timer = window.setTimeout(() => void tick(), updateCheckMs(record, Date.now()));
    // Pencere öne gelince beklemeden kontrol (uyku/arka plan sonrası).
    const onFocus = () => void tick();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
    // Döngü bir kez kurulur; kayıt döngünün içinde izlenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const pill = updatePillStatus(record, now);
  if (!pill) return null;
  return (
    <span
      role="status"
      data-guncelleme-bildirimi={pill.status}
      className="text-muted-foreground inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] mobil:hidden"
    >
      <RefreshCw
        className={cn(
          "text-subtle-foreground size-3 shrink-0",
          pill.status !== "basarili" && "animate-spin",
        )}
        aria-hidden
      />
      <span className="truncate">
        {desktopDeferred(pill)
          ? texts.update.desktopDeferred(pill.commit ?? "")
          : pill.status === "basarili"
            ? texts.update.successful(pill.commit ?? "")
            : texts.update.suruyor}
      </span>
    </span>
  );
}
