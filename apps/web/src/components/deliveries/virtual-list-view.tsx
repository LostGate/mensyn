"use client";

// Sanallaştırılmış teslim listesi: yalnız görünür satırlar (artı tampon) çizilir. Satır yükseklikleri
// ilk çizilen satırdan ölçülür (kart genişliği değişince yeniden). Liste kendi kaydırıcısını açmaz;
// sayfanın kaydırıcısıyla (en yakın kaydırılabilir üst öğe) birlikte kayar. Yapışkan tarih başlığı
// `yapisUst` px aşağıda (sayfanın yapışkan filtre şeridinin altında) durur, bir sonraki başlık gelince
// yukarı itilir.
import {
  type ReactNode,
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import {
  type VirtualGroup,
  type VirtualLine,
  visibleInterval,
  itemLine,
  setupLines,
  columnCount,
  stickyHeader,
} from "./virtual-list";

const TITLE = 28;
const GROUP_INTERVAL = 20;
const ROW_GAP = 4;
/** Izgara kabın iki yanından 8 px taşar (kart iç boşluğu başlıkla hizalı kalsın diye). */
const OVERFLOW = 16;

/** Üst bileşenin seçili dosyayı görünür alana getirmesi için. */
export interface VirtualListCheck {
  scroll: (index: number) => void;
}

/** En yakın dikey kaydırılabilir üst öğe (yoksa belge). */
export function findScroller(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const vote = getComputedStyle(p).overflowY;
    if (vote === "auto" || vote === "scroll") return p;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

const titleClass = "text-muted-foreground flex items-center gap-2 text-xs font-medium";

export function VirtualList<T>({
  gruplar: groups,
  gorunum: view,
  etiket: label,
  anahtar: key,
  kart: card,
  satir: line,
  check,
  alt: sub,
  stickyTop = 0,
}: {
  gruplar: VirtualGroup<T>[];
  gorunum: "izgara" | "liste";
  etiket: (group: string) => string;
  anahtar: (f: T) => string;
  kart: (f: T) => ReactNode;
  satir: (f: T) => ReactNode;
  check?: React.RefObject<VirtualListCheck | null>;
  alt?: ReactNode;
  /** Sayfanın üstünde yapışık duran şeridin yüksekliği; tarih başlığı onun altında durur. */
  stickyTop?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [item, setItem] = useState({ izgara: 240, liste: 37 });
  const [scrolling, setScroll] = useState(0);

  /** Kaydırıcının görünür üst kenarının liste koordinatındaki yeri (liste aşağıdaysa negatif). */
  const location = useCallback(() => {
    const el = container.current;
    const k = scroller.current;
    if (!el || !k) return 0;
    const upper = k === document.scrollingElement ? 0 : k.getBoundingClientRect().top;
    return upper - el.getBoundingClientRect().top;
  }, []);

  const grid = view === "izgara";
  const column = grid ? columnCount(size.width + OVERFLOW) : 1;
  const { satirlar: lines, toplam: total } = useMemo(
    () =>
      setupLines(groups, {
        sutun: column,
        oge: grid ? item.izgara : item.liste,
        baslik: TITLE,
        rowGap: grid ? ROW_GAP : 0,
        // Liste görünümünde grubun son satırı alt çerçeveyle 1 px uzun.
        groupInterval: grid ? GROUP_INTERVAL : GROUP_INTERVAL + 1,
      }),
    [groups, column, grid, item],
  );

  const [start, last] = visibleInterval(lines, scrolling, size.height || 800);

  // Gerçek satır yüksekliği: çizilen ilk (grubun son satırı olmayan) satırdan ölçülür.
  const measured = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = container.current?.querySelector<HTMLElement>("[data-olcu]");
    if (!el) return;
    const h = el.getBoundingClientRect().height;
    measured.current = h > 0 ? h : null;
    if (h > 0)
      setItem((o) => {
        const old = grid ? o.izgara : o.liste;
        if (Math.abs(old - h) < 0.5) return o;
        return grid ? { ...o, izgara: h } : { ...o, liste: h };
      });
  }, [grid, column, size.width, start]);

  // Yapışkan başlık: metin React'te, itilme kayması doğrudan stilde (her karede yeniden çizim yok).
  const sticky = stickyHeader(lines, scrolling + stickyTop);
  const updateSticky = useCallback(
    (y: number) => {
      const b = stickyHeader(lines, y + stickyTop);
      if (stickyRef.current) stickyRef.current.style.transform = `translateY(${b?.drift ?? 0}px)`;
    },
    [lines, stickyTop],
  );
  useLayoutEffect(() => updateSticky(scrolling), [updateSticky, scrolling]);

  // Kaydırma dinleyicisi bir kez bağlanır; son çizim durumunu ref'ten okur.
  const update = useRef(() => {});
  useLayoutEffect(() => {
    update.current = () => {
      const y = location();
      updateSticky(y);
      // Çizilen aralık değişmedikçe ve başlık aynıyken yeniden çizim gerekmez.
      const [b2, s2] = visibleInterval(lines, y, size.height || 800);
      const g2 = stickyHeader(lines, y + stickyTop)?.grup ?? null;
      if (b2 !== start || s2 !== last || g2 !== (sticky?.grup ?? null)) setScroll(y);
    };
  });

  const frame = useRef(0);
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const k = findScroller(el);
    scroller.current = k;
    const doc = k === document.scrollingElement;
    const target: HTMLElement | Window = doc ? window : k;
    const measure = () => {
      const cs = getComputedStyle(el);
      const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = doc ? window.innerHeight : k.clientHeight;
      setSize((b) => (b.width === inner && b.height === h ? b : { width: inner, height: h }));
      update.current();
    };
    const onScroll = () => {
      if (frame.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        update.current();
      });
    };
    measure();
    // Liste genişliği ya da kaydırıcı yüksekliği değişince yeniden ölç.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (!doc) ro.observe(k);
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      ro.disconnect();
      target.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [location]);

  // Seçili dosyayı görünür alana getir (yapışkan başlığın altında kalmasın).
  // Seçili dosyayı görünür alana getir. Açılışta (?dosya=) liste genişliği ve satır yüksekliği henüz
  // ölçülmemiş olur (ilk çizim tek sütun); kaydırma ikisi de oturana kadar bekletilir.
  const pending = useRef<number | null>(null);
  const scrollNow = useCallback(
    (index: number) => {
      const k = scroller.current;
      const s = itemLine(lines, index);
      if (!k || !s) return;
      const h = grid ? item.izgara : item.liste;
      const y = location();
      const visible = k === document.scrollingElement ? window.innerHeight : k.clientHeight;
      const upper = y + stickyTop + TITLE;
      let diff = 0;
      if (s.upper < upper) diff = s.upper - upper;
      else if (s.upper + h > y + visible) diff = s.upper + h - (y + visible) + 8;
      if (diff) k.scrollTo({ top: Math.max(0, k.scrollTop + diff), behavior: "smooth" });
    },
    [lines, grid, item, location, stickyTop],
  );
  useImperativeHandle(
    check,
    () => ({
      scroll: (index: number) => {
        if (size.width > 0) scrollNow(index);
        else pending.current = index;
      },
    }),
    [scrollNow, size.width],
  );
  useLayoutEffect(() => {
    if (pending.current === null || size.width === 0) return;
    // Bu turda ölçülen yükseklik satırlara henüz yansımadıysa bir sonraki turu bekle.
    const used = grid ? item.izgara : item.liste;
    if (measured.current !== null && Math.abs(measured.current - used) >= 0.5) return;
    const index = pending.current;
    pending.current = null;
    scrollNow(index);
  }, [scrollNow, size.width, grid, item]);

  const drawn = lines.slice(start, last + 1);
  const measureLine =
    drawn.find((s) => s.tur === "ogeler" && !s.son) ?? drawn.find((s) => s.tur === "ogeler");

  return (
    <div
      ref={container}
      data-liste
      // overflow-x-clip kaydırma kabı açmaz; yapışkan başlık sayfa kaydırıcısına bağlı kalır.
      className="relative -mx-2 overflow-x-clip px-2 pb-6"
    >
      <div className="sticky z-10 h-0" style={{ top: stickyTop }}>
        <div
          ref={stickyRef}
          aria-hidden
          className={cn(
            "bg-panel-bg absolute inset-x-[-8px] top-0 h-7 px-2",
            titleClass,
            !sticky && "invisible",
          )}
        >
          {sticky && (
            <>
              {label(sticky.grup)}
              <span className="text-subtle-foreground tabular-nums">{sticky.sayi}</span>
            </>
          )}
        </div>
      </div>
      <div className="relative" style={{ height: total }}>
        {drawn.map((s) => (
          <LineBox
            key={s.anahtar}
            s={s}
            izgara={grid}
            sutun={column}
            measure={s === measureLine}
            etiket={label}
            anahtar={key}
            kart={card}
            satir={line}
          />
        ))}
      </div>
      {sub}
    </div>
  );
}

function LineBoxInner<T>({
  s,
  izgara: grid,
  sutun: column,
  measure,
  etiket: label,
  anahtar: key,
  kart: card,
  satir: line,
}: {
  s: VirtualLine<T>;
  izgara: boolean;
  sutun: number;
  measure: boolean;
  etiket: (group: string) => string;
  anahtar: (f: T) => string;
  kart: (f: T) => ReactNode;
  satir: (f: T) => ReactNode;
}) {
  return (
    <div className="absolute inset-x-0" style={{ top: s.upper }}>
      {s.tur === "baslik" ? (
        <h3 className={cn(titleClass, "h-7")}>
          {label(s.grup)}
          <span className="text-subtle-foreground tabular-nums">{s.sayi}</span>
        </h3>
      ) : grid ? (
        <div
          data-izgara
          data-olcu={measure || undefined}
          className="-mx-2 grid gap-1"
          style={{ gridTemplateColumns: `repeat(${column}, minmax(0, 1fr))` }}
        >
          {s.files.map((f) => (
            <div key={key(f)} className="min-w-0">
              {card(f)}
            </div>
          ))}
        </div>
      ) : (
        <div
          data-olcu={measure || undefined}
          className={cn(
            "bg-card overflow-hidden border-x border-t",
            s.first && "rounded-t-xl",
            s.son && "rounded-b-xl border-b",
          )}
        >
          {s.files.map((f) => (
            <div key={key(f)}>{line(f)}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// Kaydırırken yalnız yeni giren satırlar çizilir; yerinde kalan satırlar yeniden çizilmez.
const LineBox = memo(LineBoxInner) as typeof LineBoxInner;
