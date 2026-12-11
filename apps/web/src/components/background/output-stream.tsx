"use client";
// "Arkada ne var" penceresinin sağ paneli: seçili işin canlı çıktısı (2026-12-03). Kaynak nazik
// günlüğü ya da çalışanın arka plan komutunun çıktı dosyası; /api/background/output SSE ile akar (yalnız
// pencere açıkken ve iş seçiliyken). ANSI renkleri korunur, hata satırı hafif kırmızı zemin ve sol
// şeritle ayrılır. Kullanıcı yukarı kaydırınca otomatik kaydırma durur; "Sona git" yeni satır sayısını
// gösterir. Ekrana en çok SATIR_SINIRI satır çizilir (tamamı için Aç).
import { ArrowDown } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OutputSource } from "@/lib/background";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  type AnsiStatus,
  type AnsiPart,
  type AnsiColor,
  plainText,
  errorLine,
  parseLine,
  warningLine,
} from "./ansi";

const t = lazy(() => texts.background);
/** Ekranda tutulan en çok satır (eskiler düşer, "kırpıldı" notu çıkar). */
export const LINE_LIMIT = 4000;
/** Alttan bu kadar yakınsa "sonda" sayılır (px). */
const END_MARGIN = 24;

const COLOR: Record<AnsiColor, string> = {
  kirmizi: "text-terminal-hata",
  yesil: "text-terminal-bitti",
  sari: "text-terminal-onay",
  mavi: "text-terminal-arastiriyor",
  mor: "text-terminal-dusunuyor",
  camgobegi: "text-terminal-calisiyor",
  gri: "text-terminal-muted",
  beyaz: "text-terminal-fg",
};

export interface Line {
  no: number;
  pieces: AnsiPart[];
  tur?: "hata" | "uyari";
}

/** Çıktı birikimi (saf): ham parçaları satırlara böler, yarım satırı ve ANSI durumunu taşır. */
export class LineAccumulation {
  satirlar: Line[] = [];
  /** Düşen (kırpılan) satır sayısı. */
  dropped = 0;
  private half = "";
  private durum: AnsiStatus = {};
  private no = 0;
  constructor(private limit = LINE_LIMIT) {}

  add(text: string): number {
    const pieces = (this.half + text).split("\n");
    this.half = pieces.pop() ?? "";
    for (const raw of pieces) this.addLine(raw);
    const excess = this.satirlar.length - this.limit;
    if (excess > 0) {
      this.satirlar.splice(0, excess);
      this.dropped += excess;
    }
    return pieces.length;
  }

  /** Yarım kalan son satır (yeni satır gelmeden de görünsün). */
  get son(): Line | null {
    if (!this.half) return null;
    const { pieces } = parseLine(this.half, this.durum);
    return { no: this.no + 1, pieces };
  }

  private addLine(raw: string) {
    const { pieces, durum: status } = parseLine(raw, this.durum);
    this.durum = status;
    const d = plainText(pieces);
    this.satirlar.push({
      no: ++this.no,
      pieces,
      ...(errorLine(d)
        ? { tur: "hata" as const }
        : warningLine(d)
          ? { tur: "uyari" as const }
          : {}),
    });
  }
}

const LineView = memo(function LineView({ s }: { s: Line }) {
  return (
    <div
      className={cn(
        "flex min-w-0 border-l-2 border-transparent pr-4",
        s.tur === "hata" && "border-terminal-hata/70 bg-terminal-hata/[0.09]",
        s.tur === "uyari" && "bg-terminal-onay/[0.05]",
      )}
    >
      <span className="w-12 shrink-0 pr-3 text-right text-terminal-muted select-none">{s.no}</span>
      <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">
        {s.pieces.map((p, i) => (
          <span
            key={i}
            className={cn(
              p.renk && COLOR[p.renk],
              p.bold && "font-semibold",
              p.dim && "opacity-60",
            )}
          >
            {p.metin}
          </span>
        ))}
      </span>
    </div>
  );
});

export const sourceQuery = (k: OutputSource) =>
  k.tur === "log"
    ? `log=${encodeURIComponent(k.ad)}`
    : `role=${encodeURIComponent(k.rol)}&id=${encodeURIComponent(k.id)}`;

export function OutputFlow({
  kaynak: source,
  bos: empty,
  canli: live,
}: {
  kaynak: OutputSource | undefined;
  /** Kaynak yokken ya da çıktı gelmeden yazılan not. */
  bos: string;
  /** İş sürüyor: durum çubuğunda "Canlı". */
  canli: boolean;
}) {
  const sliding = useRef<HTMLDivElement>(null);
  // Bileşen kaynak başına yeniden kurulur (key); birikim efektte, görünüm durumda tutulur.
  const [view, setView] = useState<{ satirlar: Line[]; son: Line | null; dropped: number }>({
    satirlar: [],
    son: null,
    dropped: 0,
  });
  const [status, setStatus] = useState<"bekliyor" | "akiyor" | "yok">("bekliyor");
  const [cut, setTruncated] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const [newValue, setNew] = useState(0);
  const atEndRef = useRef(true);
  const key = source ? sourceQuery(source) : "";

  useEffect(() => {
    if (!key) return;
    const accumulation = new LineAccumulation();
    const es = new EventSource(`/api/background/output?${key}`);
    let pending = "";
    let frame = 0;
    const clear = () => {
      frame = 0;
      const n = accumulation.add(pending);
      pending = "";
      if (!atEndRef.current && n) setNew((y) => y + n);
      setView({
        satirlar: [...accumulation.satirlar],
        son: accumulation.son,
        dropped: accumulation.dropped,
      });
    };
    const add = (text: string) => {
      pending += text;
      if (!frame) frame = requestAnimationFrame(clear);
    };
    es.addEventListener("bas", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { text: string; truncated?: boolean };
      setTruncated(!!d.truncated);
      setStatus("akiyor");
      add(d.text);
    });
    es.addEventListener("ek", (e) =>
      add((JSON.parse((e as MessageEvent).data) as { text: string }).text),
    );
    es.addEventListener("yok", () => {
      setStatus("yok");
      es.close();
    });
    return () => {
      cancelAnimationFrame(frame);
      es.close();
    };
  }, [key]);

  // Sondaysa yeni satırla birlikte aşağı kayar.
  useLayoutEffect(() => {
    const el = sliding.current;
    if (el && atEndRef.current) el.scrollTop = el.scrollHeight;
  }, [view]);

  const scrolling = useCallback(() => {
    const el = sliding.current;
    if (!el) return;
    const s = el.scrollHeight - el.scrollTop - el.clientHeight < END_MARGIN;
    if (s !== atEndRef.current) {
      atEndRef.current = s;
      setAtEnd(s);
      if (s) setNew(0);
    }
  }, []);

  const goToEnd = () => {
    const el = sliding.current;
    if (!el) return;
    atEndRef.current = true;
    setAtEnd(true);
    setNew(0);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const b = view;
  const last = b.son;
  const total = b.satirlar.length + (last ? 1 : 0);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={sliding}
        onScroll={scrolling}
        data-arkada-cikti={status}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 font-(family-name:--font-geist-mono) text-[12px] leading-[19px] text-terminal-fg/90"
      >
        {(cut || b.dropped > 0) && <div className="pb-1 pl-12 text-terminal-muted">{t.kesik}</div>}
        {total === 0 ? (
          <div className="px-4 py-2 font-sans text-[13px] text-terminal-muted">
            {status === "yok" ? t.noOutput : empty}
          </div>
        ) : (
          <>
            {b.satirlar.map((s) => (
              <LineView key={s.no} s={s} />
            ))}
            {last && <LineView s={last} />}
          </>
        )}
      </div>
      {!atEnd && (
        <button
          type="button"
          onClick={goToEnd}
          data-sona-git
          className="basilir animate-buyu absolute right-4 bottom-12 flex h-8 items-center gap-2 rounded-full bg-terminal-raised px-3 text-[12px] text-terminal-fg shadow-[0_6px_16px_rgb(0_0_0/0.4)] ring-1 ring-white/[0.08] transition-colors duration-(--sure-hizli) hover:bg-white/[0.12]"
        >
          <ArrowDown className="size-3.5" strokeWidth={2} />
          {newValue > 0 ? t.newLine(newValue) : t.goToEnd}
        </button>
      )}
      <div className="flex h-9 shrink-0 items-center gap-3 border-t border-white/[0.06] px-4 text-[12px] text-terminal-muted tabular-nums">
        {live && status === "akiyor" && (
          <span className="flex items-center gap-2 text-terminal-soft">
            <span className="size-1.5 rounded-full bg-terminal-bitti motion-safe:animate-pulse" />
            {t.canli}
          </span>
        )}
        {total > 0 && <span>{t.satir(b.dropped + total)}</span>}
        {!atEnd && <span className="ml-auto">{t.scrollStopped}</span>}
      </div>
    </div>
  );
}
