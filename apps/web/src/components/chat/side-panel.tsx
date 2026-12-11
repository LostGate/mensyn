"use client";

// Yan panel (galeri 07/08/09): uzun çıktı ve dosya sohbete dökülmez, sohbet sütununun yanında
// açılır. Masaüstünde sütunun sağındaki alanı kaplar; yanında yer yoksa (telefon, dar pencere)
// tam ekran açılır. Esc ya da kapat düğmesiyle kapanır; odak açan düğmeye döner.
import { Check, Copy, Download, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { chatExtraText } from "@/lib/strings-extra";
import { languageName, coloredCode } from "./code-block";
import { ChatMarkdown, TableView } from "./markdown";
import { SidePanelContext, type PanelContent, type SidePanelAudit } from "./side-panel-context";
import { chatSerif } from "./font";

const EXIT_MS = 180;
/** Sütunun yanında en az bu kadar yer yoksa panel tam ekran açılır. */
const MIN_WIDTH = 360;
const TEXT_LIMIT = 400_000;

type Box = { upper: number; sol: number; phone: boolean };

function computeBox(column: HTMLElement | null): Box {
  const r = column?.getBoundingClientRect();
  if (!r || window.innerWidth - r.right - 20 < MIN_WIDTH) return { upper: 0, sol: 0, phone: true };
  return { upper: Math.round(r.top), sol: Math.round(r.right + 8), phone: false };
}

function NumberedCode({ kod: code }: { kod: string }) {
  const line = code.split("\n").length;
  const numbers = useMemo(() => Array.from({ length: line }, (_, i) => i + 1).join("\n"), [line]);
  const colored = useMemo(() => coloredCode(code), [code]);
  return (
    <div className="s-panel-kod">
      <span className="s-no" aria-hidden>
        {numbers}
      </span>
      <pre>{colored}</pre>
    </div>
  );
}

/** Basit CSV: virgül ya da noktalı virgül, çift tırnaklı alanlar. */
export function csvLines(text: string): string[][] {
  const divider = (text.split("\n")[0] ?? "").includes(";") ? ";" : ",";
  return text
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .slice(0, 2000)
    .map((s) => {
      const cell: string[] = [];
      let c = "";
      let quote = false;
      for (let i = 0; i < s.length; i++) {
        const k = s[i]!;
        if (k === '"') {
          if (quote && s[i + 1] === '"') {
            c += '"';
            i++;
          } else quote = !quote;
        } else if (k === divider && !quote) {
          cell.push(c.trim());
          c = "";
        } else c += k;
      }
      cell.push(c.trim());
      return cell;
    });
}

type Loading = { durum: "yukleniyor" } | { durum: "hata" } | { durum: "hazir"; metin: string };

function useFileText(url: string | null): Loading {
  const [d, setD] = useState<{ url: string | null; y: Loading }>({
    url,
    y: { durum: "yukleniyor" },
  });
  if (d.url !== url) setD({ url, y: { durum: "yukleniyor" } });
  useEffect(() => {
    if (!url) return;
    const cancel = new AbortController();
    fetch(url, { signal: cancel.signal })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => setD({ url, y: { durum: "hazir", metin: text.slice(0, TEXT_LIMIT) } }))
      .catch(() => {
        if (!cancel.signal.aborted) setD({ url, y: { durum: "hata" } });
      });
    return () => cancel.abort();
  }, [url]);
  return d.y;
}

const extension = (name: string) => name.toLowerCase().split(".").pop() ?? "";
const TEXT_EXTENSIONS = new Set([
  "md",
  "txt",
  "csv",
  "json",
  "log",
  "yml",
  "yaml",
  "ts",
  "tsx",
  "js",
  "py",
]);

function Status({ children }: { children: ReactNode }) {
  return (
    <div className="text-muted-foreground flex h-full items-center justify-center p-6 text-center text-[14px]">
      {children}
    </div>
  );
}

function Body({
  icerik: content,
  sekme: tab,
  metin: text,
}: {
  icerik: PanelContent;
  sekme: "onizleme" | "kaynak";
  metin: Loading;
}) {
  if (content.tur === "kod") return <NumberedCode kod={content.kod} />;
  if (content.tur === "metin") return <NumberedCode kod={content.metin} />;
  if (content.tur === "tablo")
    return (
      <div className="p-6 mobil:p-4">
        <TableView satirlar={content.satirlar} alignment={content.alignment} panelButton={false} />
      </div>
    );
  if (content.dosyaTuru === "gorsel")
    return (
      <div className="flex min-h-full items-center justify-center p-6 mobil:p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- yerel dosya */}
        <img src={content.url} alt={content.baslik} className="max-h-full max-w-full rounded-lg" />
      </div>
    );
  if (content.dosyaTuru === "video")
    return (
      <div className="flex min-h-full items-center justify-center bg-black">
        <video src={content.url} controls playsInline className="max-h-full w-full" />
      </div>
    );
  if (content.dosyaTuru === "pdf")
    return <iframe src={content.url} title={content.baslik} className="size-full border-0" />;
  const u = extension(content.baslik);
  if (!TEXT_EXTENSIONS.has(u)) return <Status>{chatExtraText.noPanelType}</Status>;
  if (text.durum === "yukleniyor") return <Status>{chatExtraText.loadingPanel}</Status>;
  if (text.durum === "hata") return <Status>{chatExtraText.readFailed}</Status>;
  if (!text.metin.trim()) return <Status>{chatExtraText.fileEmpty}</Status>;
  if (tab === "onizleme" && u === "md")
    return (
      <div className="mx-auto max-w-[44rem] p-6 mobil:p-4">
        <ChatMarkdown text={text.metin} />
      </div>
    );
  if (tab === "onizleme" && u === "csv")
    return (
      <div className="p-6 mobil:p-4">
        <TableView satirlar={csvLines(text.metin)} alignment={[]} panelButton={false} />
      </div>
    );
  return <NumberedCode kod={text.metin} />;
}

function toCopy(content: PanelContent, text: Loading): string | null {
  if (content.tur === "kod") return content.kod;
  if (content.tur === "metin") return content.metin;
  if (content.tur === "tablo") return content.satirlar.map((r) => r.join("\t")).join("\n");
  return text.durum === "hazir" ? text.metin : null;
}

function info(content: PanelContent): string {
  if (content.tur === "kod") return chatExtraText.satir(content.kod.split("\n").length);
  if (content.tur === "metin") return chatExtraText.satir(content.metin.split("\n").length);
  if (content.tur === "tablo") return chatExtraText.satir(Math.max(0, content.satirlar.length - 1));
  return content.bilgi ?? "";
}

function Panel({
  icerik: content,
  box,
  closing,
  onClose,
}: {
  icerik: PanelContent;
  box: Box;
  closing: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"onizleme" | "kaynak">("onizleme");
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const textNeed =
    content.tur === "dosya" &&
    (content.dosyaTuru === "belge" || content.dosyaTuru === "diger") &&
    TEXT_EXTENSIONS.has(extension(content.baslik));
  const text = useFileText(textNeed ? content.url : null);
  const tabbed = textNeed && ["md", "csv"].includes(extension(content.baslik));
  const copy = toCopy(content, text);
  const footer = info(content);

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={content.baslik}
      tabIndex={-1}
      data-yan-panel={content.tur}
      data-telefon={box.phone}
      data-kapaniyor={closing}
      className={`sohbet-kok s-panel outline-none ${chatSerif.variable}`}
      style={box.phone ? undefined : { top: box.upper, left: box.sol, right: 12, bottom: 12 }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="s-panel-ust">
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate text-[14px] leading-5 font-medium">
            {content.tur === "kod" ? languageName(content.dil) : content.baslik}
          </span>
          {footer && (
            <span className="text-muted-foreground shrink-0 text-[12px] leading-4 tabular-nums">
              {footer}
            </span>
          )}
        </span>
        {tabbed && (
          <span className="s-sekme" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "onizleme"}
              onClick={() => setTab("onizleme")}
            >
              {chatExtraText.onizleme}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "kaynak"}
              onClick={() => setTab("kaynak")}
            >
              {chatExtraText.kaynak}
            </button>
          </span>
        )}
        {copy !== null && (
          <button
            type="button"
            className="s-panel-dugme"
            aria-label={copied ? chatExtraText.copied : chatExtraText.copy}
            title={copied ? chatExtraText.copied : chatExtraText.copy}
            onClick={() => {
              navigator.clipboard
                .writeText(copy)
                .then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                })
                .catch(() => {});
            }}
          >
            {copied ? (
              <Check className="size-4" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
          </button>
        )}
        {content.tur === "dosya" && (
          <a
            className="s-panel-dugme"
            href={content.downloadUrl}
            download={content.baslik}
            aria-label={chatExtraText.indir}
            title={chatExtraText.indir}
          >
            <Download className="size-4" aria-hidden />
          </a>
        )}
        <button
          type="button"
          className="s-panel-dugme"
          onClick={onClose}
          aria-label={chatExtraText.closePanel}
          title={chatExtraText.closeEsc}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="s-panel-govde">
        <Body icerik={content} sekme={tab} metin={text} />
      </div>
    </div>
  );
}

/** Sohbet sütununu sarar; `sutunRef` panelin yanına açılacağı sütundur. */
export function SidePanelProvider({
  columnRef,
  children,
}: {
  columnRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const [content, setContent] = useState<PanelContent | null>(null);
  const [closing, setClosing] = useState(false);
  const [box, setBox] = useState<Box>({ upper: 0, sol: 0, phone: true });
  const opener = useRef<HTMLElement | null>(null);
  const time = useRef<number | undefined>(undefined);

  const close = useCallback(() => {
    setClosing(true);
    window.clearTimeout(time.current);
    time.current = window.setTimeout(() => {
      setContent(null);
      setClosing(false);
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
    }, EXIT_MS);
  }, []);

  const openUp = useCallback(
    (newValue: PanelContent) => {
      window.clearTimeout(time.current);
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setBox(computeBox(columnRef.current));
      setClosing(false);
      setContent(newValue);
    },
    [columnRef],
  );

  // Sütun ya da pencere boyutu değişince panel yerini günceller.
  useLayoutEffect(() => {
    if (!content) return;
    const el = columnRef.current;
    const update = () => setBox(computeBox(el));
    const ro = new ResizeObserver(update);
    if (el) ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [content, columnRef]);

  useEffect(() => () => window.clearTimeout(time.current), []);

  const audit = useMemo<SidePanelAudit>(
    () => ({ ac: openUp, kapat: close, acik: content !== null }),
    [openUp, close, content],
  );

  return (
    <SidePanelContext.Provider value={audit}>
      {children}
      {content &&
        createPortal(
          <Panel
            key={content.tur + content.baslik}
            icerik={content}
            box={box}
            closing={closing}
            onClose={close}
          />,
          document.body,
        )}
    </SidePanelContext.Provider>
  );
}
