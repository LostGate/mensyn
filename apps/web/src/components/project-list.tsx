"use client";

// Kenar çubuğunda proje listesi; sürükle-bırak ile sıralanır (Linear/Vercel kalıbı).
// - 4 px eşiği geçmeden sürükleme başlamaz: tıklama proje seçimini bozmaz, sürüklemeden sonraki tık yutulur.
// - Sürüklenen satır imleci izler, aradaki satırlar bir adım (NAV_ADIM) yumuşakça kayar; Esc vazgeçer.
// - Bırakınca sıra hemen değişir, satır bıraktığı yerden yuvasına kayarak oturur (FLIP); sıra sunucuya
//   yazılır (/api/project-order), yazılamazsa eski sıraya döner.
// - Klavye: odaktaki satırda Alt+↑/↓; proje menüsünde "Yukarı/Aşağı taşı". Değişiklik ekran okuyucuya okunur.
import { LayoutGrid } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Project } from "@workspace/db";
import { texts } from "@/lib/strings";
import { GENERAL, useUnread } from "@/lib/unread";
import { cn } from "@/lib/utils";
import { NAV_STEP, NavIndicator } from "./nav-indicator";
import { NavItem } from "./nav-item";
import { UnreadDot } from "./unread-dot";
import { local } from "@/lib/language";
import { ProjectName } from "./project-name";
import { accentClass } from "./status";
import { WorkspaceMarker } from "./workspace-mark";

/** Sürüklemenin başlaması için gereken dikey yol (px). */
const THRESHOLD = 4;
/** Satırların kayma süresi; seçili zemin (NavGostergesi) ile aynı. */
const DURATION = 240;
/** Liste kenarına bu kadar yaklaşınca liste kendiliğinden kayar (px). */
const EDGE = 28;

type Drag = { slug: string; from: number; over: number; dy: number };

const limit = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Listenin uçlarından taşan sürükleme lastik gibi az ilerler (en çok 8 px). */
function rubber(v: number, min: number, max: number): number {
  if (v < min) return min - Math.min(8, (min - v) * 0.2);
  if (v > max) return max + Math.min(8, (v - max) * 0.2);
  return v;
}

/** `from`daki öğeyi `to`ya taşır (yeni dizi). */
export function reorder<T>(list: T[], from: number, to: number): T[] {
  const newValue = [...list];
  const [x] = newValue.splice(from, 1);
  newValue.splice(to, 0, x!);
  return newValue;
}

/** Sürükleme sürerken i. satırın kayması: sürüklenen satır ile hedef arasındakiler bir adım açılır. */
export function betweenShift(i: number, from: number, over: number): number {
  if (from < i && i <= over) return -NAV_STEP;
  if (over <= i && i < from) return NAV_STEP;
  return 0;
}

function Badge({ p }: { p: Project }) {
  // Workspace'in kendi projesi harf yerine uygulama simgesini taşır.
  if (p.slug === "workspace") return <WorkspaceMarker />;
  return (
    <span
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[4px] text-[11px] font-semibold text-white/95 [:root[data-tema=koyu]_&]:text-black/80",
        accentClass(p.accentColor),
      )}
      aria-hidden
    >
      {p.name.trim().charAt(0).toLocaleUpperCase(local())}
    </span>
  );
}

export function ProjectList({
  projects,
  activeSlug,
  showProjects,
  base,
}: {
  projects: Project[];
  activeSlug?: string;
  /** Sayfa proje filtresi taşıyor mu (sohbet, durum, teslimler); değilse seçili zemin gizli. */
  showProjects: boolean;
  base: string;
}) {
  const t = texts.upper;
  const router = useRouter();
  const unread = useUnread();
  // Satırın sağında; üstüne gelince yerini proje menüsü düğmesine bırakır. Daraltılmış çubukta rozetin köşesinde.
  const dot = (key: string) => {
    const type = unread[key];
    return type ? (
      <UnreadDot
        tur={type}
        className="collapsed:absolute collapsed:top-1 collapsed:right-1 mr-1 transition-opacity duration-(--sure-hizli) group-hover/proje:opacity-0"
      />
    ) : undefined;
  };
  const href = (slug?: string) => (slug ? `${base}?proje=${slug}` : base);

  const incoming = projects.map((p) => p.slug);
  const incomingKey = incoming.join("|");
  // Kaydedilen ama sunucu yanıtı henüz gelmemiş sıra; aynı projeler geldikçe geçerli kalır.
  const [local, setLocal] = useState<string[] | null>(null);
  const order =
    local && local.length === incoming.length && local.every((s) => incoming.includes(s))
      ? local
      : incoming;
  const bySlug = new Map(projects.map((p) => [p.slug, p]));

  const [suruk, setSuruk] = useState<Drag | null>(null);
  /** FLIP başlangıcı: bu karede geçişsiz uygulanan kaymalar; sonraki karede 0'a kayarak biter. */
  const [snapTo, setFit] = useState<Record<string, number> | null>(null);
  /** Oturma geçişi sürüyor: gösterge kaymasını tanımlı tut (önceki sayfa konumuna dönmesin). */
  const [settling, setSettling] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const listRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const surukRef = useRef<Drag | null>(null);
  const start = useRef<{
    slug: string;
    from: number;
    y: number;
    scroll: number;
    aktif: boolean;
  } | null>(null);
  const lastY = useRef(0);
  const frame = useRef(0);
  const swallowClick = useRef(false);
  const requestNo = useRef(0);
  const clear = useRef<() => void>(() => {});

  // Sunucu yeni sırayı getirince yerel kopya gereksiz.
  useEffect(() => {
    if (local && local.join("|") === incomingKey) setLocal(null);
  }, [local, incomingKey]);

  // FLIP: başlangıç kaymaları bir kare çizilir, ardından geçişle sıfırlanır.
  useLayoutEffect(() => {
    if (!snapTo) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setFit(null));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [snapTo]);

  useEffect(() => {
    if (!settling || snapTo || suruk) return;
    const z = setTimeout(() => setSettling(false), DURATION + 40);
    return () => clearTimeout(z);
  }, [settling, snapTo, suruk]);

  // Sürüklemeden sonra gelen tık (bırakılan satırın bağlantısı) gezinmesin.
  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const tick = (e: MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    };
    container.addEventListener("click", tick, true);
    return () => {
      container.removeEventListener("click", tick, true);
      clear.current();
    };
  }, []);

  const save = async (newValue: string[]) => {
    const no = ++requestNo.current;
    try {
      const res = await fetch("/api/project-order", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slugs: newValue }),
      });
      if (!res.ok) throw new Error();
      if (no === requestNo.current) router.refresh();
    } catch {
      if (no === requestNo.current) {
        setLocal(null);
        setAnnouncement(t.orderSaveFailed);
      }
    }
  };

  /** Sırayı değiştirir; `baslangic` satırların yeni yuvalarına göre şu anki görsel kaymaları. */
  const move = (from: number, to: number, startTime: Record<string, number>) => {
    const newValue = reorder(orderRef.current, from, to);
    const p = bySlug.get(newValue[to]!);
    setLocal(newValue);
    setFit(startTime);
    setSettling(true);
    if (p) setAnnouncement(t.orderChanged(p.name, to + 1, newValue.length));
    void save(newValue);
  };

  const moveWithKeyboard = (from: number, direction: -1 | 1) => {
    const to = from + direction;
    const list = orderRef.current;
    if (to < 0 || to >= list.length || start.current?.aktif) return;
    move(from, to, { [list[from]!]: -direction * NAV_STEP, [list[to]!]: direction * NAV_STEP });
  };

  const compute = () => {
    const b = start.current;
    if (!b) return;
    const n = orderRef.current.length;
    const drift = (listRef.current?.scrollTop ?? 0) - b.scroll;
    const min = -b.from * NAV_STEP;
    const max = (n - 1 - b.from) * NAV_STEP;
    const dy = rubber(lastY.current - b.y + drift, min, max);
    const over = limit(Math.round(b.from + limit(dy, min, max) / NAV_STEP), 0, n - 1);
    const s = { slug: b.slug, from: b.from, over, dy };
    surukRef.current = s;
    setSuruk(s);
  };

  /** İmleç liste kenarındayken liste kayar; sürüklenen satır imlecin altında kalır. */
  const scrollOnEdge = () => {
    if (frame.current) return;
    const step = () => {
      frame.current = 0;
      const container = listRef.current;
      if (!start.current?.aktif || !container) return;
      const r = container.getBoundingClientRect();
      const y = lastY.current;
      const speed =
        y < r.top + EDGE
          ? -(r.top + EDGE - y) / 3
          : y > r.bottom - EDGE
            ? (y - r.bottom + EDGE) / 3
            : 0;
      if (!speed) return;
      const before = container.scrollTop;
      container.scrollTop += limit(speed, -12, 12);
      if (container.scrollTop === before) return;
      compute();
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  const finish = (giveUp: boolean) => {
    clear.current();
    const b = start.current;
    start.current = null;
    if (!b?.aktif) return;
    const s = surukRef.current;
    surukRef.current = null;
    setSuruk(null);
    // Bırakmanın ardından gelen tık yutulur; tık gelmezse (imleç listeden çıktıysa) bayrak düşer.
    swallowClick.current = true;
    setTimeout(() => (swallowClick.current = false), 0);
    if (!s) return;
    if (giveUp || s.over === s.from) {
      setFit({ [s.slug]: s.dy });
      setSettling(true);
      return;
    }
    // Diğer satırlar zaten yeni yuvalarında: bu karede geçişsiz 0; yalnız sürüklenen kayarak oturur.
    const startTime: Record<string, number> = Object.fromEntries(
      orderRef.current.map((x) => [x, 0]),
    );
    startTime[s.slug] = s.dy - (s.over - s.from) * NAV_STEP;
    move(s.from, s.over, startTime);
  };

  const onPointerDown = (e: React.PointerEvent, slug: string, from: number) => {
    if (e.button !== 0 || e.pointerType === "touch" || start.current) return;
    if ((e.target as Element).closest("button, input, [role=menu]")) return;
    start.current = {
      slug,
      from,
      y: e.clientY,
      scroll: listRef.current?.scrollTop ?? 0,
      aktif: false,
    };
    lastY.current = e.clientY;
    const movement = (home: PointerEvent) => {
      const b = start.current;
      if (!b) return;
      lastY.current = home.clientY;
      if (!b.aktif) {
        if (Math.abs(home.clientY - b.y) < THRESHOLD) return;
        b.aktif = true;
        document.documentElement.dataset.surukleme = "";
        window.getSelection()?.removeAllRanges();
      }
      compute();
      scrollOnEdge();
    };
    const release = () => finish(false);
    const giveUp = () => finish(true);
    const key = (home: KeyboardEvent) => {
      if (home.key !== "Escape" || !start.current?.aktif) return;
      home.preventDefault();
      home.stopPropagation();
      giveUp();
    };
    window.addEventListener("pointermove", movement);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", giveUp);
    window.addEventListener("blur", giveUp);
    window.addEventListener("keydown", key, true);
    clear.current = () => {
      window.removeEventListener("pointermove", movement);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", giveUp);
      window.removeEventListener("blur", giveUp);
      window.removeEventListener("keydown", key, true);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      delete document.documentElement.dataset.surukleme;
      clear.current = () => {};
    };
  };

  /** i. satırın şu anki kayması (px) ve geçişsiz mi. */
  const itemShift = (slug: string, i: number): { y: number; anlik: boolean } => {
    if (snapTo && snapTo[slug] !== undefined) return { y: snapTo[slug]!, anlik: true };
    if (suruk) {
      if (slug === suruk.slug) return { y: suruk.dy, anlik: true };
      return { y: betweenShift(i, suruk.from, suruk.over), anlik: false };
    }
    return { y: 0, anlik: false };
  };

  const activeOrder = activeSlug ? order.indexOf(activeSlug) : -1;
  const interaction = !!(suruk || snapTo || settling);
  const activeShift =
    activeOrder >= 0 ? itemShift(activeSlug!, activeOrder) : { y: 0, anlik: false };

  return (
    <div
      ref={listRef}
      className="relative flex flex-col gap-0.5 overflow-y-auto pb-2 select-none"
      onDragStart={(e) => e.preventDefault()}
    >
      <NavIndicator
        grup="proje"
        className="inset-x-0"
        sira={!showProjects ? -1 : activeSlug ? activeOrder + 1 : 0}
        scroll={interaction ? activeShift.y : undefined}
        anlik={interaction && activeShift.anlik}
      />
      <NavItem
        href={href()}
        sira={0}
        active={showProjects && !activeSlug}
        icon={
          <span
            className="text-muted-foreground flex size-4 shrink-0 items-center justify-center"
            aria-hidden
          >
            <LayoutGrid className="size-4" strokeWidth={1.5} />
          </span>
        }
        label={t.tumu}
        highlighted={!!unread[GENERAL]}
        extra={dot(GENERAL)}
      />
      {order.map((slug, i) => {
        const p = bySlug.get(slug);
        if (!p) return null;
        const { y, anlik: instant } = itemShift(slug, i);
        const dragging = suruk?.slug === slug;
        const active = showProjects && activeSlug === slug;
        return (
          <div
            key={p.id}
            data-proje-satir={slug}
            onPointerDown={(e) => onPointerDown(e, slug, i)}
            onKeyDown={(e) => {
              if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              if ((e.target as Element).closest("input")) return;
              e.preventDefault();
              moveWithKeyboard(i, e.key === "ArrowUp" ? -1 : 1);
            }}
            className={cn(
              "relative rounded-lg",
              !instant && "transition-transform duration-(--sure-orta) ease-out",
              dragging && [
                "ring-border z-10 cursor-grabbing shadow-[0_4px_12px_-2px_rgb(0_0_0/0.14),0_1px_2px_rgb(0_0_0/0.08)] ring-1",
                active ? "bg-sidebar-active" : "bg-sidebar-hover",
              ],
            )}
            style={y ? { transform: `translateY(${y}px)` } : undefined}
          >
            <ProjectName
              slug={p.slug}
              ad={p.name}
              badge={<Badge p={p} />}
              tasi={{
                up: i > 0 ? () => moveWithKeyboard(i, -1) : null,
                down: i < order.length - 1 ? () => moveWithKeyboard(i, 1) : null,
              }}
            >
              <NavItem
                sira={i + 1}
                href={href(p.slug)}
                active={active}
                icon={<Badge p={p} />}
                label={p.name}
                describedBy="proje-tasima-ipucu"
                highlighted={!!unread[p.slug]}
                extra={dot(p.slug)}
              />
            </ProjectName>
          </div>
        );
      })}
      <span id="proje-tasima-ipucu" className="sr-only">
        {t.movingHint}
      </span>
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
