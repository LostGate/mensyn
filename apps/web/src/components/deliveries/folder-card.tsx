"use client";

// Çok dosyalı teslim klasörü (ızgara kartı ve liste satırı) ile önizleme panelindeki arşiv/kopya
// durum şeridi. Klasöre tıklamak onu açar (içindeki dosyalar listelenir).
import { ArchiveRestore, Folder, Pin, PinOff } from "lucide-react";
import type { Delivery } from "@/lib/deliveries";
import { lazy } from "@/lib/language";
import { dateTime } from "@/lib/format";
import { deliveryExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { size } from "../file-list";
import { accentClass } from "../status";
import { Thumbnail } from "./thumbnail";
import type { Item } from "./delivery-layout";

export const archiveText = lazy(() => deliveryExtraText.arsiv);

type FolderItem = Extract<Item, { tur: "klasor" }>;

function Mosaic({ files }: { files: Delivery[] }) {
  const first = files.slice(0, 4);
  return (
    <div
      className={cn(
        "bg-border grid size-full gap-px",
        first.length >= 3 ? "grid-cols-2 grid-rows-2" : "grid-cols-2 grid-rows-1",
      )}
    >
      {first.map((f, i) => (
        <div
          key={`${f.project}:${f.path}`}
          className={cn(
            "relative min-h-0 overflow-hidden",
            first.length === 3 && i === 0 && "row-span-2",
          )}
        >
          <Thumbnail file={f} compact />
        </div>
      ))}
    </div>
  );
}

export function FolderCard({
  oge: item,
  selected,
  zaman: time,
  onOpen,
}: {
  oge: FolderItem;
  selected: boolean;
  zaman: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-dosya={item.anahtar}
      onClick={onOpen}
      aria-current={selected ? "true" : undefined}
      title={`${item.projectName} / ${item.klasor}`}
      className={cn(
        "group focus-visible:ring-ring/50 flex w-full flex-col gap-2 rounded-xl p-2 text-left transition-[background-color,scale] duration-(--sure-hizli) ease-out outline-none focus-visible:ring-2 active:scale-[0.99]",
        selected ? "bg-muted" : "hover:bg-muted/50",
      )}
    >
      <div
        className={cn(
          "bg-card relative aspect-[4/3] w-full overflow-hidden rounded-lg border transition-[border-color,box-shadow] duration-(--sure-hizli)",
          selected ? "border-ring ring-ring/25 ring-2" : "group-hover:border-border-strong",
        )}
      >
        <Mosaic files={item.files} />
        <span className="bg-card/95 text-foreground absolute right-2 bottom-2 inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-[11px] font-medium tabular-nums shadow-sm">
          <Folder className="size-3" aria-hidden />
          {item.files.length}
        </span>
      </div>
      <span className="flex w-full min-w-0 flex-col px-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <Folder className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          <span className="truncate text-[13px] leading-5 font-medium">{item.klasor}</span>
        </span>
        <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs leading-4">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              accentClass(item.accentColor ?? "blue"),
            )}
            aria-hidden
          />
          <span className="truncate">
            {item.projectName} · {archiveText.dosyaSayisi(item.files.length)}
          </span>
          <span className="ml-auto shrink-0 tabular-nums">{time}</span>
        </span>
      </span>
    </button>
  );
}

export function FolderLine({
  oge: item,
  selected,
  onOpen,
}: {
  oge: FolderItem;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-dosya={item.anahtar}
      onClick={onOpen}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "grid w-full grid-cols-[minmax(0,1fr)_150px_80px_80px_110px_28px] items-center gap-3 px-4 py-2 text-left text-[13px] transition-colors mobil:grid-cols-[minmax(0,1fr)_auto]",
        selected ? "bg-sidebar-active" : "hover:bg-muted/50",
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Folder className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <span className="truncate">{item.klasor}</span>
        <span className="text-subtle-foreground shrink-0 text-xs tabular-nums">
          {item.files.length}
        </span>
      </span>
      <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs mobil:hidden">
        <span
          className={cn("size-1.5 shrink-0 rounded-full", accentClass(item.accentColor ?? "blue"))}
          aria-hidden
        />
        <span className="truncate">{item.projectName}</span>
      </span>
      <span className="text-subtle-foreground text-xs mobil:hidden">{archiveText.klasor}</span>
      <span className="text-subtle-foreground text-right text-xs tabular-nums mobil:hidden">
        {size(item.size)}
      </span>
      <span className="text-subtle-foreground text-right text-xs tabular-nums">
        {dateTime(item.modifiedAt)}
      </span>
      <span className="mobil:hidden" aria-hidden />
    </button>
  );
}

const statusButton =
  "text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors [&>svg]:size-3.5";

/** Önizleme başlığının altındaki ince şerit: arşiv durumu, Sakla / Geri getir, kopyalar. */
export function FileState({
  inArchive,
  archivedAt,
  stored,
  daysLeft,
  copies,
  onKeep,
  onRestore,
}: {
  inArchive: boolean;
  archivedAt?: string | undefined;
  stored: boolean;
  daysLeft: number;
  copies: Delivery[];
  onKeep: () => void;
  onRestore: () => void;
}) {
  return (
    <div className="text-subtle-foreground flex min-h-9 shrink-0 items-center gap-2 border-b py-1 pr-2 pl-4 text-xs">
      <span className="min-w-0 flex-1 truncate">
        {inArchive
          ? archivedAt
            ? archiveText.arsivlendi(dateTime(archivedAt))
            : archiveText.inArchive
          : stored
            ? archiveText.immovable
            : archiveText.archiveRemaining(daysLeft)}
        {copies.length > 0 && (
          <span title={copies.map((k) => `${k.projectName} / ${k.path}`).join("\n")}>
            {" · "}
            {archiveText.copy(copies.length)}: {copies.map((k) => k.path).join(", ")}
          </span>
        )}
      </span>
      {inArchive ? (
        <button type="button" onClick={onRestore} className={cn(statusButton, "text-foreground")}>
          <ArchiveRestore aria-hidden />
          {archiveText.restore}
        </button>
      ) : (
        <button
          type="button"
          onClick={onKeep}
          aria-pressed={stored}
          title={archiveText.keepHint}
          className={cn(statusButton, stored && "text-foreground")}
        >
          {stored ? <PinOff aria-hidden /> : <Pin aria-hidden />}
          {stored ? archiveText.hiding : archiveText.sakla}
        </button>
      )}
    </div>
  );
}
