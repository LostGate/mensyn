"use client";

// Izgara küçük resmi: görsel, PDF (ilk sayfa) ve video (bir kare + süre) sunucuda üretilip diskte
// önbelleğe alınan küçük WebP'den gelir (tam boy dosya yalnız önizleme açılınca yüklenir); sunucu
// üretemezse eski yol (tam görsel, pdf.js, <video>) devreye girer. Metin/kod/tablo yalnız ilk 4 KB'ıyla.
// Önizlemesi çıkmayan türler tür ikonu ve uzantıyla. Görünür alana girmeden hiçbir şey yüklenmez.
import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Delivery } from "@/lib/deliveries";
import { previewType } from "@/lib/delivery-view";
import { cn } from "@/lib/utils";
import { fileUrl, useText } from "./previewers";
import { SummaryLayer } from "./summary-preview";
import { summaryType } from "./summary-preview-helper";
import { pdfThumbnail } from "./pdf-thumb";
import { typeIcon, extension } from "./type-icon";

function useVisible<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (e) => {
        if (e.some((x) => x.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  return [ref, visible];
}

/** Sunucu küçük resmi; URL içerik sürümünü taşır, tarayıcı önbelleği kalıcı tutar. */
export function smallUrl(f: Delivery, width = 480): string {
  const path = f.path.split("/").map(encodeURIComponent).join("/");
  const v = encodeURIComponent(`${f.modifiedAt}-${f.size}`);
  return `/api/deliveries/thumb/${encodeURIComponent(f.project)}/${path}?w=${width}&v=${v}`;
}

function TextSmall({ file }: { file: Delivery }) {
  const text = useText(`${fileUrl(file)}&first=4096`);
  if (text === null) return null;
  const lines = text.replace(/\r\n/g, "\n").split("\n").slice(0, 16).join("\n");
  return (
    <div className="bg-card animate-in fade-in absolute inset-0 overflow-hidden px-3 py-2.5 duration-(--sure-orta)">
      <pre
        className={cn(
          "text-muted-foreground text-[7.5px] leading-[1.45] whitespace-pre-wrap",
          previewType(file.name) === "markdown" ? "font-serif text-[8px]" : "font-mono",
        )}
      >
        {lines}
      </pre>
    </div>
  );
}

function PdfSmall({ file, onReady }: { file: Delivery; onReady: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancel = false;
    void pdfThumbnail(file).then((s) => !cancel && setSrc(s));
    return () => {
      cancel = true;
    };
  }, [file]);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- bellekte çizilmiş sayfa
    <img src={src} alt="" onLoad={onReady} className="size-full object-cover object-top" />
  );
}

const duration = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function DurationBadge({ length }: { length: number | null }) {
  return (
    <span className="absolute bottom-2 left-2 inline-flex h-5 items-center gap-1 rounded-full bg-black/55 pr-2 pl-1.5 text-[11px] font-medium text-white tabular-nums">
      <Play className="size-2.5 fill-current" aria-hidden />
      {length !== null && duration(length)}
    </span>
  );
}

const videoFrames = new Map<string, Promise<{ src: string; sure: number | null } | null>>();
function videoFrame(url: string) {
  let p = videoFrames.get(url);
  if (!p) {
    p = fetch(url)
      .then(async (r) => {
        if (r.status !== 200) return null;
        const s = Number(r.headers.get("x-sure"));
        return {
          src: URL.createObjectURL(await r.blob()),
          sure: Number.isFinite(s) && s > 0 ? s : null,
        };
      })
      .catch(() => null);
    videoFrames.set(url, p);
  }
  return p;
}

function ServerVideoSmall({ file, onReady }: { file: Delivery; onReady: () => void }) {
  const [frame, setFrame] = useState<{ src: string; sure: number | null } | null | undefined>();
  useEffect(() => {
    let live = true;
    void videoFrame(smallUrl(file)).then((k) => live && setFrame(k));
    return () => {
      live = false;
    };
  }, [file]);
  if (frame === undefined) return null;
  if (frame === null) return <VideoSmall file={file} onReady={onReady} />;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- sunucuda üretilmiş kare */}
      <img src={frame.src} alt="" onLoad={onReady} className="size-full object-cover" />
      <DurationBadge length={frame.sure} />
    </>
  );
}

/** Sunucu küçük resmi; üretilemezse (204/hata) `yedek` çizilir. */
function ServerSmall({
  file,
  onReady,
  yedek: backup,
}: {
  file: Delivery;
  onReady: () => void;
  yedek: React.ReactNode;
}) {
  const [error, setError] = useState(false);
  if (error) return <>{backup}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- sunucuda üretilmiş küçük resim
    <img
      src={smallUrl(file)}
      alt=""
      decoding="async"
      onLoad={onReady}
      onError={() => setError(true)}
      className={cn("size-full object-cover", previewType(file.name) === "pdf" && "object-top")}
    />
  );
}

function VideoSmall({ file, onReady }: { file: Delivery; onReady: () => void }) {
  const [length, setLength] = useState<number | null>(null);
  return (
    <>
      <video
        src={fileUrl(file)}
        muted
        playsInline
        preload="metadata"
        tabIndex={-1}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setLength(Number.isFinite(v.duration) ? v.duration : null);
          // İlk kare çoğu zaman siyah; biraz ilerisi daha temsilî.
          v.currentTime = Math.min(1, (v.duration || 0) * 0.1);
        }}
        onSeeked={onReady}
        className="pointer-events-none size-full object-cover"
      />
      <DurationBadge length={length} />
    </>
  );
}

/** `kompakt`: klasör mozaiğinin küçük hücresi; yalnız görüntü, metin ve özet çizilmez. */
export function Thumbnail({ file, compact = false }: { file: Delivery; compact?: boolean }) {
  const [ref, visible] = useVisible<HTMLDivElement>();
  const [ready, setReady] = useState(false);
  const type = previewType(file.name);
  const { Icon, color } = typeIcon(file.name);
  const ext = extension(file.name);
  const withText = type === "markdown" || type === "metin" || type === "kod" || type === "tablo";
  const summary = summaryType(file.name);
  // docx/pptx/xlsx: önce gömülü küçük resim, yoksa özet; zip/ipynb: yalnız özet.
  const office = summary === "docx" || summary === "pptx" || summary === "xlsx";
  const withImage =
    type === "gorsel" ||
    type === "pdf" ||
    type === "video" ||
    (summary !== null && (office || !compact));
  const markReady = () => setReady(true);
  return (
    <div ref={ref} className="bg-muted/60 relative size-full overflow-hidden">
      {/* Tür ikonu: önizlemesi olmayan türde kalıcı, diğerlerinde önizleme gelene kadar. */}
      {!(withImage && ready) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
          <Icon
            className={cn(compact ? "size-5" : "size-7", color)}
            strokeWidth={1.25}
            aria-hidden
          />
          {ext && !compact && (
            <span className="text-subtle-foreground font-mono text-[11px] tracking-wide">
              {ext}
            </span>
          )}
        </div>
      )}
      {visible && withImage && (
        <div
          className={cn(
            "absolute inset-0 transition-opacity duration-(--sure-orta) ease-out",
            ready ? "opacity-100" : "opacity-0",
          )}
        >
          {type === "gorsel" && (
            <ServerSmall
              file={file}
              onReady={markReady}
              yedek={
                // eslint-disable-next-line @next/next/no-img-element -- yerel dosya
                <img
                  src={fileUrl(file)}
                  alt=""
                  decoding="async"
                  onLoad={markReady}
                  className="size-full object-cover"
                />
              }
            />
          )}
          {type === "pdf" && (
            <ServerSmall
              file={file}
              onReady={markReady}
              yedek={<PdfSmall file={file} onReady={markReady} />}
            />
          )}
          {type === "video" && <ServerVideoSmall file={file} onReady={markReady} />}
          {office && (
            <ServerSmall
              file={file}
              onReady={markReady}
              yedek={compact ? null : <SummaryLayer file={file} onReady={markReady} />}
            />
          )}
          {summary !== null && !office && !compact && (
            <SummaryLayer file={file} onReady={markReady} />
          )}
        </div>
      )}
      {visible && withText && !compact && <TextSmall file={file} />}
    </div>
  );
}
