"use client";
// Tek rol terminali: xterm.js ↔ koordinatördeki claude süreci (WebSocket). Boyut kutuya uyar.
// Akıcılık (terminal tasarımı A, 2026-10-10): Geist Mono önceden yüklenir, piksel bazlı yumuşak
// kaydırma (teker/dokunmatik), yeni çıktıda eski satırlar yukarı kayar ve yeni satır solarak belirir, imleç yalnız odakta yanıp söner, ▶ taraması yalnız fare üstündekinde ve
// boşta yapılır; gizli (başka terminal büyütülmüş) terminal çizilmez.
import { wsAddress } from "@workspace/shared";
import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { Play } from "lucide-react";
import { sendParts, logicalLines, commandsInLine, isDangerous } from "@/lib/command-line";
import { texts } from "@/lib/strings";
import { CURVE } from "@/lib/motion";
import "@xterm/xterm/css/xterm.css";
import { newLines } from "@/lib/terminal-stream";
import {
  step,
  flowStart,
  accumulate,
  snapTo,
  wheelPixel,
  type ScrollState,
} from "@/lib/terminal-scroll";
import { terminalTheme } from "@/lib/terminal-theme";
import { EDGE_DONE } from "../sidebar-controls";
import { cn } from "@/lib/utils";

export type PaneState = "baglaniyor" | "acik" | "kapali" | "kopuk";

/** Ekranda görünen bir komutun ▶ düğmesi (kutuya göre piksel konumu). */
interface CommandButton {
  anahtar: string;
  komut: string;
  x: number;
  y: number;
  h: number;
  /** Satır sonunda yer yok: yalnız ▶ ikonu. */
  kucuk: boolean;
}

const BUTTON_WIDTH = 74;
const ICON_WIDTH = 20;

/**
 * Izgarada (kartta terminal görünümü) daha çok satır sığsın: Claude Code'un altta sabit giriş kutusu
 * ve durum satırı kısa kartta yeri yemesin; büyütülünce okuma boyutu (rapor: 13,5/1,6).
 */
const TEXT = {
  izgara: { fontSize: 11, lineHeight: 1.3 },
  buyuk: { fontSize: 13.5, lineHeight: 1.6 },
};
// Kutu çizgisi (─) Geist Mono'da yok; DOM çiziminde yedekten gelir, aynı genişlikte Cascadia öne.
const FALLBACK_FONT = '"Cascadia Mono", Consolas, ui-monospace, monospace';
/** Yeni satırın solma süresi ve aynı anda en çok kaç örtü. */
const FADE_MS = 180;
const MAX_FADES = 3;
/** Yeni çıktı kaymasının süresi ve eğrisi (sonu yumuşak). */
const FLOW_MS = 200;
const FLOW_CURVE = CURVE.cikis;
/** Teker durunca kesrin en yakın satıra oturma gecikmesi. */
const SETTLING_MS = 140;
/** Font gecikirse terminal en geç bu sürede yedek fontla açılır. */
const FONT_WAIT_MS = 1500;

/** Geist Mono (layout.tsx, next/font) + yedekler. */
function fontFamily(): string {
  // next/font'un Arial tabanlı "… Fallback" ailesi atlanır: eksik glifler (─) dar çizilirdi.
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-geist-mono")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && !/fallback/i.test(x));
  return v.length ? `${v.join(", ")}, ${FALLBACK_FONT}` : FALLBACK_FONT;
}

/** Yazı tipi yüklenmeden terminal açılırsa hücre ölçüsü yanlış çıkar; önce yükle. */
function fontReady(family: string): Promise<unknown> {
  const load = document.fonts
    .load(`${TEXT.izgara.fontSize}px ${family}`)
    .then(() => document.fonts.load(`600 ${TEXT.izgara.fontSize}px ${family}`))
    .catch(() => undefined);
  return Promise.race([load, new Promise((r) => setTimeout(r, FONT_WAIT_MS))]);
}

/** Tarayıcı boştayken çalıştır (Electron/Chromium'da requestIdleCallback var). */
const idle = (fn: () => void) => {
  if (typeof window.requestIdleCallback === "function")
    window.requestIdleCallback(fn, { timeout: 300 });
  else setTimeout(fn, 0);
};

export function TerminalPane({
  role,
  port,
  focusSignal,
  onState,
  onRestartRef,
  onSendRef,
  buyuk: large = false,
  hidden = false,
}: {
  role: string;
  port: number;
  /** Değişince terminal odak alır (ör. büyütülünce). */
  focusSignal: number;
  onState: (state: PaneState) => void;
  onRestartRef: (restart: () => void) => void;
  /** Dışarıdan tuş göndermek için (telefondaki tuş çubuğu). */
  onSendRef?: (send: (data: string) => void) => void;
  /** Büyütülmüş görünüm: daha büyük yazı ve satır aralığı. */
  buyuk?: boolean;
  /** Başka bir terminal büyütülmüş: veri alınır ama çizilmez. */
  hidden?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const [buttons, setButtons] = useState<CommandButton[]>([]);
  const sendRef = useRef<(m: unknown) => void>(() => {});
  const cb = useRef({ onState });
  useEffect(() => {
    cb.current = { onState };
  });
  // Etki dışından erişilen terminal işlemleri (fare, yazı boyutu).
  const operation = useRef<{ over: (v: boolean) => void; measure: () => void }>({
    over: () => {},
    measure: () => {},
  });
  const textRef = useRef(large ? TEXT.buyuk : TEXT.izgara);
  const hiddenRef = useRef(hidden);
  const largeRef = useRef(large);

  useEffect(() => {
    const el = box.current;
    const outer = container.current;
    if (!el || !outer) return;
    let cancel = false;
    let clear: (() => void) | undefined;

    const start = (family: string) => {
      const t = new Terminal({
        theme: terminalTheme(),
        fontFamily: family,
        ...textRef.current,
        fontWeightBold: 600,
        cursorBlink: false,
        // Kaydırma burada piksel bazlı yapılır (kaydirma); xterm'in satır animasyonu kapalı.
        smoothScrollDuration: 0,
        scrollback: 5000,
        allowProposedApi: true,
      });
      const fit = new FitAddon();
      t.loadAddon(fit);
      t.open(el);
      term.current = t;

      let ws: WebSocket | null = null;
      let closed = false;
      let retry: ReturnType<typeof setTimeout> | undefined;
      const send = (m: unknown) => {
        if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
      };
      // Pencerenin sığabileceği boyut sunucuya bildirilir; çizim sunucunun belirlediği gerçek boyutla
      // yapılır (birden çok pencere açıksa en küçüğü). Satır sonları sürecin genişliğine göre gelir.
      let wanted: { cols: number; rows: number } | null = null;
      const sendSize = () => {
        if (wanted) send({ t: "r", c: wanted.cols, r: wanted.rows });
      };
      const measure = () => {
        if (el.clientWidth < 40 || el.clientHeight < 40) return;
        const d = fit.proposeDimensions();
        if (!d || !Number.isFinite(d.cols) || !Number.isFinite(d.rows)) return;
        if (wanted?.cols === d.cols && wanted.rows === d.rows) return;
        wanted = { cols: d.cols, rows: d.rows };
        sendSize();
      };

      // Ekranın kutuya göre konumu ve hücre boyutu (▶ düğmeleri ve solma örtüsü için).
      const geometry = () => {
        const xtermScreen = t.element?.querySelector<HTMLElement>(".xterm-screen");
        if (!xtermScreen || !t.cols || !t.rows) return null;
        const box = outer.getBoundingClientRect();
        const screen = xtermScreen.getBoundingClientRect();
        return { box, screen, w: screen.width / t.cols, h: screen.height / t.rows };
      };

      // Yeni satır solarak belirir: satırların üstüne zemin renginde, hızla kaybolan bir örtü.
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
      let overlaps = 0;
      const sol = (first: number, last: number) => {
        if (overlaps >= MAX_FADES || reducedMotion.matches || hiddenRef.current || document.hidden)
          return;
        const g = geometry();
        if (!g) return;
        const upper = Math.max(g.screen.top, g.box.top) - g.box.top;
        const top = g.screen.top - g.box.top + first * g.h;
        const sub = Math.min(g.screen.top + last * g.h, g.box.bottom) - g.box.top;
        if (sub <= Math.max(top, upper)) return;
        const o = document.createElement("div");
        o.setAttribute("aria-hidden", "true");
        o.dataset.solma = "";
        o.style.cssText = `position:absolute;pointer-events:none;left:${g.screen.left - g.box.left}px;width:${g.screen.width}px;top:${Math.max(top, upper)}px;height:${sub - Math.max(top, upper)}px;background:${t.options.theme?.background ?? "#1b1a19"}`;
        outer.appendChild(o);
        overlaps++;
        const a = o.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: FADE_MS,
          easing: CURVE.cikis,
          fill: "forwards",
        });
        // Pencere gizliyken animasyon durabilir; örtü her durumda süre dolunca kalkar.
        let done = false;
        const remove = () => {
          if (done) return;
          done = true;
          o.remove();
          overlaps--;
        };
        a.onfinish = a.oncancel = remove;
        setTimeout(remove, FADE_MS + 120);
      };
      // Yeni çıktı tamponu yukarı kaydırınca giriş kutusunun üstündeki eski satırlar, eski
      // yerlerinden yukarı kayarak yerine oturur (DOM satırları ayrı öğe; giriş kutusu kıpırdamaz).
      let flow = { px: 0, bas: 0 };
      const flowRemaining = () => {
        const p = Math.min(1, (performance.now() - flow.bas) / FLOW_MS);
        return flow.px * (1 - p) ** 3;
      };
      const scrollFlow = (sliding: number, limit: number) => {
        if (reducedMotion.matches || document.hidden || scrolling.hedef || scrolling.visible)
          return;
        const g = geometry();
        const lines = el.querySelector(".xterm-rows")?.children;
        if (!g || !lines || limit < 1) return;
        const px = flowStart(flowRemaining(), sliding, g.h);
        flow = { px, bas: performance.now() };
        for (let i = 0; i < lines.length; i++) {
          const r = lines[i] as HTMLElement;
          for (const a of r.getAnimations()) a.cancel();
          if (i >= limit) continue;
          r.animate([{ transform: `translateY(${px}px)` }, { transform: "translateY(0)" }], {
            duration: FLOW_MS,
            easing: FLOW_CURVE,
          });
        }
      };
      const write = (d: string) => {
        const b = t.buffer.active;
        const beforeCursor = b.baseY + b.cursorY;
        const beforeBase = b.baseY;
        t.write(d, () => {
          // Gizli terminalde ve ızgaradaki küçük terminallerde (kartta terminal görünümü) solma ve
          // kayma yok: her yazımda düzen ölçümü (getBoundingClientRect) birden çok terminalde pahalı.
          if (hiddenRef.current || !largeRef.current) return;
          const s = t.buffer.active;
          const r = newLines(
            { satir: (abs) => s.getLine(abs)?.translateToString(true) ?? "" },
            {
              beforeCursor,
              afterCursor: s.baseY + s.cursorY,
              viewportY: s.viewportY,
              baseY: s.baseY,
              rows: t.rows,
            },
          );
          if (!r) return;
          sol(r.first, r.son);
          const sliding = s.baseY - beforeBase;
          if (sliding > 0) scrollFlow(sliding, r.first);
        });
      };

      // Piksel bazlı kaydırma: teker/dokunmatik pikselleri birikir, tam satırlar xterm'e, kesir
      // .xterm-screen'in CSS kaydırmasına gider; her karede hedefe yaklaşır. Uygulama fareyi
      // izliyorsa (mouse tracking) ya da alternatif ekrandaysa olay xterm'e bırakılır.
      let scrolling: ScrollState = { hedef: 0, visible: 0 };
      let frame = 0;
      let settlingTime: ReturnType<typeof setTimeout> | undefined;
      const screenEl = () => t.element?.querySelector<HTMLElement>(".xterm-screen") ?? null;
      const draw = () => {
        frame = 0;
        scrolling = step(scrolling);
        const e = screenEl();
        if (e) e.style.transform = scrolling.visible ? `translateY(${scrolling.visible}px)` : "";
        if (scrolling.visible !== scrolling.hedef) frame = requestAnimationFrame(draw);
      };
      const advance = (r: { durum: ScrollState; satir: number }) => {
        scrolling = r.durum;
        if (r.satir) t.scrollLines(r.satir);
        if (!frame) frame = requestAnimationFrame(draw);
      };
      const isOurs = () =>
        !reducedMotion.matches &&
        t.modes.mouseTrackingMode === "none" &&
        t.buffer.active.type === "normal";
      const scroll = (deltaY: number) => {
        const g = geometry();
        if (!g) return;
        const b = t.buffer.active;
        advance(
          accumulate(scrolling, deltaY, g.h, {
            top: b.viewportY <= 0,
            atBottom: b.viewportY >= b.baseY,
          }),
        );
        clearTimeout(settlingTime);
        settlingTime = setTimeout(() => {
          const h = geometry()?.h;
          if (h) advance(snapTo(scrolling, h));
        }, SETTLING_MS);
      };
      const onWheel = (e: WheelEvent) => {
        if (e.ctrlKey || !isOurs()) return;
        e.preventDefault();
        e.stopPropagation();
        scroll(wheelPixel(e, geometry()?.h ?? 16, t.rows));
      };
      let touchY: number | null = null;
      const onTouchStart = (e: TouchEvent) => {
        touchY = e.touches.length === 1 && isOurs() ? e.touches[0]!.clientY : null;
      };
      const onTouchMove = (e: TouchEvent) => {
        if (touchY === null || e.touches.length !== 1) return;
        const y = e.touches[0]!.clientY;
        e.preventDefault();
        e.stopPropagation();
        scroll(touchY - y);
        touchY = y;
      };
      const onTouchEnd = () => {
        touchY = null;
      };
      el.addEventListener("wheel", onWheel, { capture: true, passive: false });
      el.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
      el.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });
      el.addEventListener("touchend", onTouchEnd, { capture: true });

      const connect = () => {
        cb.current.onState("baglaniyor");
        ws = new WebSocket(wsAddress(location, port, `/terminal/${role}`));
        ws.onopen = () => {
          t.reset();
          sendSize();
        };
        ws.onmessage = (e) => {
          const m = JSON.parse(String(e.data)) as
            | { t: "o"; d: string }
            | { t: "durum"; open?: boolean; acik?: boolean }
            | { t: "boyut"; c: number; r: number };
          if (m.t === "boyut") {
            if (m.c !== t.cols || m.r !== t.rows) t.resize(m.c, m.r);
          } else if (m.t === "o") {
            write(m.d);
          } else cb.current.onState((m.open ?? m.acik) ? "acik" : "kapali"); // alan 12: eski sunucu yalnız `acik` yollar
        };
        ws.onclose = () => {
          if (closed) return;
          cb.current.onState("kopuk");
          retry = setTimeout(connect, 2000);
        };
      };
      connect();

      const input = t.onData((d) => send({ t: "i", d }));
      sendRef.current = send;

      // Görünen satırlarda komut ara: yalnız fare bu terminalin üstündeyken, çizimden sonra boşta.
      let over = false;
      let scanTime: ReturnType<typeof setTimeout> | undefined;
      const scan = () => {
        if (!over) return;
        const g = geometry();
        if (!g) return;
        const { box, screen, w, h } = g;
        const b = t.buffer.active;
        const cursor = b.baseY + b.cursorY; // giriş satırında düğme çıkmaz
        const newValue: CommandButton[] = [];
        // Görünen satır sayısı (terminal kutudan büyük çizilebilir; boyutu sunucu belirler).
        const visible = Math.floor((Math.min(screen.bottom, box.bottom) - screen.top) / h);
        const rightLimit = Math.min(screen.right, box.right) - box.left - 6;
        const lines = logicalLines(b, b.viewportY - 1, b.viewportY + t.rows + 1, t.cols);
        lines.forEach((L, i) => {
          const lineCount = Math.max(1, Math.ceil(L.cells.length / t.cols));
          if (cursor >= L.first && cursor < L.first + lineCount) return;
          const found = commandsInLine(L.cells, {
            onceki: lines[i - 1]?.cells,
            sonraki: lines[i + 1]?.cells,
          });
          found.forEach((k, j) => {
            // Düğme komutun bittiği mantıksal satırın sonuna konur (metnin üstüne binmesin).
            const target = (k.devam && lines[i + 1]) || L;
            let last = target.cells.length;
            while (last > 0 && !target.cells[last - 1]!.ch.trim()) last--;
            const line = target.first + Math.floor(Math.max(0, last - 1) / t.cols);
            const column = last === 0 ? 0 : ((last - 1) % t.cols) + 1;
            const r = line - b.viewportY;
            if (r < 0 || r >= visible) return;
            const x = screen.left - box.left + column * w + 4 + j * (BUTTON_WIDTH + 4);
            // Sığmazsa yalnız ▶ ikonu; o da sığmazsa sağ kenara yaslanır.
            const small = x + BUTTON_WIDTH > rightLimit;
            newValue.push({
              anahtar: `${L.first}:${k.bas}:${k.komut}`,
              komut: k.komut,
              x: small ? Math.max(0, Math.min(x, rightLimit - ICON_WIDTH)) : x,
              y: screen.top - box.top + r * h,
              h,
              kucuk: small,
            });
          });
        });
        setButtons((old) =>
          old.length === newValue.length &&
          old.every(
            (d, i) =>
              d.anahtar === newValue[i]!.anahtar &&
              d.y === newValue[i]!.y &&
              d.x === newValue[i]!.x &&
              d.kucuk === newValue[i]!.kucuk,
          )
            ? old
            : newValue,
        );
      };
      const requestScan = () => {
        if (!over) return;
        clearTimeout(scanTime);
        scanTime = setTimeout(() => idle(scan), 120);
      };
      const render = t.onRender(requestScan);
      const scrolled = t.onScroll(requestScan);
      operation.current = {
        over: (v) => {
          over = v;
          if (v) requestScan();
          else {
            clearTimeout(scanTime);
            setButtons((old) => (old.length ? [] : old));
          }
        },
        measure: () => {
          t.options.fontSize = textRef.current.fontSize;
          t.options.lineHeight = textRef.current.lineHeight;
          measure();
        },
      };

      // Terminal boyutu en son boyut bildiren pencereye göre; odaklanan pencere boyutu geri alır.
      // İmleç yalnız odaklı terminalde yanıp söner (altı terminalin sürekli yeniden çizimi olmasın).
      const onFocus = () => {
        sendSize();
        t.options.cursorBlink = true;
      };
      const onBlur = () => {
        t.options.cursorBlink = false;
      };
      t.textarea?.addEventListener("focus", onFocus);
      t.textarea?.addEventListener("blur", onBlur);
      onRestartRef(() => send({ t: "yeni" }));
      onSendRef?.((d) => send({ t: "i", d }));

      let measureFrame = 0;
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(measureFrame);
        // Kenar çubuğu kayarken ölçme; animasyon bitince (KENAR_BITTI) bir kez ölçülür.
        if ("kenarHareket" in document.documentElement.dataset) return;
        measureFrame = requestAnimationFrame(measure);
      });
      ro.observe(el);
      const edgeDone = () => {
        cancelAnimationFrame(measureFrame);
        measureFrame = requestAnimationFrame(measure);
      };
      window.addEventListener(EDGE_DONE, edgeDone);
      // Tema değişince (tema-dugmesi) terminal renkleri yeni belirteçlerden okunur.
      const watchTheme = new MutationObserver(() => {
        t.options.theme = terminalTheme();
      });
      watchTheme.observe(document.documentElement, {
        attributeFilter: ["data-tema", "data-palet"],
      });

      return () => {
        closed = true;
        clearTimeout(retry);
        clearTimeout(scanTime);
        cancelAnimationFrame(measureFrame);
        render.dispose();
        scrolled.dispose();
        cancelAnimationFrame(frame);
        clearTimeout(settlingTime);
        el.removeEventListener("wheel", onWheel, { capture: true });
        el.removeEventListener("touchstart", onTouchStart, { capture: true });
        el.removeEventListener("touchmove", onTouchMove, { capture: true });
        el.removeEventListener("touchend", onTouchEnd, { capture: true });
        ro.disconnect();
        window.removeEventListener(EDGE_DONE, edgeDone);
        watchTheme.disconnect();
        input.dispose();
        t.textarea?.removeEventListener("focus", onFocus);
        t.textarea?.removeEventListener("blur", onBlur);
        ws?.close();
        t.dispose();
        term.current = null;
        operation.current = { over: () => {}, measure: () => {} };
      };
    };

    const family = fontFamily();
    void fontReady(family).then(() => {
      if (!cancel) clear = start(family);
    });
    return () => {
      cancel = true;
      clear?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rol/port sabit; geri çağrılar ref ile
  }, [role, port]);

  useEffect(() => {
    largeRef.current = large;
    textRef.current = large ? TEXT.buyuk : TEXT.izgara;
    operation.current.measure();
  }, [large]);

  useEffect(() => {
    hiddenRef.current = hidden;
  }, [hidden]);

  useEffect(() => {
    if (focusSignal > 0) term.current?.focus();
  }, [focusSignal]);

  const run = (command: string) => {
    if (isDangerous(command) && !confirm(texts.terminal.runApproval(command))) return;
    let wait = 0;
    for (const p of sendParts(command)) {
      wait += p.delayMs;
      setTimeout(() => sendRef.current({ t: "i", d: p.d }), wait);
    }
    term.current?.focus();
  };

  return (
    <div
      ref={container}
      className="relative h-full w-full"
      onPointerEnter={() => operation.current.over(true)}
      onPointerLeave={() => operation.current.over(false)}
    >
      {/* Üst kenarda 28 px yumuşak solma: eski satırlar başlığın altında kaybolur. Gizliyken
          display:none → xterm görünmediğini algılar ve çizmez (geri gelince tek seferde günceller). */}
      <div
        className={cn(
          "h-full w-full pt-1.5 pb-2 [-webkit-font-smoothing:antialiased] [mask-image:linear-gradient(to_bottom,transparent_0,#000_28px)]",
          // Izgarada (kartta terminal) yazı başlıktaki adla aynı hizada başlar; kaydırma çubuğu küçük
          // kartta gürültü yapmasın diye yalnız fare üstündeyken görünür (xterm.css katmansız olduğu
          // için katmanlı Tailwind kuralı ancak !important ile geçer).
          large
            ? "px-[18px]"
            : "px-4 [&_.xterm-scrollable-element>.scrollbar]:opacity-0! hover:[&_.xterm-scrollable-element>.scrollbar]:opacity-100!",
        )}
        style={hidden ? { display: "none" } : undefined}
      >
        {/* FitAddon ebeveynin padding'ini düşmez: xterm padding'siz iç kutuda. */}
        <div ref={box} className="h-full w-full overflow-hidden" />
      </div>
      {buttons.map((d) => (
        <button
          key={d.anahtar}
          type="button"
          data-komut-calistir={d.komut}
          title={texts.terminal.runHint(d.komut)}
          aria-label={texts.terminal.runHint(d.komut)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run(d.komut)}
          className="absolute z-10 flex items-center justify-center gap-1 rounded-md border border-white/15 bg-terminal-raised px-1.5 text-[11px] leading-none font-medium text-[#faf9f5] shadow-sm transition-colors hover:border-[#d97757]/60 hover:bg-[#3a2a22] hover:text-[#f0a27f]"
          style={{
            left: d.x,
            top: d.y + 1,
            height: Math.max(14, d.h - 2),
            width: d.kucuk ? ICON_WIDTH : undefined,
            paddingInline: d.kucuk ? 0 : undefined,
          }}
        >
          <Play className="size-2.5 fill-current" aria-hidden />
          {!d.kucuk && texts.terminal.run}
        </button>
      ))}
    </div>
  );
}
