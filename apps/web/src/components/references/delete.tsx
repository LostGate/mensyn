"use client";
// Referans silme arayüzü: tek onay penceresi ("Bu referans silinsin mi?"), silinen kartı hemen
// gizleme ve birkaç saniyelik "Geri al" bildirimi. Bildirim durumu modül düzeyinde tutulur:
// ayrıntı sayfasından silip listeye dönünce de bildirim görünür kalır.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { referenceText as t } from "@/lib/strings";
import { cn } from "@/lib/utils";

export interface ReferenceToDelete {
  alan: string;
  konu: string;
  baslik: string;
}

/** Bildirim bu kadar görünür (sunucudaki geri alma süresinden kısa). */
const NOTIFICATION_MS = 7_000;

type Notice =
  | { tur: "silindi"; kimlik: string; anahtar: string; no: number }
  | { tur: "bilgi"; metin: string; hata: boolean; no: number };

const status = { notification: null as Notice | null, hidden: new Set<string>() };
const listeners = new Set<() => void>();
let counter = 0;

function changed(f: () => void) {
  f();
  for (const d of listeners) d();
}
function subscriber(d: () => void) {
  listeners.add(d);
  return () => listeners.delete(d);
}

export const referenceKey = (r: { alan: string; konu: string }) => `${r.alan}/${r.konu}`;

/** Silinmiş ama sunucu listesinden henüz düşmemiş referanslar (listede gizli). */
export function useHiddenReferences(): Set<string> {
  return useSyncExternalStore(
    subscriber,
    () => status.hidden,
    () => status.hidden,
  );
}

function showInfo(text: string, error = false) {
  changed(() => (status.notification = { tur: "bilgi", metin: text, hata: error, no: ++counter }));
}

async function request(path: string, body: unknown): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Silme isteği; başarılıysa kart gizlenir ve "Geri al" bildirimi açılır. */
async function deleteReference(r: ReferenceToDelete): Promise<boolean> {
  const key = referenceKey(r);
  changed(() => (status.hidden = new Set(status.hidden).add(key)));
  const result = await request("/api/references/delete", { area: r.alan, topic: r.konu });
  if (typeof result?.id !== "string") {
    changed(() => {
      status.hidden = new Set([...status.hidden].filter((k) => k !== key));
    });
    showInfo(t.deleteFailed, true);
    return false;
  }
  const identity = result.id;
  changed(
    () => (status.notification = { tur: "silindi", kimlik: identity, anahtar: key, no: ++counter }),
  );
  return true;
}

/** Tek onay penceresi. `hedef` doluyken açık; Enter siler, Esc ya da dışına tıklamak vazgeçer. */
export function DeleteApproval({
  hedef: target,
  onClose,
  onDeleted,
}: {
  hedef: ReferenceToDelete | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (target && !d.open) d.showModal();
    if (!target && d.open) d.close();
  }, [target]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="referans-sil-baslik"
      className="bg-card text-card-foreground shadow-pop m-auto w-[min(380px,calc(100vw-32px))] rounded-2xl border p-0 backdrop:bg-black/40 open:animate-in open:fade-in open:zoom-in-95 open:duration-(--sure-hizli)"
    >
      {target && (
        <form
          className="flex flex-col gap-1.5 p-5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            const ok = await deleteReference(target);
            setBusy(false);
            onClose();
            if (ok) onDeleted?.();
          }}
        >
          <h2 id="referans-sil-baslik" className="text-[14px] font-semibold">
            {t.deleteQuestion}
          </h2>
          <p className="text-foreground/80 truncate text-[13px] font-medium">{target.baslik}</p>
          <p className="text-muted-foreground text-[13px] leading-relaxed">{t.deleteDescription}</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t.giveUp}
            </Button>
            <Button
              type="submit"
              size="sm"
              autoFocus
              disabled={busy}
              className="bg-status-error text-white hover:opacity-85"
            >
              {t.del}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/** Kartın üstünde, üzerine gelince görünen yuvarlak sil düğmesi (dokunmatikte hep görünür). */
export function CardDeleteButton({
  baslik: title,
  onClick,
  className,
}: {
  baslik: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t.deleteLabel(title)}
      title={t.del}
      className={cn(
        "flex size-8 items-center justify-center rounded-lg bg-black/55 text-white/90 opacity-0 transition-[opacity,background-color,transform] duration-(--sure-hizli) ease-out group-hover/kart:opacity-100 hover:bg-[var(--status-error)] hover:text-white focus-visible:opacity-100 active:scale-[0.94] [@media(hover:none)]:opacity-100",
        className,
      )}
    >
      <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
    </button>
  );
}

/** Ayrıntı sayfasının başlığındaki sil düğmesi; silince listeye döner. */
export function DetailDeleteButton({ hedef: target }: { hedef: ReferenceToDelete }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="hover:text-status-error hover:border-[color-mix(in_oklab,var(--status-error)_40%,transparent)]"
      >
        <Trash2 className="!size-3.5" aria-hidden />
        {t.del}
      </Button>
      <DeleteApproval
        hedef={open ? target : null}
        onClose={() => setOpen(false)}
        onDeleted={() => router.push("/dosyalar?sekme=referanslar")}
      />
    </>
  );
}

/** Alttaki bildirim: "Referans silindi · Geri al" (birkaç saniye), ya da kısa bilgi/hata. */
export function UndoNotification() {
  const router = useRouter();
  const notification = useSyncExternalStore(
    subscriber,
    () => status.notification,
    () => null,
  );
  const [busy, setBusy] = useState(false);
  const close = useCallback((no: number) => {
    const b = status.notification;
    if (b?.no !== no) return;
    changed(() => {
      status.notification = null;
      // Süre doldu: sunucu listesi artık onu içermiyor; aynı adla yeni referans gizli kalmasın.
      if (b.tur === "silindi")
        status.hidden = new Set([...status.hidden].filter((k) => k !== b.anahtar));
    });
  }, []);

  useEffect(() => {
    if (!notification) return;
    const ms = notification.tur === "silindi" ? NOTIFICATION_MS : notification.hata ? 4_000 : 2_400;
    const id = window.setTimeout(() => close(notification.no), ms);
    return () => window.clearTimeout(id);
  }, [notification, close]);

  if (!notification) return null;

  const undo = async () => {
    if (notification.tur !== "silindi" || busy) return;
    setBusy(true);
    const result = await request("/api/references/undo", { id: notification.kimlik });
    setBusy(false);
    if (result?.ok) {
      changed(() => {
        status.hidden = new Set([...status.hidden].filter((k) => k !== notification.anahtar));
      });
      router.refresh();
      showInfo(t.undone);
    } else showInfo(t.undoFailed, true);
  };

  const error = notification.tur === "bilgi" && notification.hata;
  return (
    <div
      key={notification.no}
      role="status"
      aria-live="polite"
      className={cn(
        "animate-in fade-in slide-in-from-bottom-2 fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-lg py-2 pl-3.5 text-[13px] shadow-lg duration-(--sure-hizli)",
        notification.tur === "silindi" ? "pr-1.5" : "pr-3.5",
        error ? "bg-status-error text-white" : "bg-foreground text-background",
      )}
    >
      <span className="whitespace-nowrap">
        {notification.tur === "silindi" ? t.deleted : notification.metin}
      </span>
      {notification.tur === "silindi" && (
        <button
          type="button"
          onClick={undo}
          disabled={busy}
          className="text-background hover:bg-background/15 h-7 rounded-md px-2.5 font-semibold transition-[background-color,transform] duration-(--sure-hizli) active:scale-[0.96] disabled:opacity-60"
        >
          {t.undo}
        </button>
      )}
    </div>
  );
}
