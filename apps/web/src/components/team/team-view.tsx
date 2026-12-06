"use client";
// Ana ekranın sağ yarısı: altı çalışan kartı 2 sütun × 3 satır; ızgarada her kartta canlı ajan yüzü.
// Başlığa tıklanan terminal tam boy olur, Esc (ya da başlık) geri döndürür. Terminaller hep bağlı
// kalır; büyütmede yalnızca konumları değişir (yeniden bağlanmaz).
import { ModelLabel } from "@/components/model-label";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { mobileTerminalDirection } from "@/lib/mobile-terminal";
import { useMobile } from "@/lib/use-mobile";
import type { TaskCourse } from "@workspace/shared";
import type { MemberActivity } from "@/lib/workshop/status";
import { idleInfo, progress, cardState, roleTasks } from "@/lib/team-card";
import { terminalBadge, type Badge } from "@/lib/terminal-badge";
import { useVoiceMode } from "@/components/voice/voice-mode-provider";
import { useMobileView } from "@/components/voice/mobile-view";
import { AgentFace, useAgentFace } from "@/components/face/agent-face";
import {
  drawLine,
  cardPhase,
  drawPing,
  frameSubscriberCount,
  useFrameAnimation,
} from "@/components/face/frame-clock";
import { STATUS, faceIdle, faceStatus, type FaceStatus } from "@/components/face/face-state";
import { WorkCounter } from "./work-counter";
import { isLive, statusColor, waitingForUser } from "./status-color";
import { HelperMarker } from "./helper-mark";
import { useTeamActivity, type ContextIndicator } from "./use-team-activity";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { useLiveRoleLabels } from "@/components/first-setup";
import { useLeavingRoles } from "@/lib/team-roster";
import type { PaneState } from "./terminal-pane";
import { TEAM_FOCUS_EVENT, useMeetingEvent } from "@/components/pending-stream";
import { shortWaiting, pendingOfRole, type TeamPending } from "@/lib/team-pending";
import { PendingWindow, visiblePending, CardPending, useCardAnswer } from "./card-pending";
import { ContextRing } from "./context-ring";
import { IdleBody } from "./idle-body";
import { StepList, WorkerBody } from "./worker-body";
import { ContextView, lastMeasurementText } from "./context-view";
import { CardLayer } from "./card-layer";
import { useProgress } from "./use-progress";
import { fakeTeam, fakeTeamScenario } from "@/lib/team-fake";
import { showsTerminal, useCardView, type CardView } from "@/lib/card-view";
import { CardSummary } from "./card-summary";

const TerminalPane = dynamic(() => import("./terminal-pane").then((m) => m.TerminalPane), {
  ssr: false,
});

export interface TeamRoleView {
  id: string;
  label: string;
  model: string;
}

interface TeamViewProps {
  roles: TeamRoleView[];
  port: number;
  initialExpanded?: string | undefined;
  /** Büyütmeden odaklanılacak terminal (ofis üye kartındaki "Terminale git"). */
  initialFocus?: string | undefined;
  /** Kullanıcıyı bekleyen çalışan işleri, ilk boyama için (sonra canlı). */
  bekleyenler?: TeamPending[];
}

/**
 * Telefonda ızgara gizli: terminal bağlantıları ve etkinlik yoklaması hiç başlamaz. ?terminal / ?odak
 * ile gelindiyse (ofis üye kartı "Terminale git") o üyenin tek terminal sayfasına geçilir.
 */
export function TeamView(props: TeamViewProps) {
  const mobile = useMobile();
  const router = useRouter();
  const direction = mobile
    ? mobileTerminalDirection(props.initialExpanded ?? props.initialFocus, props.roles)
    : null;
  useEffect(() => {
    if (direction) router.replace(direction);
  }, [direction, router]);
  if (mobile !== false) return null;
  return <TeamGrid {...props} />;
}

/**
 * Başlıktaki canlı durum: durum renginde küçük nokta + kısa etiket (zemin yok, sakin). İş sürerken
 * ve onay beklerken nokta yumuşakça nabız atar; etiket değişince bulanıktan netleşir.
 */
function StatusBadge({
  kind: type,
  label: label,
  text: text,
  sira: order,
  calm = false,
}: {
  kind: Badge["kind"] | FaceStatus;
  label: string;
  text: string;
  sira: number;
  /** Boşta/kapalı kart: etiket sönük gri. */
  calm?: boolean;
}) {
  const color = statusColor(type);
  const pulse = isLive(type) || waitingForUser(type);
  return (
    <span
      data-rozet={type}
      title={text}
      className={cn(
        "inline-flex shrink-0 items-center gap-2 text-[12px] tracking-[-0.005em] transition-colors duration-(--sure-yuzey) ease-out",
        calm && "text-terminal-muted",
      )}
      style={calm ? undefined : { color }}
    >
      <span className="relative flex size-1.5" aria-hidden>
        {pulse && !calm && <PingRing color={color} sira={order} />}
        {/* Bekliyor: içi boş halka (iş sürüyor ama tur bitti); öteki hâller dolu nokta. */}
        <span
          className="relative size-1.5 rounded-full"
          style={
            type === "waiting" && !calm
              ? { boxShadow: `inset 0 0 0 1.5px ${color}` }
              : { background: color }
          }
        />
      </span>
      <span key={label} className="animate-rozet whitespace-nowrap">
        {label}
      </span>
    </span>
  );
}

/** Rozet noktasının nabız halkası (eski animate-ping, 1,8 sn); kare saatiyle çizilir. */
function PingRing({ color: color, sira: order }: { color: string; sira: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrameAnimation(ref, drawPing, true, cardPhase(order));
  return (
    <span
      ref={ref}
      className="absolute inset-0 rounded-full opacity-50 will-change-transform"
      style={{ background: color }}
    />
  );
}

/** Büyütülmüş terminalin ekran kenarından payı (px, `inset-3`) ve fareyle kapanış süresi (ms). */
const LARGE_SHARE_PX = 12;
const EXIT_MS = 200;

/** Kartın tetikleyicisinin yanında açılan katman. */
type LayerType = "adim" | "baglam";

/** Işık katmanının sönme süresi (ms); globals.css `--sure-yuzey` ile aynı. */
const LIGHT_FADE_MS = 340;

/** `acik` kapandıktan sonra `ms` boyunca daha doğru kalır: sönen öğenin hareketi yarıda kesilmez. */
function useDelayedClose(open: boolean, ms: number): boolean {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) return;
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, ms]);
  return open || mounted;
}

/**
 * Üst kenarda gezen ışık: 1 px çizgi, altında yumuşak ışıma; kare saatiyle çizilir. Kart sırasına
 * göre fazı kayar, böylece yan yana kartların ışığı aynı anda süpürmez. Az hareket tercihinde çizilmez.
 */
function WorkLight({ etkin: active, sira: order }: { etkin: boolean; sira: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrameAnimation(ref, drawLine, active, cardPhase(order));
  return (
    <span
      ref={ref}
      className="kart-isik-gezen block h-px w-[34%] opacity-0 will-change-transform"
    />
  );
}

/**
 * Kartın ışığı: durumun renginde, yüzün arkasından yayılır; iş sürerken üst kenarda ince iz ve gezen
 * ışık, onay bekleyende sabit çizgi. Katman hep yerindedir: araç değişince yeniden kurulmaz, yalnız
 * rengi geçer (yanıp sönme yok); boşta, hata ve kapalıyken görünmez. "Bitti" anında bir kez yeşil
 * yanıp söner.
 */
function CardLight({ kind: type, sira: order }: { kind: Badge["kind"] | FaceStatus; sira: number }) {
  const live = isLive(type);
  const waiting = waitingForUser(type);
  const done = type === "bitti";
  const open = live || waiting;
  // Sönerken son ışıklı durumun rengi kalır (boşta rengine dönerek sönmez).
  const target = statusColor(type);
  const [color, setColor] = useState(target);
  if ((open || done) && color !== target) setColor(target);
  const roams = useDelayedClose(live, LIGHT_FADE_MS);
  return (
    <span
      aria-hidden
      data-etkinlik-cizgisi={type}
      data-acik={open || undefined}
      data-bitti={done || undefined}
      className="kart-isik pointer-events-none absolute inset-0"
      style={{ "--kart-isik": color } as CSSProperties}
    >
      {/* Büyütülmüş kartta terminal yazısının arkasına ışık düşmez. */}
      <span data-acik={live || undefined} className="kart-isik-kenar absolute inset-x-0 top-0 h-5">
        <span className="kart-isik-iz absolute inset-x-0 top-0 h-px" />
        <WorkLight etkin={roams} sira={order} />
      </span>
    </span>
  );
}

/** "5 dk bekliyor": kartın sağ altında, onay renginde; yarım dakikada bir tazelenir. */
function WaitingDuration({ time: time }: { time: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return (
    <span
      data-bekleme-suresi
      className="text-[11px] leading-none font-medium tracking-[-0.005em] whitespace-nowrap text-terminal-onay tabular-nums"
    >
      {shortWaiting(time, now)}
    </span>
  );
}

function TeamGrid({
  roles: serverRoles,
  port,
  initialExpanded,
  initialFocus,
  bekleyenler: pending,
}: TeamViewProps) {
  const roles = useLiveRoleLabels(serverRoles);
  // Kart görünümü (Ayarlar > Tema > Çalışan kartları); değişince kartlar anında yeniden çizilir.
  const view = useCardView();
  const [expanded, setExpanded] = useState<string | null>(initialExpanded ?? null);
  const voiceOpen = useVoiceMode().durum !== "kapali";
  const mobile = useMobileView();
  const firstFocus = initialExpanded ?? initialFocus ?? "";
  const [focus, setFocus] = useState<{ id: string; n: number }>({
    id: firstFocus,
    n: firstFocus ? 1 : 0,
  });
  // Odaklanan terminal görünür alana kaydırılır ve kısa süre vurgulanır (tam ekran açılmaz).
  const [emphasis, setEmphasis] = useState(initialFocus ?? "");
  useEffect(() => {
    if (!initialFocus) return;
    document
      .querySelector(`[data-terminal-pane="${initialFocus}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const t = window.setTimeout(() => setEmphasis(""), 1600);
    return () => window.clearTimeout(t);
  }, [initialFocus]);
  // Üst çubuktaki "çalışan izin istiyor" düğmesi: karta kaydırır, vurgular ve klavye odağını verir.
  useEffect(() => {
    const handleFocus = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const el = document.querySelector<HTMLElement>(`[data-terminal-pane="${id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      el.focus({ preventScroll: true });
      setEmphasis(id);
      window.setTimeout(() => setEmphasis((v) => (v === id ? "" : v)), 1600);
    };
    window.addEventListener(TEAM_FOCUS_EVENT, handleFocus);
    return () => window.removeEventListener(TEAM_FOCUS_EVENT, handleFocus);
  }, []);
  // Kullanıcıyı bekleyenler (canlı); "Yanıtla" ile açılan tam kart penceresi.
  // ?sahte=1: koordinatörsüz deneme (lib/ekip-sahte.ts); terminaller bağlanmaz.
  const [fake] = useState(() =>
    typeof window === "undefined" ? null : fakeTeamScenario(window.location.search),
  );
  // Sahte modda deneme betiği bir kartın bağlam ölçümünü dışarıdan değiştirebilir (canlı değişim kanıtı).
  const [fakeContext, setFakeContext] = useState<Record<string, ContextIndicator>>({});
  const fakeData = useMemo(() => {
    if (!fake) return null;
    const v = fakeTeam(fake);
    return { ...v, baglamlar: { ...v.baglamlar, ...fakeContext } };
  }, [fake, fakeContext]);
  useEffect(() => {
    if (!fake) return;
    const w = window as {
      __frameSubscriberCount?: () => number;
      __fakeContext?: (id: string, g: ContextIndicator) => void;
    };
    w.__frameSubscriberCount = frameSubscriberCount;
    w.__fakeContext = (id, g) => setFakeContext((o) => ({ ...o, [id]: g }));
  }, [fake]);
  const liveTeam = useMeetingEvent({ count: 0, items: [], team: pending ?? [] }).team ?? [];
  const team = fakeData?.bekleyenler ?? liveTeam;
  const [win, setWindow] = useState<TeamPending | null>(null);
  const openWindow = win && team.some((b) => b.anahtar === win.anahtar) ? win : null;
  const reply = useCallback((b: TeamPending) => setWindow(b), []);
  const [states, setStates] = useState<Record<string, PaneState>>({});
  const live = useTeamActivity(roles);
  const { members: members, baglamlar: contexts } = fakeData ?? live;
  // İş defterindeki adımlar (adım x/y): rol → iş.
  const liveTasks = useProgress(!fakeData);
  const fakeTasks = useMemo(() => (fakeData ? roleTasks(fakeData.tasks) : null), [fakeData]);
  const tasks = fakeTasks ?? liveTasks;
  const restarts = useRef<Record<string, () => void>>({});
  // Bir kez bağlanmış terminalin yeniden bağlanması "yenileniyor"dur; ilk açılış değil.
  const [becameConnected, setBecameConnected] = useState<Record<string, true>>({});

  // Fareyle kapatılan terminal kartının yerine geri küçülür (200 ms), sonra ızgaraya döner.
  const [closing, setClosingId] = useState<string | null>(null);
  const shutdown = useRef(0);
  const open = useRef(expanded);
  useEffect(() => {
    open.current = expanded;
  }, [expanded]);
  useEffect(() => () => window.clearTimeout(shutdown.current), []);
  const softClose = useCallback((id: string) => {
    window.clearTimeout(shutdown.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setExpanded(null);
      return;
    }
    setClosingId(id);
    shutdown.current = window.setTimeout(() => {
      setExpanded((cur) => (cur === id ? null : cur));
      setClosingId(null);
    }, EXIT_MS);
  }, []);

  // Esc büyütülmüş terminalden çıkar; terminale (Claude Code'a) ulaşmaz. Klavye eylemi
  // canlandırılmaz: anında kapanır.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      window.clearTimeout(shutdown.current);
      setClosingId(null);
      setExpanded(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [expanded]);

  // Kartlar memo'lu: geri çağrılar sabit kalır, kart yalnız kendi verisi değişince çizilir.
  const toggle = useCallback(
    (id: string) => {
      if (open.current === id) softClose(id);
      else {
        window.clearTimeout(shutdown.current);
        setClosingId(null);
        setExpanded(id);
      }
      setFocus((f) => ({ id, n: f.n + 1 }));
    },
    [softClose],
  );
  const onState = useCallback((id: string, s: PaneState) => {
    if (s === "acik") setBecameConnected((b) => (b[id] ? b : { ...b, [id]: true }));
    setStates((p) => (p[id] === s ? p : { ...p, [id]: s }));
  }, []);
  const onRestartRef = useCallback((id: string, fn: () => void) => {
    restarts.current[id] = fn;
  }, []);
  const newConversation = useCallback((id: string) => restarts.current[id]?.(), []);
  // Kart katmanı (adım listesi / bağlam dökümü): bütün ekipte aynı anda tek katman açık kalır.
  const [layer, setLayer] = useState<{ id: string; kind: LayerType } | null>(null);
  const changeLayer = useCallback((id: string, type: LayerType | null) => {
    setLayer((k) => (type === null ? (k?.id === id ? null : k) : { id, kind: type }));
  }, []);

  return (
    // Terminal sütunu 560 px'ten genişse 2 sütun × 3 satır, değilse tek sütun; yan yana düzende
    // satırlar yüksekliği eşit paylaşır ama kart 184 px'in altına ezilmez (1366×768'de üç satır
    // kesilmeden sığar; kısa kartta iş başlığı ve adım kutusu daralır), sığmazsa sütun kaydırılır. Alt alta düzende her hücre 45vh.
    // Ekip 8'den kalabalıksa (Ayarlar'dan 12'ye kadar) geniş sütunda 3'lü dizilir: 12 kart 1080p'de kaydırmadan sığar.
    <div
      data-team-grid={roles.length}
      data-card-view={view}
      className={cn(
        "grid min-h-0 grid-cols-1 gap-3 @min-[560px]/term:grid-cols-2 @min-[720px]/ana:h-full @min-[720px]/ana:auto-rows-[minmax(184px,1fr)]",
        roles.length > 8 && "@min-[840px]/term:grid-cols-3",
      )}
    >
      {roles.map((r, i) => (
        <TeamCard
          key={r.id}
          role={r}
          sira={i}
          port={port}
          view={view}
          buyuk={expanded === r.id}
          closing={closing === r.id}
          layer={layer?.id === r.id ? layer.kind : null}
          changeLayer={changeLayer}
          // Başka kart büyütülmüşken ya da telefonda sesli mod perdesi açıkken bu kartın yüzü görünmez.
          idle={faceIdle({ voiceOpen, mobile, growing: expanded, id: r.id })}
          highlighted={emphasis === r.id}
          status={fakeData?.durumlar[r.id] ?? states[r.id] ?? "baglaniyor"}
          fake={!!fakeData}
          yenileniyor={(states[r.id] ?? "baglaniyor") === "baglaniyor" && !!becameConnected[r.id]}
          member={members[r.id]}
          context={contexts[r.id]}
          task={tasks[r.id]}
          pending={pendingOfRole(team, r.id)}
          reply={reply}
          odak={focus.id === r.id ? focus.n : 0}
          toggle={toggle}
          onState={onState}
          onRestartRef={onRestartRef}
          newConversation={newConversation}
        />
      ))}
      <PendingWindow b={openWindow} onClose={() => setWindow(null)} />
      {expanded && (
        <div
          data-kapaniyor={closing ? "" : undefined}
          className="kart-perde animate-ortu fixed inset-0 z-40 bg-black/40"
          onClick={() => softClose(expanded)}
          aria-hidden
        />
      )}
    </div>
  );
}

/** Izgaradaki tek çalışan kartı: başlık, canlı yüz, adım akışı, bağlam, yardımcılar ve süre. */
const TeamCard = memo(function TeamCard(p: {
  role: TeamRoleView;
  sira: number;
  port: number;
  /** Izgaradaki görünüm: ayrıntılı kart, terminal ve özet, yalnız terminal. */
  view: CardView;
  buyuk: boolean;
  closing: boolean;
  idle: boolean;
  highlighted: boolean;
  status: PaneState;
  /** Sahte veri: terminal bağlanmaz. */
  fake: boolean;
  yenileniyor: boolean;
  member: MemberActivity | undefined;
  context: ContextIndicator | undefined;
  /** İş defterindeki işi (adım x/y); yoksa undefined. */
  task: TaskCourse | undefined;
  /** Bu çalışanın kullanıcıyı bekleyen işi (izin, soru, onay kartı). */
  pending: TeamPending | undefined;
  reply: (b: TeamPending) => void;
  odak: number;
  toggle: (id: string) => void;
  onState: (id: string, s: PaneState) => void;
  onRestartRef: (id: string, fn: () => void) => void;
  newConversation: (id: string) => void;
  /** Bu kartın açık katmanı (TeamView tutar: aynı anda tek katman). */
  layer: LayerType | null;
  changeLayer: (id: string, type: LayerType | null) => void;
}) {
  const { role: r, buyuk: big, member } = p;
  // Kartta canlı terminal (karma / yalnız terminal): gövde terminaldir, büyütme başlıktan yapılır.
  const termView = !big && showsTerminal(p.view);
  const mixed = termView && p.view === "karma";
  const leaving = useLeavingRoles().includes(r.id);
  const badge = terminalBadge(p.status, member, p.yenileniyor);
  // Yüzün gösterdiği hâl (iş bitince kısa "bitti"); başlık ve üst ışık da onu izler.
  const face = useAgentFace(faceStatus(badge.kind, p.status === "kopuk"));
  const done = face === "bitti";
  const visibleType = done ? face : badge.kind;
  const label = done ? STATUS.bitti.etiket : badge.label;
  // Bekleyen iş: kartta soru ve cevap düğmeleri (1/2/3), altta ne zamandan beri beklediği.
  const pending = visiblePending(p.pending, badge.kind);
  const waiting = !big && (!!pending || waitingForUser(badge.kind));
  // Terminal görünümünde cevap terminalin kendisinden verilir (1/2/3 tuşları terminale gider).
  const answer = useCardAnswer(waiting && !termView ? pending : undefined);
  const waitingTime = pending?.time ?? member?.action?.time;
  const reply = () => (pending ? p.reply(pending) : p.toggle(r.id));
  // Kartın hâli: yalnız çalışan ve bekleyen kart canlıdır; boşta ve kapalı kart durağan ve sönük.
  const state = cardState(face, waiting);
  const calm = !big && (state === "bosta" || state === "kapali");
  // Terminal görünümünde zemin terminalin zeminidir (boştaki sönük zemin terminalle uyuşmaz).
  const calmBg = calm && !termView;
  const closed = !big && state === "kapali";
  // Tetikleyicisinin yanında açılan katman: adım listesi ya da bağlam dökümü (büyütülünce kapanır).
  const openLayer = big || (p.layer === "adim" && state !== "calisiyor") ? null : p.layer;
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  // Tetikleyiciye yeniden tıklama aç/kapa yapar; diğer tetikleyici katmanı değiştirir.
  const toggleLayer = (type: LayerType, el: HTMLElement) => {
    setTrigger(el);
    p.changeLayer(r.id, openLayer === type ? null : type);
  };
  // Dışarı tıklama katmanı kapatır; tıklama bu kartın boş yerindeyse aynı tıklama terminal açmaz.
  const cardRef = useRef<HTMLElement>(null);
  const swallowed = useRef(0);
  const closeLayer = (target?: EventTarget | null) => {
    if (target instanceof Node && cardRef.current?.contains(target)) swallowed.current = Date.now();
    p.changeLayer(r.id, null);
  };
  const cardColor = statusColor(visibleType);
  // Büyüyen terminal tıklanan kartın merkezinden açılır ve oraya kapanır.
  const [origin, setOrigin] = useState<string>();
  const openUp = (el: HTMLElement) => {
    const k = el.getBoundingClientRect();
    setOrigin(`${k.left + k.width / 2 - LARGE_SHARE_PX}px ${k.top + k.height / 2 - LARGE_SHARE_PX}px`);
    p.toggle(r.id);
  };
  return (
    <section
      ref={cardRef}
      data-terminal-pane={r.id}
      data-kapaniyor={big && p.closing ? "" : undefined}
      // Izgarada kartın her yeri tek tıkla terminali açar; büyükken başlık küçültür. Kartta terminal
      // varken tıklama terminale gider (yazılabilir); büyütme başlıktan.
      role={big || termView ? undefined : "button"}
      tabIndex={big || termView ? undefined : 0}
      aria-label={
        big || termView
          ? undefined
          : waiting
            ? `${r.label}: ${pending?.summary ?? badge.text}`
            : teamExtraText.openNamedTerminal(r.label)
      }
      onClick={
        big || termView
          ? undefined
          : (e) => {
              // Katmanı kapatan dışarı tıklaması terminal açmaz.
              if (Date.now() - swallowed.current < 1500) {
                swallowed.current = 0;
                return;
              }
              openUp(e.currentTarget);
            }
      }
      onKeyDown={
        big || termView
          ? undefined
          : (e) => {
              if (waiting && /^[1-9]$/.test(e.key)) {
                const i = Number(e.key) - 1;
                if (answer.buttons[i]) {
                  e.preventDefault();
                  answer.select(i);
                }
                return;
              }
              // İçteki düğmede Enter/Boşluk o düğmenin işidir (kartı açmaz).
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openUp(e.currentTarget);
              }
            }
      }
      style={big ? { transformOrigin: origin } : undefined}
      className={cn(
        // İnce kenar (saç teli), küçük köşe, katmanlı gölge ve üst kenarda hafif ışık; üzerine gelince
        // kenar belirginleşir, basınca hafif çöker.
        "group @container/kart relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl ring-1 ring-inset",
        calmBg ? "bg-terminal-bg-bosta ring-(color:--terminal-halka-bosta)" : "bg-terminal-bg ring-(color:--terminal-halka)",
        // Kullanıcıyı bekleyen kart: bütün çevrede onay renginde halka, dışta nefes alan 3 px.
        closed && "[--terminal-bg-hover:var(--terminal-bg)]",
        waiting && "kart-bekliyor ring-terminal-onay/50",
        p.highlighted && "ring-ring ring-2",
        big
          ? // çerçevesiz pencerede başlık bandının (pencere düğmeleri) altından başlar
            "kart-buyu fixed inset-3 z-50 shadow-[0_12px_48px_rgb(0_0_0/0.45)] cercevesiz:top-(--guvenli-ust)"
          : termView
            ? // Terminalli kart basınca çökmez, zemini değişmez; bekleyen kartın dış halkası için çerçeve payı.
              "h-[45vh] shadow-(--terminal-golge) [outline:3px_solid_transparent] @min-[720px]/ana:h-auto"
            : "kart-etkilesim h-[45vh] cursor-pointer shadow-(--terminal-golge) focus-visible:ring-white/25 @min-[720px]/ana:h-auto",
      )}
    >
      {/* Boştaki kartta ışık katmanı hiç kurulmaz (durağan kart). */}
      {!calm && <CardLight kind={visibleType} sira={p.sira} />}
      <header
        className={cn(
          "relative z-20 flex shrink-0 items-center gap-2 px-4 pt-3 pb-1 text-[12px]",
          (big || termView) && "cursor-pointer",
        )}
        onClick={
          big
            ? (e) => {
                e.stopPropagation();
                p.toggle(r.id);
              }
            : termView
              ? () => cardRef.current && openUp(cardRef.current)
              : undefined
        }
        title={`${r.label} · @${r.id} · ${r.model}${big ? teamExtraText.shrinkEsc : ""}`}
      >
        <span
          className={cn(
            "text-[13px] font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-(--sure-yuzey)",
            calm ? "text-terminal-soft" : "text-terminal-fg",
          )}
        >
          {r.label}
        </span>
        <ModelLabel rol={r.id} className="text-terminal-muted" />
        {leaving && (
          // Ekipten çıkarıldı (Ayarlar'da sayı azaldı): işi bitince kart ve terminal kapanır.
          <span
            data-leaving
            title={teamExtraText.leavingHint}
            className="shrink-0 rounded-full border border-white/[0.14] px-1.5 py-[3px] text-[11px] leading-none whitespace-nowrap text-terminal-soft"
          >
            {teamExtraText.leaving}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <StatusBadge
            kind={visibleType}
            label={label}
            text={done ? label : badge.text}
            sira={p.sira}
            calm={calm}
          />
          {/* Yeni konuşma düğmesinin yeri hep ayrılı (rozet kaymaz); üzerine gelince yalnız belirir. */}
          <button
            type="button"
            title={teamExtraText.newConversation}
            className="pointer-events-none -mr-1 flex rounded-lg p-1 text-terminal-muted opacity-0 transition-[opacity,color,background-color] duration-(--sure-hizli) ease-out group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 hover:bg-white/[0.08] hover:text-terminal-fg"
            onClick={(e) => {
              e.stopPropagation();
              if (confirm(teamExtraText.newConversationApproval(r.label)))
                p.newConversation(r.id);
            }}
          >
            <RotateCcw className="size-3" />
          </button>
          {big && (
            <span className="p-1 text-terminal-muted" aria-hidden>
              <Minimize2 className="size-3" />
            </span>
          )}
          {termView && (
            <button
              type="button"
              data-kart-buyut
              title={`${teamExtraText.expand} — ${r.label}`}
              aria-label={teamExtraText.openNamedTerminal(r.label)}
              className="-mr-1 flex rounded-lg p-1 text-terminal-muted transition-[color,background-color] duration-(--sure-hizli) ease-out hover:bg-white/[0.08] hover:text-terminal-fg focus-visible:ring-1 focus-visible:ring-white/25 focus-visible:outline-none"
              onClick={(e) => {
                e.stopPropagation();
                if (cardRef.current) openUp(cardRef.current);
              }}
            >
              <Maximize2 className="size-3" />
            </button>
          )}
        </span>
      </header>
      {mixed && (
        <CardSummary
          state={state}
          ilerleme={progress(p.task, member)}
          fallbackText={badge.text}
          pendingText={pending?.summary}
          idle={idleInfo(member, p.task)}
          renk={cardColor}
          stepOpen={openLayer === "adim"}
          onStepToggle={(el) => toggleLayer("adim", el)}
          // Bağlam ve süre özet satırının sağında: alt satır kalkar, terminale yer kalır.
          aside={
            <>
              {!calm &&
                (waiting && waitingTime ? (
                  <WaitingDuration time={waitingTime} />
                ) : (
                  <WorkCounter bas={visibleType === "waiting" ? member?.waiting?.since : member?.turnStartedAt} />
                ))}
              <span className="flex pl-2">
                <ContextRing
                  token={p.context?.context}
                  acik={openLayer === "baglam"}
                  dim={calm}
                  onToggle={(el) => toggleLayer("baglam", el)}
                />
              </span>
            </>
          }
        />
      )}
      <div className="relative min-h-0 flex-1">
        {/* Ayrıntılı görünümde ızgarada terminal gizli ama bağlı kalır (çizilmez); büyütünce görünür. */}
        {!big && !termView && state === "bekliyor" && (
          <div className="kart-orta animate-ortu pointer-events-none absolute inset-0 z-10 flex flex-col justify-center px-4 pb-7">
            <CardPending
              text={badge.kind === "onay" ? teamExtraText.approvalWaiting : teamExtraText.cevapBekliyor}
              cevap={answer}
              onReply={reply}
              onTerminal={() => p.toggle(r.id)}
              face={
                <AgentFace
                  durum={face}
                  sira={p.sira}
                  idle={p.idle}
                  // Satırdaki yeri kartın gövdesiyle (cq: .kart-orta) 1366'da 56 px, 1920'de 96 px
                  // (yüz + 2 satır seçenek gövdeye taşmadan sığar); tuval satırın 16 px üstüne ve
                  // altına taşar, karakter yerleşimi büyütmeden iri durur.
                  className="kart-yuz-tonu -my-4 -mr-2 -ml-3 aspect-[6/5] h-[calc(clamp(48px,min(17cqw,calc(100cqh-118px)),80px)+32px)] shrink-0"
                />
              }
            />
          </div>
        )}
        {!big && !termView && state === "calisiyor" && (
          <WorkerBody
            ilerleme={progress(p.task, member)}
            fallbackText={badge.text}
            renk={cardColor}
            stepOpen={openLayer === "adim"}
            onStepToggle={(el) => toggleLayer("adim", el)}
            face={
              <AgentFace
                durum={face}
                sira={p.sira}
                idle={p.idle}
                // Köşede küçük: tuval zıplama payıyla karakterden büyük; başlığın sağında durur.
                className="-mt-2 -mr-2 aspect-[6/5] w-[clamp(60px,22cqw,116px)] shrink-0"
              />
            }
          />
        )}
        {calm && !termView && (
          <IdleBody
            kapali={closed}
            etiket={
              badge.kind === "yenileniyor"
                ? STATUS.yenileniyor.etiket
                : p.status === "kopuk"
                  ? teamExtraText.noConnection
                  : teamExtraText.toOpen
            }
            bilgi={idleInfo(member, p.task)}
          />
        )}
        {/* Sahte veride terminal bağlanmaz; terminal görünümünde deneme koordinatörüne bağlanır. */}
        {(!p.fake || showsTerminal(p.view)) && (
          <TerminalPane
            role={r.id}
            port={p.port}
            buyuk={big}
            hidden={!big && !termView}
            focusSignal={p.odak}
            onState={(s) => p.onState(r.id, s)}
            onRestartRef={(fn) => p.onRestartRef(r.id, fn)}
          />
        )}
      </div>
      {openLayer === "adim" && (
        <CardLayer baslik={teamExtraText.adimlar} trigger={trigger} width={360} onClose={closeLayer}>
          <StepList adimlar={p.task?.steps ?? []} renk={cardColor} />
        </CardLayer>
      )}
      {openLayer === "baglam" && (
        <CardLayer
          baslik={teamExtraText.baglam}
          ek={lastMeasurementText(p.context?.contextDump?.context)}
          trigger={trigger}
          width={320}
          onClose={closeLayer}
        >
          <ContextView
            rol={r.id}
            token={p.context?.context}
            dump={p.context?.contextDump}
            fake={p.fake}
          />
        </CardLayer>
      )}
      {/* Alt satır: solda bağlam halkası, ortada yardımcılar, sağda süre (ızgarada). */}
      {!big && !termView && (
        <span className="pointer-events-none absolute bottom-2.5 left-4 z-20 flex">
          <ContextRing
            token={p.context?.context}
            acik={openLayer === "baglam"}
            dim={calm}
            onToggle={(el) => toggleLayer("baglam", el)}
          />
        </span>
      )}
      {!big && !calm && !termView && <HelperMarker sayi={member?.helpers ?? 0} fable={member?.fableHelpers ?? 0} />}
      {!big && !calm && !termView && (
        <span className="pointer-events-none absolute right-4 bottom-3 z-10 flex">
          {waiting && waitingTime ? (
            <WaitingDuration time={waitingTime} />
          ) : (
            // Bekliyor: süre beklemenin başından (ağır işin başlaması, teslim anı).
            <WorkCounter bas={visibleType === "waiting" ? member?.waiting?.since : member?.turnStartedAt} />
          )}
        </span>
      )}
    </section>
  );
});
