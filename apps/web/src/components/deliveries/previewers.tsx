"use client";

// Teslim önizleyicileri: görsel (tekerlekle yakınlaştırma, sürükleyerek kaydırma), PDF (sayfa sayfa),
// video (oynatıcı), Markdown (işlenmiş), CSV/TSV (tablo), kod ve metin (satır numaralı, sade vurgulama). Metin içerikleri
// modül önbelleğinde tutulur; komşu dosyalar önceden yüklenebilir (onYukle).
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { percent } from "@/lib/language";
import type { Delivery } from "@/lib/deliveries";
import { deliveryText as t } from "@/lib/strings";
import { parseCsv, previewType } from "@/lib/delivery-view";
import { cn } from "@/lib/utils";
import { ChatMarkdown } from "../chat/markdown";
import { Model3B } from "./model-3d";
import { SummaryPreview } from "./summary-preview";
import { summaryType } from "./summary-preview-helper";
import { typeIcon } from "./type-icon";

export function fileUrl(f: Delivery, download = false): string {
  const path = f.path.split("/").map(encodeURIComponent).join("/");
  const q = download ? "?download=1" : `?v=${encodeURIComponent(f.modifiedAt)}`;
  return `/api/deliveries/file/${encodeURIComponent(f.project)}/${path}${q}`;
}

const textCache = new Map<string, Promise<string>>();
const TEXT_LIMIT = 400_000;

export function fetchText(url: string): Promise<string> {
  let p = textCache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.text() : ""))
      .then((s) => (s.length > TEXT_LIMIT ? s.slice(0, TEXT_LIMIT) : s))
      .catch(() => "");
    textCache.set(url, p);
    if (textCache.size > 80) textCache.delete(textCache.keys().next().value!);
  }
  return p;
}

/** Komşu dosyayı önceden yükler (görsel önbelleğe, metin modül önbelleğine). */
export function onLoad(f: Delivery): void {
  const type = previewType(f.name);
  if (type === "gorsel") {
    const img = new Image();
    img.decoding = "async";
    img.src = fileUrl(f);
  } else if (type !== "pdf" && type !== "yok" && type !== "model") void fetchText(fileUrl(f));
}

export function useText(url: string | null): string | null {
  const [state, setState] = useState<{ url: string; metin: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    void fetchText(url).then((text) => live && setState({ url, metin: text }));
    return () => {
      live = false;
    };
  }, [url]);
  return state && state.url === url ? state.metin : null;
}

export function Skeleton({ satir: line = 9 }: { satir?: number }) {
  return (
    <div className="flex flex-col gap-2.5 p-6" aria-label={t.loading}>
      {Array.from({ length: line }, (_, i) => (
        <div
          key={i}
          className="bg-muted animate-pulse rounded"
          style={{
            height: i === 0 ? 18 : 10,
            width: `${[62, 88, 74, 95, 58, 81, 69, 90, 50][i % 9]}%`,
          }}
        />
      ))}
    </div>
  );
}

function ImageViewer({ file }: { file: Delivery }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [loaded, setLoaded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  // Sunucuda çizilen görsel hidratasyondan önce yüklenmiş olabilir (onLoad kaçar).
  useEffect(() => {
    if (picture.current?.complete) setLoaded(true);
  }, []);
  const drag = useRef<{ x: number; y: number; kx: number; ky: number } | null>(null);
  const limit = (s: number) => Math.min(Math.max(s, 1), 8);
  const reset = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };
  const zoomIn = (newValue: number, cx = 0, cy = 0) => {
    const s = limit(newValue);
    // İmlecin altındaki nokta sabit kalsın.
    setPan((k) =>
      s === 1
        ? { x: 0, y: 0 }
        : { x: cx - ((cx - k.x) * s) / scale, y: cy - ((cy - k.y) * s) / scale },
    );
    setScale(s);
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left - r.width / 2;
      const cy = e.clientY - r.top - r.height / 2;
      setScale((o) => {
        const s = limit(o * Math.exp(-e.deltaY * 0.0015));
        setPan((k) =>
          s === 1 ? { x: 0, y: 0 } : { x: cx - ((cx - k.x) * s) / o, y: cy - ((cy - k.y) * s) / o },
        );
        return s;
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  return (
    <div className="relative size-full overflow-hidden">
      <div
        ref={box}
        className={cn(
          "flex size-full items-center justify-center p-6 select-none",
          scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
        )}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (scale > 1) reset();
          else zoomIn(2.5, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
        }}
        onPointerDown={(e) => {
          if (scale === 1) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, kx: pan.x, ky: pan.y };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const s = drag.current;
          if (s) setPan({ x: s.kx + e.clientX - s.x, y: s.ky + e.clientY - s.y });
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
      >
        {!loaded && <div className="bg-muted absolute inset-10 animate-pulse rounded-lg" />}
        {/* eslint-disable-next-line @next/next/no-img-element -- yerel dosya, optimizasyon gereksiz */}
        <img
          ref={picture}
          src={fileUrl(file)}
          alt={file.name}
          draggable={false}
          onLoad={() => setLoaded(true)}
          className={cn(
            "max-h-full max-w-full rounded-md object-contain shadow-sm duration-(--sure-hizli) ease-out",
            dragging ? "transition-opacity" : "transition-[opacity,transform]",
            loaded ? "opacity-100" : "opacity-0",
          )}
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}
        />
      </div>
      <div className="bg-card/90 border-border absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border px-1 py-1 shadow-sm">
        <ToolButton etiket={t.zoomOut} onClick={() => zoomIn(scale / 1.5)}>
          <Minus />
        </ToolButton>
        <button
          type="button"
          onClick={reset}
          className="text-muted-foreground hover:text-foreground w-12 text-center text-xs tabular-nums"
          title={t.fit}
        >
          {percent(Math.round(scale * 100))}
        </button>
        <ToolButton etiket={t.zoomIn} onClick={() => zoomIn(scale * 1.5)}>
          <Plus />
        </ToolButton>
        <ToolButton etiket={t.fit} onClick={reset}>
          <Maximize />
        </ToolButton>
      </div>
    </div>
  );
}

function ToolButton({
  etiket: label,
  onClick,
  disabled,
  children,
}: {
  etiket: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="text-muted-foreground hover:text-foreground hover:bg-muted flex size-7 items-center justify-center rounded-full transition-colors disabled:opacity-40 [&>svg]:size-3.5"
    >
      {children}
    </button>
  );
}

function PdfViewer({ file }: { file: Delivery }) {
  const [page, setPage] = useState(1);
  return (
    <div className="relative flex size-full flex-col">
      {/* İskelet arkada; PDF görüntüleyicisi yüklenince üstünü örter. */}
      <div className="absolute inset-0">
        <Skeleton satir={12} />
      </div>
      <iframe
        key={page}
        src={`${fileUrl(file)}#page=${page}&view=FitH&toolbar=0&navpanes=0`}
        title={file.name}
        className="relative min-h-0 w-full flex-1 border-0"
      />
      <div className="bg-card/90 border-border absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border px-1 py-1 shadow-sm">
        <ToolButton
          etiket={t.previousPage}
          onClick={() => setPage((s) => Math.max(1, s - 1))}
          disabled={page === 1}
        >
          <ChevronLeft />
        </ToolButton>
        <span className="text-muted-foreground w-16 text-center text-xs tabular-nums">
          {t.sayfa(page)}
        </span>
        <ToolButton etiket={t.nextPage} onClick={() => setPage((s) => s + 1)}>
          <ChevronRight />
        </ToolButton>
      </div>
    </div>
  );
}

function TableViewer({ metin: text }: { metin: string }) {
  const lines = parseCsv(text).filter((r) => r.some((c) => c !== ""));
  const [start, ...body] = lines;
  const shown = body.slice(0, 1000);
  if (!start) return <p className="text-subtle-foreground p-6 text-sm">{t.emptyFile}</p>;
  return (
    <div className="size-full overflow-auto">
      <table className="min-w-full border-separate border-spacing-0 text-[13px]">
        <thead className="sticky top-0 z-10">
          <tr>
            <th className="bg-muted text-subtle-foreground sticky left-0 border-b px-2 py-1.5 text-right font-normal tabular-nums" />
            {start.map((h, i) => (
              <th
                key={i}
                className="bg-muted border-b px-3 py-1.5 text-left font-medium whitespace-nowrap"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i} className="hover:bg-muted/40">
              <td className="bg-card text-subtle-foreground sticky left-0 border-b px-2 py-1 text-right tabular-nums">
                {i + 1}
              </td>
              {start.map((_, j) => (
                <td
                  key={j}
                  className={cn(
                    "border-b px-3 py-1 whitespace-nowrap",
                    /^-?[\d.,]+%?$/.test(r[j] ?? "") && "text-right tabular-nums",
                  )}
                >
                  {r[j] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > shown.length && (
        <p className="text-subtle-foreground px-4 py-3 text-xs">{t.lineLimit(body.length)}</p>
      )}
    </div>
  );
}

const KEY =
  /\b(import|export|from|const|let|var|function|return|if|else|for|while|class|new|async|await|def|type|interface|public|private|static|void|int|float|bool|true|false|null|None|True|False|include|define)\b/g;

/** Satırı sade bir şekilde parçalara böler: yorum, metin, sayı, anahtar sözcük. */
function highlight(line: string): React.ReactNode[] {
  const comment = line.match(/^(.*?)(\/\/.*|#(?!include|define).*|--\s.*)$/);
  const body = comment ? comment[1]! : line;
  const pieces: React.ReactNode[] = [];
  const re = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`|\b\d+(?:\.\d+)?\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  const words = (s: string) =>
    s.split(KEY).map((p, i) =>
      i % 2 === 1 ? (
        <span key={`a${k++}`} className="text-accent-purple">
          {p}
        </span>
      ) : (
        p
      ),
    );
  while ((m = re.exec(body))) {
    pieces.push(...words(body.slice(last, m.index)));
    pieces.push(
      <span
        key={`m${k++}`}
        className={/^\d/.test(m[0]) ? "text-accent-amber" : "text-accent-green"}
      >
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  pieces.push(...words(body.slice(last)));
  if (comment)
    pieces.push(
      <span key="y" className="text-subtle-foreground italic">
        {comment[2]}
      </span>,
    );
  return pieces;
}

function CodeViewer({ metin: text, emphasis }: { metin: string; emphasis: boolean }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").slice(0, 5000);
  return (
    <div className="size-full overflow-auto">
      <pre className="min-w-full py-3 font-mono text-[13px] leading-[1.6]">
        {lines.map((s, i) => (
          <div key={i} className="hover:bg-muted/40 flex">
            <span className="text-subtle-foreground w-12 shrink-0 pr-4 text-right tabular-nums select-none">
              {i + 1}
            </span>
            <code className="pr-6 whitespace-pre-wrap">{emphasis ? highlight(s) : s || " "}</code>
          </div>
        ))}
      </pre>
    </div>
  );
}

function TextBased({ file }: { file: Delivery }) {
  const type = previewType(file.name);
  const text = useText(fileUrl(file));
  if (text === null) return <Skeleton />;
  if (type === "markdown")
    return (
      <div className="size-full overflow-y-auto px-8 py-7">
        <div className="mx-auto max-w-[72ch] font-serif text-[16px] leading-relaxed">
          <ChatMarkdown text={text} />
        </div>
      </div>
    );
  if (type === "tablo") return <TableViewer metin={text} />;
  return <CodeViewer metin={text} emphasis={type === "kod"} />;
}

export function Previewer({ file, actions }: { file: Delivery; actions: React.ReactNode }) {
  const type = previewType(file.name);
  const { Icon, color } = typeIcon(file.name);
  if (type === "gorsel") return <ImageViewer file={file} />;
  if (type === "pdf") return <PdfViewer file={file} />;
  if (type === "video")
    return (
      <div className="flex size-full items-center justify-center bg-black">
        <video
          src={fileUrl(file)}
          controls
          playsInline
          preload="metadata"
          className="max-h-full max-w-full"
        />
      </div>
    );
  if (type === "model") return <Model3B url={fileUrl(file)} ad={file.name} />;
  if (type === "yok") {
    const empty = (
      <div className="flex size-full flex-col items-center justify-center gap-4 p-8 text-center">
        <Icon className={cn("size-14", color)} strokeWidth={1.25} aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">{file.name}</p>
          <p className="text-muted-foreground max-w-xs text-xs">{t.noPreview}</p>
        </div>
        <div className="flex gap-2">{actions}</div>
      </div>
    );
    if (summaryType(file.name) === null) return empty;
    return <SummaryPreview file={file} actions={actions} yedek={empty} skeleton={<Skeleton />} />;
  }
  return <TextBased file={file} />;
}
