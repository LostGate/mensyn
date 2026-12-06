"use client";
// Ana ekran üst çubuğu: "Tümünü yenile" — bütün çalışan terminallerini yeni oturumla açar
// (`ekip sifirla hepsi`, /api/team/refresh). Tıklayınca küçük onay; çalışan üye varsa adlarıyla uyarır.
// Sonuç kısa bir bildirimle görünür.
import { useLiveRoleLabels } from "@/components/first-setup";
import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MemberActivity } from "@/lib/workshop/status";
import type { RefreshResult } from "@/lib/team-refresh";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

interface Role {
  id: string;
  label: string;
}

const NOTIFICATION_MS = 6000;

export function RefreshAll({ roles: serverRoles }: { roles: Role[] }) {
  const roles = useLiveRoleLabels(serverRoles);
  const t = texts.refreshAll;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string[] | null>(null);
  const [inProgress, setOngoing] = useState(false);
  const [notification, setNotification] = useState<{ metin: string; hata: boolean } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const name = (id: string) => roles.find((r) => r.id === id)?.label ?? id;

  // Açılınca kimin çalıştığını getir (koordinatörün yazdığı ekip etkinliği).
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBusy(null);
    void fetch("/api/queue", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { team?: { members?: Record<string, MemberActivity> } | null } | null) => {
        if (!alive) return;
        const members = j?.team?.members ?? {};
        setBusy(roles.filter((r) => members[r.id]?.running).map((r) => r.label));
      })
      .catch(() => alive && setBusy([]));
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, roles]);

  useEffect(() => {
    if (!notification) return;
    const z = window.setTimeout(() => setNotification(null), NOTIFICATION_MS);
    return () => window.clearTimeout(z);
  }, [notification]);

  const refresh = async () => {
    setOngoing(true);
    try {
      const res = await fetch("/api/team/refresh", { method: "POST" });
      const s = (await res.json()) as RefreshResult;
      setNotification(
        s.ok
          ? { metin: t.sonuc(s.yenilenen.length, s.devir.map(name), s.atlanan.length), hata: false }
          : { metin: s.hata, hata: true },
      );
    } catch {
      setNotification({ metin: t.unreachable, hata: true });
    } finally {
      setOngoing(false);
      setOpen(false);
    }
  };

  return (
    <div ref={ref} className="relative mobil:hidden">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        data-tumunu-yenile
        className="text-foreground-soft"
        onClick={() => setOpen((a) => !a)}
        disabled={inProgress}
      >
        <RotateCcw className={cn("size-3.5!", inProgress && "animate-spin")} aria-hidden />
        {t.button}
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label={t.button}
          data-tumunu-yenile-onay
          className="bg-card shadow-pop animate-fade-in absolute top-full right-0 z-30 mt-1.5 w-72 origin-top-right rounded-xl border p-3.5"
        >
          <p className="text-foreground text-[13px] font-medium">{t.soru}</p>
          <p className="text-muted-foreground mt-1 text-[13px] leading-relaxed">{t.aciklama}</p>
          {busy && busy.length > 0 && (
            <p
              data-tumunu-yenile-uyari
              className="bg-status-waiting/10 text-foreground mt-2.5 flex gap-2 rounded-lg px-2.5 py-2 text-[13px] leading-relaxed"
            >
              <span
                className="bg-status-waiting mt-[7px] size-1.5 shrink-0 rounded-full"
                aria-hidden
              />
              <span>{t.busyWarning(busy)}</span>
            </p>
          )}
          <div className="mt-3 flex justify-end gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {t.giveUp}
            </Button>
            <Button
              variant="primary"
              size="sm"
              data-tumunu-yenile-onayla
              disabled={inProgress || busy === null}
              onClick={() => void refresh()}
            >
              {inProgress ? t.yenileniyor : t.onayla}
            </Button>
          </div>
        </div>
      )}
      {notification && (
        <div
          role="status"
          data-tumunu-yenile-sonuc
          className="bg-card shadow-pop animate-fade-in fixed right-4 bottom-4 z-50 flex max-w-sm items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px]"
        >
          <span
            className={cn(
              "mt-[6px] size-1.5 shrink-0 rounded-full",
              notification.hata ? "bg-status-error" : "bg-status-done",
            )}
            aria-hidden
          />
          <span className="text-foreground leading-relaxed">{notification.metin}</span>
        </div>
      )}
    </div>
  );
}
