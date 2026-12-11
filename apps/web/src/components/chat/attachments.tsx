"use client";

// Sohbet ekleri: yükleme (ataş, sürükle-bırak, yapıştır), yazma kutusundaki etiketler ve
// mesaj balonundaki önizleme. Görseller içeriği seçilecek büyüklükte şerit (tıklayınca büyür),
// diğerleri dosya etiketi.
import { FileText, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ChatAttachment } from "@/lib/chat-types";
import { texts } from "@/lib/strings";
import { chatExtraText } from "@/lib/strings-extra";

import { cn } from "@/lib/utils";
import { ImageMagnifier } from "../image-magnifier";

export type PendingAttachment =
  | { durum: "yukleniyor"; ad: string; key: string }
  | { durum: "hazir"; ek: ChatAttachment; key: string }
  | { durum: "hata"; ad: string; hata: string; key: string };

export const attachmentUrl = (path: string) =>
  `/api/chat/attachment/${path.split("/").map(encodeURIComponent).join("/")}`;

const isImage = (mime: string) => /^image\/(png|jpe?g|gif|webp)$/.test(mime);

const size = (b: number) =>
  b >= 1024 * 1024
    ? `${(b / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(b / 1024))} KB`;

export async function uploadFile(file: File): Promise<ChatAttachment> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/chat/upload", { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as ChatAttachment & { error?: string };
  if (!res.ok) throw new Error(data.error ?? chatExtraText.loadFailed);
  return data;
}

export function AttachButton({ onFiles, label }: { onFiles: (f: File[]) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          ref.current?.click();
        }}
        className="text-foreground-soft hover:bg-muted hover:text-foreground hover:border-border-strong basilir inline-flex size-8 items-center justify-center rounded-lg border transition-[transform,background-color,color,border-color]"
      >
        <Plus className="size-4" />
      </button>
    </>
  );
}

const isImageName = (name: string) => /\.(png|jpe?g|gif|webp)$/i.test(name);

const removeButton =
  "basilir inline-flex items-center justify-center transition-[transform,background-color]";

export function PendingChips({
  items,
  onRemove,
}: {
  items: PendingAttachment[];
  onRemove: (key: string) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const lane = useRef<HTMLDivElement>(null);
  const images = items.filter(
    (a) =>
      (a.durum === "hazir" && isImage(a.ek.mime)) ||
      (a.durum === "yukleniyor" && isImageName(a.ad)),
  );
  const others = items.filter((a) => !images.includes(a));
  const readyItems = images.flatMap((a) =>
    a.durum === "hazir" ? [{ key: a.key, ad: a.ek.name, url: attachmentUrl(a.ek.path) }] : [],
  );

  // Yeni görsel eklenince şerit sona kayar: eklenen görsel her zaman görünür.
  const count = images.length;
  const previous = useRef(count);
  useEffect(() => {
    const el = lane.current;
    if (el && count > previous.current) el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
    previous.current = count;
  }, [count]);

  const hasImage = count > 0;
  // Şerit taşınca dikey tekerlek yatay kaydırır (fareyle de bütün görsellere ulaşılır).
  useEffect(() => {
    const el = lane.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [hasImage]);

  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 px-2 pt-2 pb-2">
      {images.length > 0 && (
        <div
          ref={lane}
          className="-mx-2 flex snap-x snap-proximity scroll-px-2 gap-2 overflow-x-auto overscroll-x-contain px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {images.map((a) => {
            const name = a.durum === "hazir" ? a.ek.name : a.ad;
            const order = readyItems.findIndex((h) => h.key === a.key);
            return (
              <div
                key={a.key}
                className="animate-fade-in relative shrink-0 snap-start"
                title={name}
              >
                {a.durum === "hazir" ? (
                  <button
                    type="button"
                    aria-label={`${name} — ${texts.sohbet.sonuc.buyut}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(order);
                    }}
                    className="bg-muted/60 group/ek focus-visible:ring-brand/40 block cursor-zoom-in overflow-hidden rounded-xl border outline-none focus-visible:ring-2"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- yerel dosya */}
                    <img
                      src={attachmentUrl(a.ek.path)}
                      alt={name}
                      draggable={false}
                      className="block h-36 w-auto max-w-[min(20rem,70vw)] min-w-16 object-contain transition-transform duration-(--sure-yuzey) ease-out group-hover/ek:scale-[1.02] motion-reduce:transition-none mobil:h-30"
                    />
                  </button>
                ) : (
                  <div
                    role="status"
                    aria-label={chatExtraText.loading(name)}
                    className="bg-muted size-36 animate-pulse rounded-xl border mobil:size-30"
                  />
                )}
                <button
                  type="button"
                  aria-label={chatExtraText.removeName(name)}
                  title={chatExtraText.remove}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(a.key);
                  }}
                  className={cn(
                    removeButton,
                    "absolute top-2 right-2 size-7 rounded-full bg-black/60 text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/80 mobil:size-8",
                  )}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map((a) => {
            const name = a.durum === "hazir" ? a.ek.name : a.ad;
            return (
              <span
                key={a.key}
                className={cn(
                  "bg-background inline-flex h-9 max-w-60 items-center gap-2 rounded-lg border pr-1 pl-2.5 text-xs",
                  a.durum === "hata" && "text-status-error",
                  a.durum === "yukleniyor" && "text-shimmer",
                )}
                title={a.durum === "hata" ? a.hata : name}
              >
                <FileText className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{a.durum === "hata" ? `${name}: ${a.hata}` : name}</span>
                <button
                  type="button"
                  aria-label={chatExtraText.remove}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(a.key);
                  }}
                  className="hover:bg-muted inline-flex size-6 items-center justify-center rounded-lg"
                >
                  <X className="size-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
      {open !== null && readyItems[open] && (
        <ImageMagnifier
          gorseller={readyItems}
          sira={open}
          onOrder={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** Direktör balonundaki ekler. */
export function MessageAttachments({ items }: { items: ChatAttachment[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex max-w-[min(80%,56ch)] flex-wrap justify-end gap-2">
      {items.map((a) =>
        isImage(a.mime) ? (
          <a key={a.path} href={attachmentUrl(a.path)} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={attachmentUrl(a.path)}
              alt={a.name}
              className="max-h-48 max-w-64 rounded-xl border object-cover"
            />
          </a>
        ) : (
          <a
            key={a.path}
            href={attachmentUrl(a.path)}
            className="bg-card hover:bg-muted/60 transition-soft inline-flex h-12 max-w-64 items-center gap-2.5 rounded-xl border px-3 transition-colors"
          >
            <span className="bg-muted inline-flex size-7 shrink-0 items-center justify-center rounded-lg">
              <FileText className="size-4" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col text-left">
              <span className="truncate text-[13px] font-medium">{a.name}</span>
              <span className="text-subtle-foreground text-[11px]">{size(a.size)}</span>
            </span>
          </a>
        ),
      )}
    </div>
  );
}
