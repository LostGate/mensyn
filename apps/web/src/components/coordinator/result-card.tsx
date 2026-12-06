"use client";

// İşin sonucu kartı (koordinatörün sonuc_goster aracı): kısa açıklama + çıktının kendisi. Görsel
// önizlenir ve tıklayınca büyür; video kartta oynar; PDF ilk sayfasıyla görünür (Aç / İndir); belge
// ve diğer dosyalar satır (Aç / İndir); site/önizleme bağlantı; kod işinde dal ve değişen dosyalar.
import type { ChatItem, ResultItem } from "@workspace/shared";
import { CircleCheck, Download, ExternalLink, GitBranch, ImageOff, Link2 } from "lucide-react";
import { useState } from "react";
import { clockTime } from "@/lib/format";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { kind } from "../file-list";
import { ImageMagnifier } from "../image-magnifier";
import { useSidePanel } from "../chat/side-panel-context";

const t = lazy(() => texts.sohbet.sonuc);
type ResultChatItem = Extract<ChatItem, { kind: "sonuc" }>;
type FileEntry = Extract<ResultItem, { kind: "dosya" }>;

/** Kartın dosya adresi: izinli kökler sunucuda yeniden denetlenir (/api/result/file). */
export function resultFileUrl(path: string, download = false): string {
  return `/api/result/file?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;
}

export function sizeText(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(b < 10 * 1024 * 1024 ? 1 : 0).replace(".", ",")} MB`;
}

const button =
  "text-muted-foreground hover:text-foreground hover:bg-muted basilir inline-flex h-8 shrink-0 items-center gap-2 rounded-lg px-3 text-[13px] font-medium mobil:h-10";

function FileActions({ d }: { d: FileEntry }) {
  const panel = useSidePanel();
  return (
    <span className="flex shrink-0 items-center gap-1">
      {panel ? (
        <button
          type="button"
          data-panelde-ac
          className={cn(button, "text-foreground border")}
          onClick={() =>
            panel.ac({
              tur: "dosya",
              baslik: d.name,
              url: resultFileUrl(d.path),
              downloadUrl: resultFileUrl(d.path, true),
              dosyaTuru: d.fileType,
              bilgi: sizeText(d.size),
            })
          }
        >
          {t.ac}
        </button>
      ) : (
        <a href={resultFileUrl(d.path)} target="_blank" rel="noopener noreferrer" className={button}>
          <ExternalLink className="size-3.5" aria-hidden />
          {t.ac}
        </a>
      )}
      <a href={resultFileUrl(d.path, true)} download={d.name} className={button}>
        <Download className="size-3.5" aria-hidden />
        {t.indir}
      </a>
    </span>
  );
}

function FileLine({ d }: { d: FileEntry }) {
  const { Icon, color } = kind(d.name);
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2">
      <Icon className={cn("size-5 shrink-0", color)} strokeWidth={1.5} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-foreground truncate text-[13px] leading-5 font-medium">{d.name}</span>
        <span className="text-muted-foreground text-[12px] leading-[18px] tabular-nums">
          {sizeText(d.size)}
        </span>
      </span>
      <FileActions d={d} />
    </div>
  );
}

function PdfPreview({ d }: { d: FileEntry }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border">
      {/* Görüntüleyicinin kaydırma çubuğu sağdan kırpılır (önizleme yalnız ilk sayfa). */}
      <div className="bg-muted/60 relative h-72 overflow-hidden mobil:h-56">
        <iframe
          src={`${resultFileUrl(d.path)}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
          title={d.name}
          loading="lazy"
          tabIndex={-1}
          className="pointer-events-none absolute inset-y-0 left-0 h-full w-[calc(100%+24px)] border-0"
        />
      </div>
      <div className="bg-card flex items-center gap-3 border-t px-3 py-2">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-foreground truncate text-[13px] leading-5 font-medium">{d.name}</span>
          <span className="text-muted-foreground text-[12px] leading-[18px] tabular-nums">
            PDF · {sizeText(d.size)}
          </span>
        </span>
        <FileActions d={d} />
      </div>
    </div>
  );
}

function Images({ gorseller: images }: { gorseller: FileEntry[] }) {
  const [open, setOpen] = useState<number | null>(null);
  // Yüklenemeyen görsel boş gri kutu kalmaz: adı ve "açılamadı" yazılır, büyütmeye girmez.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const viewable = images.filter((g) => !failed.has(g.path));
  const single = images.length === 1;
  return (
    <>
      <div className={cn("grid gap-2", single ? "grid-cols-1" : "grid-cols-2")}>
        {images.map((g, i) => {
          const tile = cn(
            "bg-muted/60 relative overflow-hidden rounded-xl border",
            single ? "max-h-80" : "aspect-[4/3]",
            // Tek sayıda görselde ilk görsel tam genişlik: ızgarada boş hücre kalmaz.
            !single && images.length % 2 === 1 && i === 0 && "col-span-2 aspect-[16/9]",
          );
          if (failed.has(g.path)) {
            return (
              <div
                key={g.path}
                data-gorsel-hata
                className={cn(tile, "flex flex-col items-center justify-center gap-1 px-3 text-center", single && "h-40")}
              >
                <ImageOff className="text-muted-foreground size-5" strokeWidth={1.5} aria-hidden />
                <span className="text-foreground max-w-full truncate text-[13px] leading-5 font-medium">
                  {g.name}
                </span>
                <span className="text-muted-foreground text-[12px] leading-[18px]">{t.acilamadi}</span>
              </div>
            );
          }
          return (
            <button
              key={g.path}
              type="button"
              onClick={() => setOpen(viewable.findIndex((v) => v.path === g.path))}
              aria-label={`${g.name} — ${t.buyut}`}
              className={cn(
                tile,
                "group/gorsel focus-visible:ring-brand/40 outline-none focus-visible:ring-2",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- yerel dosya */}
              <img
                src={resultFileUrl(g.path)}
                alt={g.name}
                loading="lazy"
                onError={() => setFailed((f) => new Set([...f, g.path]))}
                className={cn(
                  "transition-transform duration-(--sure-yuzey) ease-out group-hover/gorsel:scale-[1.02] motion-reduce:transition-none",
                  single ? "mx-auto max-h-80 w-auto object-contain" : "size-full object-cover",
                )}
              />
            </button>
          );
        })}
      </div>
      {open !== null && viewable.length > 0 && (
        <ImageMagnifier
          gorseller={viewable.map((g) => ({ ad: g.name, url: resultFileUrl(g.path) }))}
          sira={Math.min(open, viewable.length - 1)}
          onOrder={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function CodeSummary({ k }: { k: Extract<ResultItem, { kind: "kod" }> }) {
  const first = k.files.slice(0, 6);
  const remaining = k.files.length - first.length;
  return (
    <div className="flex flex-col gap-2 rounded-xl border px-3 py-3">
      <span className="flex min-w-0 items-center gap-2 text-[13px]">
        <GitBranch className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <code className="bg-muted text-foreground inline-block h-6 min-w-0 truncate rounded-md px-2 leading-6 font-(family-name:--font-geist-mono) text-[12px]">
          {k.branch}
        </code>
        {k.repo && <span className="text-muted-foreground shrink-0">{k.repo}</span>}
        <span className="text-muted-foreground ml-auto shrink-0 tabular-nums">
          {t.dosyaSayisi(k.files.length)}
        </span>
      </span>
      {first.length > 0 && (
        <ul className="text-foreground-soft flex flex-col gap-1 font-(family-name:--font-geist-mono) text-[12px] leading-[18px]">
          {first.map((d) => (
            <li key={d} className="truncate">
              {d}
            </li>
          ))}
          {remaining > 0 && <li className="text-muted-foreground font-sans">{t.dahaFazla(remaining)}</li>}
        </ul>
      )}
    </div>
  );
}

export function ResultCard({ oge: item }: { oge: ResultChatItem }) {
  const files = item.items.filter((o): o is FileEntry => o.kind === "dosya");
  const images = files.filter((d) => d.fileType === "gorsel");
  const videos = files.filter((d) => d.fileType === "video");
  const pdfs = files.filter((d) => d.fileType === "pdf");
  const others = files.filter((d) => d.fileType === "belge" || d.fileType === "diger");
  const connections = item.items.filter(
    (o): o is Extract<ResultItem, { kind: "baglanti" }> => o.kind === "baglanti",
  );
  const codes = item.items.filter(
    (o): o is Extract<ResultItem, { kind: "kod" }> => o.kind === "kod",
  );
  return (
    <article
      data-sonuc-karti={item.id}
      className="bg-card shadow-composer flex flex-col gap-3 rounded-2xl border p-4 font-sans mobil:p-3"
    >
      <header className="flex items-center gap-3">
        <span className="text-status-done inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklch,var(--status-done)_14%,transparent)]">
          <CircleCheck className="size-4" aria-hidden />
        </span>
        <h3 className="text-foreground min-w-0 flex-1 truncate text-[14px] leading-5 font-medium">
          {item.title}
        </h3>
        <span className="text-muted-foreground shrink-0 text-[12px] tabular-nums">
          {clockTime(item.at)}
        </span>
      </header>
      <p className="text-foreground-soft text-[14px] leading-5 text-pretty">{item.text}</p>
      {images.length > 0 && <Images gorseller={images} />}
      {videos.map((v) => (
        <div key={v.path} className="flex flex-col gap-2">
          <video
            src={resultFileUrl(v.path)}
            controls
            playsInline
            preload="metadata"
            className="max-h-96 w-full rounded-xl border bg-black"
          />
          <span className="flex items-center gap-2">
            <span className="text-muted-foreground min-w-0 flex-1 truncate text-[12px]">
              {v.name} · {sizeText(v.size)}
            </span>
            <a href={resultFileUrl(v.path, true)} download={v.name} className={button}>
              <Download className="size-3.5" aria-hidden />
              {t.indir}
            </a>
          </span>
        </div>
      ))}
      {pdfs.map((d) => (
        <PdfPreview key={d.path} d={d} />
      ))}
      {others.map((d) => (
        <FileLine key={d.path} d={d} />
      ))}
      {connections.map((b) => (
        <a
          key={b.url}
          href={b.url}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:bg-muted/60 hover:border-border-strong focus-visible:ring-brand/40 flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 transition-colors duration-(--sure-hizli) outline-none focus-visible:ring-2"
        >
          <Link2 className="text-brand size-5 shrink-0" strokeWidth={1.5} aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-foreground truncate text-[13px] leading-5 font-medium">
              {b.label}
            </span>
            <span className="text-muted-foreground truncate text-[12px] leading-[18px]">
              {b.url}
            </span>
          </span>
          <ExternalLink className="text-muted-foreground size-4 shrink-0" aria-hidden />
        </a>
      ))}
      {codes.map((k) => (
        <CodeSummary key={k.branch} k={k} />
      ))}
    </article>
  );
}
