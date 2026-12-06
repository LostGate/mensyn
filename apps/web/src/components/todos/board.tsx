"use client";

// Yapılacaklar panosu (2026-11-14). Dört sütun; kartlar fareyle sürüklenir (telefonda basılı tutup),
// tek tıkla Yapıldı'ya gider, yerinde düzenlenir. Değişiklik önce ekranda olur, sonra kaydedilir;
// kayıt tutmazsa pano sunucudan yeniden okunur. Yer değiştiren kartlar FLIP ile kayar (transform,
// 220 ms); sütun değiştiren kart eski yerinden yenisine uçar. Koordinatörün `yapilacak` komutuyla
// gelen kartlar /api/live "yapilacak" olayıyla görünür.
import { CircleCheck, CircleDot, CirclePause, Circle, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Todo } from "@workspace/db";
import {
  TODO_COLUMNS,
  TODO_TITLE_MAX,
  orderBetween,
  isThisWeek,
  doneSplit,
  localDay,
  type TodoColumn,
} from "@workspace/shared";
import { liveSubscriber } from "@/lib/live-stream";
import { todoText as t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { CURVE as HAREKET_EGRI } from "@/lib/motion";
import {
  LabelDot,
  LabelSelector,
  EditCard,
  CardBody,
  labelInfo,
  type CardCorrection,
  type BoardLabel,
} from "./card";
import { DateField } from "../ui/date-field";

export type { BoardLabel };

type Card = Todo;

const COLUMN_ICON: Record<TodoColumn, { Icon: typeof Circle; renk: string }> = {
  yapilacak: { Icon: Circle, renk: "text-subtle-foreground" },
  suruyor: { Icon: CircleDot, renk: "text-status-running" },
  bekliyor: { Icon: CirclePause, renk: "text-status-waiting" },
  yapildi: { Icon: CircleCheck, renk: "text-status-done" },
};

/** Kartlar arası boşluk (gap-2) ve sürükleme eşikleri. */
const INTERVAL = 8;
const MOUSE_THRESHOLD = 4;
const TOUCH_WAIT = 280;
const TOUCH_THRESHOLD = 8;
const EDGE = 48;
const SLIDE_MS = 220;
const FLIGHT_MS = 260;
const CURVE = HAREKET_EGRI.cikis;

interface Drag {
  id: string;
  /** Bırakılacak yer: sütun ve görünür listedeki sıra. */
  sutun: TodoColumn;
  konum: number;
  w: number;
  h: number;
}

const orderedColumn = (cards: Card[], s: TodoColumn) =>
  cards.filter((k) => k.column === s).sort((a, b) => a.position - b.position);

/** Sürüklerken her yerde "tutuyor" imleci (globals.css html[data-surukleme]). */
function dragMarker(open: boolean) {
  const d = document.documentElement.dataset;
  if (open) d.surukleme = "";
  else delete d.surukleme;
}

async function request(url: string, init: RequestInit): Promise<{ card?: Card; cards?: Card[] }> {
  const r = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json" },
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

export function Board({
  baslangic: startTime,
  etiketler: labels,
  hafta: weekFirst,
}: {
  baslangic: Card[];
  etiketler: BoardLabel[];
  hafta: boolean;
}) {
  const [cards, setCards] = useState<Card[]>(startTime);
  const [week, setWeek] = useState(weekFirst);
  const [edited, setEdited] = useState<string | null>(null);
  const [oldsOpen, setOldsOpen] = useState(false);
  const [suruk, setSuruk] = useState<Drag | null>(null);
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [activeColumn, setActiveColumn] = useState(0);

  const cardEl = useRef(new Map<string, HTMLElement>());
  const columnEl = useRef(new Map<TodoColumn, HTMLElement>());
  const listEl = useRef(new Map<TodoColumn, HTMLElement>());
  const boardRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, { sutun: string; y: number }>());
  const flight = useRef<{ id: string; rect: DOMRect } | null>(null);
  const surukRef = useRef<Drag | null>(null);
  const pending = useRef(0);
  const cardsRef = useRef(cards);
  useLayoutEffect(() => {
    cardsRef.current = cards;
  });

  // Gün dönünce "Bugün/Gecikti" yazıları tazelensin.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/todos", { cache: "no-store" });
      if (!r.ok) return;
      const v = (await r.json()) as { cards: Card[] };
      if (!surukRef.current && pending.current === 0) setCards(v.cards);
    } catch {
      // bağlantı yoksa bir sonraki olayda denenir
    }
  }, []);

  // Koordinatör terminalden kart ekleyince/taşıyınca pano tazelenir (ilk olay bağlantı anıdır).
  useEffect(() => {
    let first: string | null = null;
    return liveSubscriber("yapilacak", (data) => {
      if (first === null) {
        first = data;
        return;
      }
      if (data !== first) {
        first = data;
        void refresh();
      }
    });
  }, [refresh]);

  const save = useCallback(
    async (is: () => Promise<{ card?: Card }>, temporary?: string) => {
      pending.current++;
      try {
        const r = await is();
        if (r.card) {
          const newValue = r.card;
          setCards((ks) => ks.map((k) => (k.id === (temporary ?? newValue.id) ? newValue : k)));
        }
        setError(null);
      } catch {
        setError(t.saveFailed);
        pending.current--;
        await refresh();
        return;
      }
      pending.current--;
    },
    [refresh],
  );

  // Görünür sütunlar (Bu hafta filtresi, Yapıldı'da eskiler katlı).
  const columns = useMemo(() => {
    const visible = week ? cards.filter((k) => isThisWeek(k, now)) : cards;
    return TODO_COLUMNS.map((s) => {
      const list = orderedColumn(visible, s);
      if (s !== "yapildi")
        return { sutun: s, yeni: list, eski: [] as Card[], toplam: list.length };
      const b = doneSplit(list, now);
      return { sutun: s, ...b, toplam: list.length };
    });
  }, [cards, week, now]);

  const visibleList = useCallback(
    (s: TodoColumn) => {
      const c = columns.find((x) => x.sutun === s)!;
      return s === "yapildi" && !oldsOpen ? c.yeni : [...c.yeni, ...c.eski];
    },
    [columns, oldsOpen],
  );

  /** Kartı yerelde taşır, sonra kaydeder. `konum`: hedefin görünür listesindeki yer. */
  const move = useCallback(
    (id: string, column: TodoColumn, location: number) => {
      const all = cardsRef.current;
      const card = all.find((k) => k.id === id);
      if (!card) return;
      const visible = visibleList(column).filter((k) => k.id !== id);
      const full = orderedColumn(all, column).filter((k) => k.id !== id);
      // Görünür sıradan tam sıraya: bırakılan yerin altındaki görünür kartın önü.
      const lower = visible[location];
      const itemAbove = visible[location - 1];
      const fullLocation = lower
        ? full.findIndex((k) => k.id === lower.id)
        : itemAbove
          ? full.findIndex((k) => k.id === itemAbove.id) + 1
          : 0;
      const order = orderBetween(full[fullLocation - 1]?.position ?? null, full[fullLocation]?.position ?? null);
      const time = new Date().toISOString();
      const done = column === "yapildi" ? (card.column === "yapildi" ? card.doneAt : time) : null;
      setCards((ks) => ks.map((k) => (k.id === id ? { ...k, column, position: order, doneAt: done } : k)));
      if (card.column !== column) setAnnouncement(t.moved(card.title, t.sutun[column]));
      void save(() =>
        request(`/api/todos/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ column, location: fullLocation }),
        }),
      );
    },
    [visibleList, save],
  );

  const mark = (card: Card) => {
    const el = cardEl.current.get(card.id);
    const target: TodoColumn = card.column === "yapildi" ? "yapilacak" : "yapildi";
    setMarked((s) => new Set(s).add(card.id));
    // Onay dairesi önce dolsun, sonra kart Yapıldı'ya uçsun.
    setTimeout(() => {
      if (el) flight.current = { id: card.id, rect: el.getBoundingClientRect() };
      setMarked((s) => {
        const y = new Set(s);
        y.delete(card.id);
        return y;
      });
      move(card.id, target, 0);
    }, 180);
  };

  const fix = (card: Card, d: CardCorrection) => {
    setEdited(null);
    const { column, ...fields } = d;
    const el = cardEl.current.get(card.id);
    if (column !== card.column && el)
      flight.current = { id: card.id, rect: el.getBoundingClientRect() };
    setCards((ks) =>
      ks.map((k) => (k.id === card.id ? { ...k, ...fields, title: fields.title.trim() } : k)),
    );
    void save(() =>
      request(`/api/todos/${card.id}`, { method: "PATCH", body: JSON.stringify(fields) }),
    );
    if (column !== card.column) move(card.id, column, 0);
  };

  const del = (card: Card) => {
    setEdited(null);
    setCards((ks) => ks.filter((k) => k.id !== card.id));
    void save(async () => {
      await request(`/api/todos/${card.id}`, { method: "DELETE" });
      return {};
    });
  };

  const add = (g: { title: string; project: string | null; date: string | null }) => {
    const first = orderedColumn(cardsRef.current, "yapilacak")[0];
    const time = new Date().toISOString();
    const temporary: Card = {
      id: `gecici-${time}-${Math.random()}`,
      no: 0,
      title: g.title.trim(),
      note: null,
      project: g.project,
      date: g.date,
      column: "yapilacak",
      position: orderBetween(null, first?.position ?? null),
      doneAt: null,
      createdAt: time,
      updatedAt: time,
    };
    setCards((ks) => [...ks, temporary]);
    void save(
      () => request("/api/todos", { method: "POST", body: JSON.stringify(g) }),
      temporary.id,
    );
  };

  const changeWeek = (v: boolean) => {
    setWeek(v);
    const u = new URL(window.location.href);
    if (v) u.searchParams.set("gorunum", "hafta");
    else u.searchParams.delete("gorunum");
    window.history.replaceState(null, "", u);
  };

  // FLIP: yer değiştiren kart eski görünür yerinden yeni yerine kayar. Konum, listenin içerik
  // koordinatında offsetTop'tan okunur (kaydırma ve süren dönüşüm ölçümü bozmaz).
  useLayoutEffect(() => {
    // Az hareket ayarında kartlar kaymadan yerine geçer.
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const newValue = new Map<string, { sutun: string; y: number }>();
    for (const [id, el] of cardEl.current) {
      if (!el.isConnected || !el.offsetParent) continue;
      const column = el.dataset.sutun ?? "";
      const y = el.offsetTop;
      newValue.set(id, { sutun: column, y });
      const before = positions.current.get(id);
      const u = flight.current;
      if (u && u.id === id) {
        flight.current = null;
        for (const a of el.getAnimations()) a.cancel();
        const r = el.getBoundingClientRect();
        const dx = u.rect.left - r.left;
        const dy = u.rect.top - r.top;
        if (!calm && Math.abs(dx) + Math.abs(dy) > 1) {
          el.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)`, zIndex: 20 },
              { transform: "translate(0, 0)", zIndex: 20 },
            ],
            { duration: FLIGHT_MS, easing: CURVE },
          );
        }
        continue;
      }
      if (calm || !before || before.sutun !== column || Math.abs(before.y - y) < 0.5) continue;
      // Süren kaymanın görünen payı korunur ki yarıda kesilen hareket sıçramasın.
      const list = el.offsetParent as HTMLElement;
      const ongoing =
        el.getBoundingClientRect().top -
        list.getBoundingClientRect().top +
        list.scrollTop -
        y -
        list.clientTop;
      for (const a of el.getAnimations()) a.cancel();
      const dy = before.y - y + (Math.abs(ongoing) < 400 ? ongoing : 0);
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], {
        duration: SLIDE_MS,
        easing: CURVE,
      });
    }
    positions.current = newValue;
  });

  // Telefonda sütun şeritleri: görünen sütun.
  const handleBoardScroll = () => {
    const p = boardRef.current;
    if (!p || p.scrollWidth <= p.clientWidth) return;
    const first = columnEl.current.get("yapilacak");
    const w = (first?.offsetWidth ?? p.clientWidth) + 12;
    setActiveColumn(Math.max(0, Math.min(3, Math.round(p.scrollLeft / w))));
  };
  const goToColumn = (i: number) => {
    const el = columnEl.current.get(TODO_COLUMNS[i]!);
    const p = boardRef.current;
    if (el && p) p.scrollTo({ left: el.offsetLeft - p.offsetLeft - 16, behavior: "smooth" });
  };

  // ── Sürükleme ──────────────────────────────────────────────────────────────────────────────
  const cursor = useRef({ x: 0, y: 0, ofsX: 0, ofsY: 0 });
  const frame = useRef(0);

  const copyPosition = () => {
    const k = copyRef.current;
    const i = cursor.current;
    if (k) k.style.transform = `translate3d(${i.x - i.ofsX}px, ${i.y - i.ofsY}px, 0) scale(1.02)`;
  };

  /** İmlecin altındaki sütun ve görünür listedeki yer. */
  const findPlace = (s: Drag): { sutun: TodoColumn; konum: number } => {
    const { x, y } = cursor.current;
    let nearest: TodoColumn = s.sutun;
    let diff = Infinity;
    for (const [column, el] of columnEl.current) {
      const r = el.getBoundingClientRect();
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (d < diff) {
        diff = d;
        nearest = column;
      }
    }
    const list = listEl.current.get(nearest);
    if (!list) return { sutun: nearest, konum: 0 };
    const ly = y - list.getBoundingClientRect().top + list.scrollTop;
    const items = visibleList(nearest).filter((k) => k.id !== s.id);
    const place = nearest === s.sutun ? s.konum : -1;
    let location = 0;
    items.forEach((k, i) => {
      const el = cardEl.current.get(k.id);
      if (!el) return;
      const upper = el.offsetTop - (place >= 0 && place <= i ? s.h + INTERVAL : 0);
      if (upper + el.offsetHeight / 2 < ly) location = i + 1;
    });
    return { sutun: nearest, konum: location };
  };

  const updatePlace = () => {
    const s = surukRef.current;
    if (!s) return;
    const y = findPlace(s);
    if (y.sutun !== s.sutun || y.konum !== s.konum) {
      const newValue = { ...s, ...y };
      surukRef.current = newValue;
      setSuruk(newValue);
    }
  };

  const scrollOnEdge = () => {
    cancelAnimationFrame(frame.current);
    const step = () => {
      const s = surukRef.current;
      if (!s) return;
      const { x, y } = cursor.current;
      let played = false;
      const list = listEl.current.get(s.sutun);
      if (list) {
        const r = list.getBoundingClientRect();
        const h =
          y < r.top + EDGE
            ? -(r.top + EDGE - y)
            : y > r.bottom - EDGE
              ? y - r.bottom + EDGE
              : 0;
        if (h) {
          const before = list.scrollTop;
          list.scrollTop += Math.max(-14, Math.min(14, h / 3));
          played ||= list.scrollTop !== before;
        }
      }
      const p = boardRef.current;
      if (p && p.scrollWidth > p.clientWidth) {
        const r = p.getBoundingClientRect();
        const h =
          x < r.left + EDGE
            ? -(r.left + EDGE - x)
            : x > r.right - EDGE
              ? x - r.right + EDGE
              : 0;
        if (h) {
          const before = p.scrollLeft;
          p.scrollLeft += Math.max(-14, Math.min(14, h / 3));
          played ||= p.scrollLeft !== before;
        }
      }
      if (played) updatePlace();
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  const startDrag = (card: Card, el: HTMLElement, x: number, y: number) => {
    const r = el.getBoundingClientRect();
    cursor.current = { x, y, ofsX: x - r.left, ofsY: y - r.top };
    const location = visibleList(card.column).findIndex((k) => k.id === card.id);
    const s: Drag = {
      id: card.id,
      sutun: card.column,
      konum: Math.max(0, location),
      w: r.width,
      h: r.height,
    };
    surukRef.current = s;
    setSuruk(s);
    setEdited(null);
    dragMarker(true);
    window.getSelection()?.removeAllRanges();
    scrollOnEdge();
  };

  const finishDrag = (giveUp: boolean) => {
    cancelAnimationFrame(frame.current);
    dragMarker(false);
    const s = surukRef.current;
    if (!s) return;
    const k = copyRef.current;
    if (k) flight.current = { id: s.id, rect: k.getBoundingClientRect() };
    surukRef.current = null;
    setSuruk(null);
    const card = cardsRef.current.find((x) => x.id === s.id);
    if (giveUp || !card) return;
    const before = visibleList(card.column).findIndex((x) => x.id === card.id);
    if (card.column === s.sutun && before === s.konum) return;
    move(s.id, s.sutun, s.konum);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, card: Card) => {
    if (e.button !== 0 || surukRef.current || edited === card.id) return;
    if ((e.target as Element).closest("[data-kontrol], input, textarea, select")) return;
    const el = e.currentTarget;
    const touch = e.pointerType === "touch";
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let swallowClick = false;

    const movement = (home: PointerEvent) => {
      cursor.current.x = home.clientX;
      cursor.current.y = home.clientY;
      if (!active) {
        const d = Math.hypot(home.clientX - start.x, home.clientY - start.y);
        if (touch) {
          if (d > TOUCH_THRESHOLD) clear();
          return;
        }
        if (d < MOUSE_THRESHOLD) return;
        active = true;
        startDrag(card, el, start.x, start.y);
        cursor.current.x = home.clientX;
        cursor.current.y = home.clientY;
      }
      copyPosition();
      updatePlace();
    };
    // Basılı tutup sürüklerken sayfa kaymasın (dokunma).
    const touchScroll = (home: TouchEvent) => {
      if (active) home.preventDefault();
    };
    const release = () => {
      const a = active;
      clear();
      if (a) {
        swallowClick = true;
        finishDrag(false);
      }
    };
    const giveUp = () => {
      const a = active;
      clear();
      if (a) finishDrag(true);
    };
    const key = (home: KeyboardEvent) => {
      if (home.key === "Escape" && active) {
        home.preventDefault();
        giveUp();
      }
    };
    const tick = (home: MouseEvent) => {
      if (swallowClick) {
        home.preventDefault();
        home.stopPropagation();
      }
      window.removeEventListener("click", tick, true);
    };
    function clear() {
      clearTimeout(timer);
      window.removeEventListener("pointermove", movement);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", giveUp);
      window.removeEventListener("touchmove", touchScroll);
      window.removeEventListener("keydown", key, true);
      setTimeout(() => window.removeEventListener("click", tick, true), 0);
    }
    window.addEventListener("pointermove", movement);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", giveUp);
    window.addEventListener("touchmove", touchScroll, { passive: false });
    window.addEventListener("keydown", key, true);
    window.addEventListener("click", tick, true);
    if (touch) {
      timer = setTimeout(() => {
        active = true;
        startDrag(card, el, start.x, start.y);
        copyPosition();
        navigator.vibrate?.(8);
      }, TOUCH_WAIT);
    }
  };

  useLayoutEffect(() => {
    if (suruk) copyPosition();
  }, [suruk]);

  const dragged = suruk ? cards.find((k) => k.id === suruk.id) : undefined;
  const allEmpty = columns.every((c) => c.toplam === 0);

  const place = () => (
    <div
      key="yer"
      aria-hidden
      className="border-border-strong bg-muted/60 shrink-0 rounded-[10px] border border-dashed"
      style={{ height: suruk?.h }}
    />
  );

  const drawCard = (k: Card) => {
    const hidden = suruk?.id === k.id;
    return (
      <div
        key={k.id}
        ref={(el) => {
          if (el) cardEl.current.set(k.id, el);
          else cardEl.current.delete(k.id);
        }}
        data-sutun={k.column}
        onPointerDown={(e) => onPointerDown(e, k)}
        onContextMenu={(e) => {
          if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === "touch")
            e.preventDefault();
        }}
        className={cn(
          "bg-card group relative shrink-0 rounded-[10px] border p-3 select-none [-webkit-touch-callout:none]",
          "transition-[border-color,box-shadow] duration-(--sure-hizli) ease-out",
          edited === k.id
            ? "border-border-strong shadow-[var(--shadow-pop)]"
            : "border-border-soft hover:border-border-strong cursor-grab active:cursor-grabbing",
          hidden && "hidden",
          k.id.startsWith("gecici-") && "opacity-70",
        )}
      >
        {edited === k.id ? (
          <EditCard
            kart={k}
            etiketler={labels}
            onSave={(d) => fix(k, d)}
            onDismiss={() => setEdited(null)}
            onDelete={() => del(k)}
          />
        ) : (
          <CardBody
            kart={k}
            etiketler={labels}
            simdi={now}
            isaretli={marked.has(k.id) !== (k.column === "yapildi")}
            onMark={() => mark(k)}
            onOpen={() => !k.id.startsWith("gecici-") && setEdited(k.id)}
          />
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col px-8 pt-4 pb-6 mobil:px-0 mobil:pt-3 mobil:pb-3">
      <div className="flex items-center gap-3 pb-4 mobil:px-4 mobil:pb-3">
        <div
          role="radiogroup"
          aria-label={t.filter}
          className="bg-muted inline-flex gap-0.5 rounded-lg p-0.5"
        >
          {[
            { v: false, ad: t.tumu },
            { v: true, ad: t.thisWeek },
          ].map((o) => (
            <button
              key={o.ad}
              type="button"
              role="radio"
              aria-checked={week === o.v}
              title={o.v ? t.thisWeekHint : undefined}
              onClick={() => changeWeek(o.v)}
              className={cn(
                "h-7 rounded-md px-3 text-[13px] font-medium transition-[background-color,color] duration-(--sure-hizli)",
                week === o.v
                  ? "bg-card text-foreground shadow-[0_0_0_1px_var(--border)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.ad}
            </button>
          ))}
        </div>
        <p className="text-subtle-foreground truncate text-[12px] mobil:hidden">
          {t.dragHint}
        </p>
        {error && (
          <p role="alert" className="text-status-error ml-auto truncate text-[12px]">
            {error}
          </p>
        )}
      </div>

      {/* Telefonda sütun şeritleri: hangi sütundasınız, dokununca o sütuna kayar. */}
      <nav
        aria-label={t.columns}
        className="hidden gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none] mobil:flex"
      >
        {columns.map((c, i) => {
          const { Icon, renk: color } = COLUMN_ICON[c.sutun];
          return (
            <button
              key={c.sutun}
              type="button"
              onClick={() => goToColumn(i)}
              aria-current={activeColumn === i ? "true" : undefined}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-[background-color,border-color,color] duration-(--sure-hizli)",
                activeColumn === i
                  ? "bg-card border-border-strong text-foreground"
                  : "text-muted-foreground border-transparent",
              )}
            >
              <Icon className={cn("size-3.5", color)} strokeWidth={1.75} aria-hidden />
              {t.sutun[c.sutun]}
              <span className="text-subtle-foreground tabular-nums">{c.toplam}</span>
            </button>
          );
        })}
      </nav>

      <div
        ref={boardRef}
        onScroll={handleBoardScroll}
        className="grid min-h-0 flex-1 grid-cols-4 gap-3 mobil:flex mobil:snap-x mobil:snap-mandatory mobil:overflow-x-auto mobil:px-4 mobil:[scrollbar-width:none]"
      >
        {columns.map((c) => {
          const { Icon, renk: color } = COLUMN_ICON[c.sutun];
          const list = c.sutun === "yapildi" && !oldsOpen ? c.yeni : [...c.yeni, ...c.eski];
          const visible = list.filter((k) => k.id !== suruk?.id);
          const dropIndex = suruk?.sutun === c.sutun ? suruk.konum : -1;
          const items: React.ReactNode[] = [];
          let visibleOrder = 0;
          for (const k of list) {
            if (k.id !== suruk?.id) {
              if (visibleOrder === dropIndex) items.push(place());
              visibleOrder++;
            }
            if (c.sutun === "yapildi" && c.eski[0]?.id === k.id)
              items.push(oldButton(c.eski.length));
            items.push(drawCard(k));
          }
          if (dropIndex >= 0 && dropIndex >= visible.length) items.push(place());
          if (c.sutun === "yapildi" && c.eski.length && !oldsOpen)
            items.push(oldButton(c.eski.length));
          return (
            <section
              key={c.sutun}
              ref={(el) => {
                if (el) columnEl.current.set(c.sutun, el);
              }}
              aria-labelledby={`sutun-${c.sutun}`}
              className={cn(
                "bg-sidebar flex min-h-0 min-w-0 flex-col rounded-[12px] border transition-[border-color] duration-(--sure-hizli)",
                "mobil:w-[calc(100vw-32px)] mobil:shrink-0 mobil:snap-center mobil:rounded-none mobil:border-0 mobil:bg-transparent",
                suruk && suruk.sutun === c.sutun ? "border-border-strong" : "border-border-soft",
              )}
            >
              <header className="flex h-11 shrink-0 items-center gap-2 px-3 mobil:hidden">
                <Icon className={cn("size-4 shrink-0", color)} strokeWidth={1.75} aria-hidden />
                <h2 id={`sutun-${c.sutun}`} className="text-[13px] font-semibold">
                  {t.sutun[c.sutun]}
                </h2>
                <span className="text-subtle-foreground text-[12px] tabular-nums">{c.toplam}</span>
                <span className="text-subtle-foreground ml-auto truncate pl-2 text-[12px] masaustu:hidden">
                  {t.columnDescription[c.sutun]}
                </span>
              </header>
              {c.sutun === "yapilacak" && (
                <div className="shrink-0 px-2 pb-2 mobil:px-0">
                  <QuickAdd etiketler={labels} hafta={week} simdi={now} onAdd={add} />
                </div>
              )}
              <div
                ref={(el) => {
                  if (el) listEl.current.set(c.sutun, el);
                }}
                className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-y-contain px-2 pb-2 mobil:px-0"
              >
                {items}
                {visible.length === 0 && dropIndex < 0 && (
                  <div className="text-subtle-foreground flex h-16 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-border text-[12px]">
                    {suruk ? t.release : week && allEmpty ? t.emptyWeek : t.emptyColumn}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {suruk && dragged && (
        <div
          ref={copyRef}
          aria-hidden
          className="bg-card pointer-events-none fixed top-0 left-0 z-50 rounded-[10px] border border-border-strong p-3 shadow-[var(--shadow-pop)]"
          style={{ width: suruk.w }}
        >
          <CardBody
            kart={dragged}
            etiketler={labels}
            simdi={now}
            isaretli={dragged.column === "yapildi"}
          />
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );

  function oldButton(n: number) {
    return (
      <button
        key="eskiler"
        type="button"
        onClick={() => setOldsOpen((v) => !v)}
        aria-expanded={oldsOpen}
        className="text-muted-foreground hover:text-foreground hover:bg-sidebar-hover flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-[background-color,color] duration-(--sure-hizli)"
      >
        <ChevronRight
          className={cn(
            "size-3.5 transition-transform duration-(--sure-orta) ease-out",
            oldsOpen && "rotate-90",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
        {oldsOpen ? t.hideOld : t.olds(n)}
      </button>
    );
  }
}

/** Yapılacak sütununun üstünde hızlı ekleme: başlık yaz, Enter. Odakta etiket ve tarih görünür. */
function QuickAdd({
  etiketler: labels,
  hafta: week,
  simdi: now,
  onAdd,
}: {
  etiketler: BoardLabel[];
  hafta: boolean;
  simdi: Date;
  onAdd: (g: { title: string; project: string | null; date: string | null }) => void;
}) {
  const [title, setTitle] = useState("");
  const [project, setProject] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const read = useRef(false);
  // Son seçilen etiket bu tarayıcıda hatırlanır (ilk odakta okunur).
  const openUp = () => {
    setOpen(true);
    if (read.current) return;
    read.current = true;
    try {
      const v = localStorage.getItem("yapilacak.etiket");
      if (v) setProject(v);
    } catch {
      // depolama kapalı
    }
  };
  const selectLabel = (v: string | null) => {
    setProject(v);
    try {
      if (v) localStorage.setItem("yapilacak.etiket", v);
      else localStorage.removeItem("yapilacak.etiket");
    } catch {
      // depolama kapalı
    }
  };

  const send = () => {
    const b = title.trim();
    if (!b) return;
    // "Bu hafta" görünümünde tarihsiz kart görünmez; tarih verilmediyse bugün yazılır.
    onAdd({ title: b, project, date: date || (week ? localDay(now) : null) });
    setTitle("");
    setDate("");
    input.current?.focus();
  };

  const label = project ? labelInfo(project, labels) : null;

  return (
    <form
      ref={box}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onFocus={openUp}
      onBlur={(e) => {
        // takvim paneli gövdeye taşınır; ona geçen odak formdan çıkmış sayılmaz
        const target = e.relatedTarget as Element | null;
        if (!box.current?.contains(target) && !target?.closest("[data-tarih-paneli]"))
          setOpen(false);
      }}
      className={cn(
        "bg-card rounded-[10px] border transition-[border-color,box-shadow] duration-(--sure-hizli)",
        open
          ? "border-border-strong shadow-[var(--shadow-composer)]"
          : "border-border-soft hover:border-border-strong",
      )}
    >
      <div className="flex items-center gap-2 px-3">
        <span
          aria-hidden
          className="border-border-strong size-4 shrink-0 rounded-full border-[1.5px] border-dashed"
        />
        <input
          ref={input}
          value={title}
          maxLength={TODO_TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setTitle("");
              input.current?.blur();
            }
          }}
          enterKeyHint="done"
          placeholder={t.addPlace}
          aria-label={t.addPlace}
          className="placeholder:text-subtle-foreground h-10 min-w-0 flex-1 mobil:h-11 bg-transparent text-[13px] outline-none focus-visible:outline-none"
        />
        {!open && label && (
          <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[12px]">
            <LabelDot renk={label.renk} />
            {label.ad}
          </span>
        )}
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border-soft px-2 py-2">
          <LabelSelector
            deger={project}
            etiketler={labels}
            onChange={selectLabel}
            className="min-w-[7rem] flex-1"
          />
          <DateField
            aria-label={t.tarih}
            value={date}
            onChange={setDate}
            container="min-w-[8.5rem] flex-1"
            className="rounded-input bg-input focus-visible:border-border-strong h-8 border px-2 text-[12px] outline-none"
          />
          <button
            type="submit"
            disabled={!title.trim()}
            className="bg-primary text-primary-foreground h-8 shrink-0 rounded-lg px-3 text-[12px] font-medium transition-opacity duration-(--sure-hizli) hover:opacity-85 active:scale-[0.98] disabled:opacity-40"
            title={t.addHint}
          >
            {t.add}
          </button>
        </div>
      )}
    </form>
  );
}
