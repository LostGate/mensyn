"use client";

// Ana ekranın sol yarısı: koordinatör Claude Code oturumu, Claude Desktop görünümlü sohbet olarak.
// Veri ws://<host>:<port>/sohbet'ten gelir (packages/shared/src/sohbet-ws.ts); ?sahte=1 ile sahte akış.
import { replaceIdsWithNames, useVisibleSetup } from "@/components/first-setup";
import { isTouch } from "@/lib/use-mobile";
import { COORDINATOR_CONTEXT_THRESHOLD, voiceMarksHide, wsAddress } from "@workspace/shared";
import { contextRatio } from "../ui/context-bar";
import { FlowStatus } from "../chat/stream-status";
import { WorkGroup } from "../chat/tool-steps";
import { TeamOpen, TeamGroup } from "../chat/team-row";
import { SidePanelProvider } from "../chat/side-panel";
import { chatSerif } from "../chat/font";
import { block } from "../chat/timeline";
import "../chat/chat.css";
import { StopButton } from "../chat/stop-button";
import dynamic from "next/dynamic";
import { ArrowDown, ArrowUp, ChevronRight, History, Loader2, ShieldAlert } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import type {
  ChatClientMessage,
  ChatPermission,
  ChatMode,
  ChatItem,
  ChatPrevious,
  ChatServerMessage,
} from "@workspace/shared";
import { dateTime } from "@/lib/format";
import { lazy, percent } from "@/lib/language";
import { texts } from "@/lib/strings";
import { coordinatorExtraText, chatExtraText } from "@/lib/strings-extra";
import {
  contextView,
  emptyState,
  chatReducer,
  chatPath,
  type ChatState,
} from "@/lib/chat-state";
import { fakeAnswer, fakeHistory, fakeVoiceStatus } from "@/lib/chat-fake";
import { cn } from "@/lib/utils";
import { type ClickAnchor, getAnchor, keepAnchor } from "@/lib/click-anchor";
import { setOpenChat, GENERAL, markRead } from "@/lib/unread";
import { writeLastProject } from "@/lib/last-project";
import { useModel } from "@/components/model-label";
import { modelDisplayName } from "@/lib/team-models";
import { filterCommand, findTrigger, applyTrigger } from "@/lib/text-trigger";
import { ChatMarkdown } from "../chat/markdown";
import { PendingChips, uploadFile, type PendingAttachment } from "../chat/attachments";
import { AnswerOperations, UserMessage } from "../chat/message-actions";
import { SuggestionMenu, suggestionValue, type Suggestion } from "../chat/suggestion-menu";
import { AttachmentMenu, ModeSelector, ModelSelector, nameFromId } from "../chat/text-selectors";
import { Visualizer, SpeechButton, SpeechLayer } from "../voice/speech-layer";
import { useMobileView } from "../voice/mobile-view";
import { useCardTransition } from "./card-transition";
import { ResultCard } from "./result-card";
import { QuestionCard } from "./question-card";
import { TaskLists } from "./task-lists";
import { Todos } from "./todos";
import { useVoiceMode, useVoiceFeatures } from "../voice/voice-mode-provider";
import { DictationButton } from "../dictation/dictation-button";
import { LiveDictation } from "../dictation/live-text";
import { useDictation } from "../dictation/use-dictation";
import type { SpeechStatus, SpeechMode } from "../voice/use-speech-mode";
import { MensynMark } from "../mensyn-mark";
import { accentClass } from "../status";

// Ses ayarları yalnızca istemcide (cihazdaki ayar, localStorage).
const VoiceSettings = dynamic(() => import("../voice/voice-settings").then((m) => m.VoiceSettings), {
  ssr: false,
});

const t = lazy(() => texts.sohbet);
/** Kayıt sırasında Enter: son parça bu süre içinde gelmezse kutudaki yazı gönderilir. */
const DICTATION_SEND_DELAY_MS = 3000;
/** ?sahte=1&ses=<durum> geçmişte değişince (pushState + popstate) sahte sesli mod açılır/kapanır. */
const watchAddress = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  return () => window.removeEventListener("popstate", cb);
};
type Connection = "baglaniyor" | "acik" | "kopuk";

// durum.eylem ham araç adıyla gelir; bilinenler (dile göre) eyleme çevrilir.
const actionText = (e: string | undefined) => (e ? (coordinatorExtraText.actions[e] ?? e) : t.yaziyor);

/**
 * ws bağlantısı (ya da sahte akış); koparsa 2 sn sonra yeniden bağlanır. Proje değişince eski
 * oturumun geçmişi temizlenir ve o projenin oturumuna (`/sohbet?proje=<slug>`) bağlanılır.
 */
/** Sohbetin yazma kutusuna doğru solması (bg-background örtüsü); kutunun üst kenar çizgisinin hemen üstünde durur. */
function BottomFade() {
  return (
    <span
      aria-hidden
      className="from-background pointer-events-none absolute inset-x-0 bottom-[calc(100%+1px)] h-7 bg-linear-to-t to-transparent"
    />
  );
}

// Yazma kutusunun odak görünümü (globals.css .yazma-kutusu:focus-within) zeminde de aynı.
const groundFocus =
  "group-focus-within/yk:border-[color-mix(in_oklch,var(--brand)_45%,var(--border-strong))] group-focus-within/yk:shadow-[0_0_0_3px_color-mix(in_oklch,var(--brand)_12%,transparent),var(--shadow-composer-focus)]";

/**
 * Sohbeti alta sabitler. Sonda alana sığmayan bir soru ya da izin kartı varsa (kart + bekleme satırı alandan
 * uzun) kartın başı görünür: soru ve düğmeler kesilmez. Kart sığıyorsa ya da çok yukarıda kaldıysa
 * en alt.
 */
function pinToBottom(el: HTMLElement) {
  const cards = el.querySelectorAll<HTMLElement>("[data-soru-karti], [data-izin-karti]");
  const card = cards[cards.length - 1];
  if (card) {
    const upper = card.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    const remaining = el.scrollHeight - upper;
    const gap = 12;
    if (remaining + gap > el.clientHeight && remaining < el.clientHeight * 1.6) {
      el.toggleAttribute("data-kart-sigmiyor", true);
      el.scrollTop = upper - gap;
      return;
    }
  }
  el.toggleAttribute("data-kart-sigmiyor", false);
  el.scrollTop = el.scrollHeight;
}

/**
 * Kart geçişinde yazma kutusunun zemini: üst kenar ve gövde --kart-kay kadar aşağıdan kayar (alt
 * köşeleri kırpılır), sabit alt kapak yuvarlak alt köşeleri çizer. Bitişte kutu kendi zeminine döner.
 */
function SlidingGround({ finish }: { finish: () => void }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <span
        className={cn(
          "bg-card shadow-composer border-border-input absolute inset-x-0 bottom-0 h-10 rounded-b-xl border border-t-0",
          groundFocus,
        )}
      />
      <span className="absolute -inset-x-6 -top-10 bottom-5 overflow-hidden">
        <span
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === "translate") finish();
          }}
          className={cn(
            "bg-card shadow-composer border-border-input absolute inset-x-6 top-10 -bottom-5 rounded-xl border",
            "[translate:0_var(--kart-kay,0px)] transition-[translate] duration-(--sure-yuzey) ease-cekmece [[data-anlik]_&]:transition-none",
            groundFocus,
          )}
        >
          <BottomFade />
        </span>
      </span>
    </span>
  );
}

const watchVisibility = (f: () => void) => {
  document.addEventListener("visibilitychange", f);
  return () => document.removeEventListener("visibilitychange", f);
};

/**
 * Sohbet görünürken okunmuş sayılır: kenar çubuğundaki noktası hiç çıkmaz, yeni öğe geldikçe okundu
 * yazılır (yeniden başlatmada ve telefonda da geçerli). Pencere gizliyken (simge durumu, telefon
 * kilitli) okunmaz; görünür olunca okunur.
 */
function useMarkRead(project: string | null, state: ChatState) {
  const visible = useSyncExternalStore(
    watchVisibility,
    () => document.visibilityState === "visible",
    () => false,
  );
  const key = project ?? GENERAL;
  // Geçmiş bu oturumdan geldiyse son öğeye kadar; henüz gelmediyse oturumun sonuna kadar okunur.
  const thisSession = (state.baglam?.project ?? null) === project;
  const lastId = thisSession ? state.ogeler.at(-1)?.id : undefined;

  useEffect(() => {
    setOpenChat(visible ? key : null);
    return () => setOpenChat(null);
  }, [visible, key]);

  useEffect(() => {
    if (visible) markRead(key, lastId);
  }, [visible, key, lastId]);
}

function useChat(port: number, project: string | null) {
  const [state, dispatch] = useReducer(chatReducer, emptyState);
  const [connection, setConnection] = useState<Connection>("baglaniyor");
  const sendRef = useRef<(m: ChatClientMessage) => void>(() => {});

  useEffect(() => {
    dispatch({ t: "gecmis", items: [], permissions: [], running: false });
    if (new URLSearchParams(location.search).has("sahte")) {
      let cancel = () => {};
      const init = setTimeout(() => {
        dispatch(fakeHistory());
        setConnection("acik");
      });
      sendRef.current = (m) => {
        if (m.t === "durdur") cancel();
        cancel = fakeAnswer(m, dispatch);
      };
      return () => {
        clearTimeout(init);
        cancel();
      };
    }
    let ws: WebSocket | null = null;
    let closed = false;
    // Akan parçalar kare başına bir kez işlenir: aynı karede gelen parçalar tek çizimde birleşir.
    const pending = new Map<string, string>();
    let frame = 0;
    const clear = () => {
      frame = 0;
      for (const [id, text] of pending) dispatch({ t: "parca", id, text: text });
      pending.clear();
    };
    const handleMessage = (m: ChatServerMessage) => {
      if (m.t === "parca") {
        pending.set(m.id, (pending.get(m.id) ?? "") + m.text);
        frame ||= requestAnimationFrame(clear);
        return;
      }
      // Sıra korunur: bekleyen parçalar, ardından gelen çerçeveden önce işlenir.
      if (pending.size) {
        cancelAnimationFrame(frame);
        clear();
      }
      dispatch(m);
    };
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      setConnection("baglaniyor");
      ws = new WebSocket(wsAddress(location, port, chatPath(project)));
      ws.onopen = () => setConnection("acik");
      ws.onmessage = (e) => {
        try {
          handleMessage(JSON.parse(String(e.data)) as ChatServerMessage);
        } catch {
          // bozuk çerçeve yok sayılır
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setConnection("kopuk");
        retry = setTimeout(connect, 2000);
      };
    };
    connect();
    sendRef.current = (m) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    return () => {
      closed = true;
      cancelAnimationFrame(frame);
      clearTimeout(retry);
      ws?.close();
    };
  }, [port, project]);

  const send = useCallback((m: ChatClientMessage) => sendRef.current(m), []);
  return { state, baglanti: connection, send };
}

/** Mesaj listesinin başında oturum bağlamı: proje renk noktası + ad (Genel nötr). */
function ContextSeparator({
  baglam: context,
}: {
  baglam: { project: string | null; name: string; color: string | null };
}) {
  return (
    <div
      data-baglam={context.project ?? "genel"}
      className="text-muted-foreground mx-auto flex w-full max-w-3xl items-center gap-3 px-6 pt-3 text-xs mobil:px-3"
    >
      <span className="bg-border h-px flex-1" aria-hidden />
      <span className="inline-flex items-center gap-2 font-medium">
        <span
          className={cn("size-1.5 rounded-full", accentClass(context.color ?? "neutral"))}
          aria-hidden
        />
        {t.oturum(context.name)}
      </span>
      <span className="bg-border h-px flex-1" aria-hidden />
    </div>
  );
}

/**
 * Yazma çubuğunda bağlam boyutu ("82k"; eşiği aşınca sarı: boşta kalınca özetlenip yenilenir) ve elle
 * "Yeni oturum" düğmesi (koordinatör çalışırken ya da özet sürerken pasif).
 */
function SessionCheck({
  token,
  calisiyor: running,
  suruyor: inProgress,
  onNew,
}: {
  token: number | undefined;
  calisiyor: boolean;
  suruyor: boolean;
  onNew: () => void;
}) {
  // Tek düğme: sohbet hafızasının doluluğu + tıklayınca yeni oturum. İpucu ikisini de söyler.
  const full = token ? coordinatorExtraText.memoryFull(percent(Math.round(contextRatio(token) * 100))) : null;
  const action = inProgress ? t.newSessionOngoing : running ? t.newSessionBusy : t.newSessionHint;
  const hint = full ? `${full}. ${action}` : action;
  return (
    <button
      type="button"
      data-yeni-oturum
      disabled={running || inProgress}
      onClick={(e) => {
        e.stopPropagation();
        if (confirm(t.newSessionApproval)) onNew();
      }}
      aria-label={full ? `${t.newSession} (${full})` : t.newSession}
      title={hint}
      data-baglam-oran={token ? contextRatio(token).toFixed(3) : undefined}
      className={cn(
        "hover:bg-muted basilir inline-flex size-7 items-center justify-center rounded-lg disabled:hover:bg-transparent",
        // Eşik aşıldıysa halka uyarı rengine döner (boşta kalınca oturum özetlenip yenilenir).
        token && token >= COORDINATOR_CONTEXT_THRESHOLD
          ? "text-status-waiting"
          : "text-subtle-foreground hover:text-foreground disabled:hover:text-subtle-foreground",
      )}
    >
      <ContextRing oran={token ? contextRatio(token) : 0} suruyor={inProgress} />
    </button>
  );
}

/** Kullanım halkası (Claude Code'daki gibi): dolan yay bağlamın doluluğu; özet sürerken döner. */
function ContextRing({ oran: ratio, suruyor: inProgress }: { oran: number; suruyor: boolean }) {
  const r = 5.25;
  const circumference = 2 * Math.PI * r;
  const full = Math.max(0, Math.min(1, ratio));
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden
      className={cn("size-3.5 -rotate-90", inProgress && "animate-spin")}
    >
      <circle cx="7" cy="7" r={r} fill="none" strokeWidth="1.5" className="stroke-current/30" />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray={`${(inProgress ? 0.3 : full) * circumference} ${circumference}`}
        className="stroke-current transition-[stroke-dasharray] duration-(--sure-yuzey) ease-out"
      />
    </svg>
  );
}

/**
 * Sohbetin en üstü: önceki konuşmanın özeti (katlanır) ve "Eski mesajları göster". Eski kısım diskteki
 * arşivde durur; düğme her basışta bir sayfa getirir, ekrandaki ilk öğenin üstüne eklenir.
 */
function PreviousSpeech({
  onceki: previous,
  loading,
  onOld,
}: {
  onceki: ChatPrevious;
  loading: boolean;
  onOld: () => void;
}) {
  if (!previous.summary && !previous.hasOlder) return null;
  return (
    <div data-onceki className="flex flex-col gap-2 font-sans">
      {previous.summary && (
        <details data-onceki-ozet className="group/ozet bg-card/60 rounded-xl border">
          <summary className="text-muted-foreground hover:text-foreground flex h-9 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-[13px] transition-colors duration-(--sure-hizli) ease-out [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="size-3 shrink-0 transition-transform duration-(--sure-orta) ease-out group-open/ozet:rotate-90"
              aria-hidden
            />
            <span className="text-foreground-soft font-medium">{t.previousSummary}</span>
            {previous.summaryAt && (
              <span className="text-muted-foreground ml-auto text-[12px] tabular-nums">
                {dateTime(previous.summaryAt)}
              </span>
            )}
          </summary>
          <div className="animate-rozet border-t px-4 py-3">
            <ChatMarkdown text={previous.summary} />
          </div>
        </details>
      )}
      {previous.hasOlder && (
        <button
          type="button"
          data-eski-goster
          disabled={loading}
          onClick={onOld}
          className="text-muted-foreground hover:text-foreground hover:bg-muted basilir inline-flex h-7 items-center gap-2 self-center rounded-full px-3 text-xs font-medium disabled:hover:bg-transparent"
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <History className="size-3.5" aria-hidden />
          )}
          {loading ? t.oldLoading : t.showOld}
        </button>
      )}
    </div>
  );
}

function PermissionCard({ izin: permission, onAnswer }: { izin: ChatPermission; onAnswer: (permission: boolean) => void }) {
  return (
    <div
      data-izin-karti
      className="bg-card shadow-composer flex flex-col gap-3 rounded-2xl border p-4 font-sans"
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className="bg-brand/12 text-brand inline-flex size-7 items-center justify-center rounded-lg">
          <ShieldAlert className="size-4" aria-hidden />
        </span>
        {coordinatorExtraText.wantsPermission(permission.tool)}
      </div>
      <pre className="bg-muted/60 overflow-x-auto rounded-lg border px-3 py-2 font-(family-name:--font-geist-mono) text-[13px] whitespace-pre-wrap">
        {permission.summary}
      </pre>
      {permission.detail && <p className="text-muted-foreground text-[13px]">{permission.detail}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onAnswer(true)}
          className="bg-foreground text-background basilir h-8 rounded-lg px-3 text-[13px] font-medium hover:opacity-85"
        >
          {t.kart.allow}
        </button>
        <button
          type="button"
          onClick={() => onAnswer(false)}
          className="hover:bg-muted hover:border-border-strong basilir h-8 rounded-lg border px-3 text-[13px] font-medium"
        >
          {t.kart.reddet}
        </button>
      </div>
    </div>
  );
}

const Item = memo(function Item({
  oge: item,
  son: last,
  editable,
  retryId,
  onQuestionAnswer,
  onEdit,
}: {
  oge: Exclude<ChatItem, { kind: "arac" | "dusunme" }>;
  son: boolean;
  /** Kullanıcı mesajı güncel oturumda (düzenlenebilir). */
  editable: boolean;
  /** Son cevapta: yeniden üretilecek kullanıcı mesajı (yoksa düğme çıkmaz). */
  retryId: string | undefined;
  onQuestionAnswer: (id: string, answers: Record<string, string> | null) => void;
  /** metin yoksa aynı mesaj yeniden gönderilir (yeniden üret). */
  onEdit: (id: string, text?: string) => void;
}) {
  // Mesajlarda teknik kimlik (`@calisan6`) yerine kurulumdaki görünen ad.
  const names = useVisibleSetup()?.ekip.adlar;
  if (item.kind === "soru") {
    return <QuestionCard oge={item} onAnswer={(c) => onQuestionAnswer(item.id, c)} />;
  }
  if (item.kind === "sonuc") return <ResultCard oge={item} />;
  if (item.kind === "kullanici") {
    return <UserMessage oge={item} editable={editable} onEdit={onEdit} />;
  }
  if (item.kind === "ekip") return <TeamOpen oge={item} />;
  if (item.kind === "sistem") return null;
  const flowing = item.done === false;
  return (
    <div className="group/mesaj flex flex-col gap-1">
      <div data-cevap={flowing ? "akiyor" : "bitti"}>
        <ChatMarkdown
          text={replaceIdsWithNames(voiceMarksHide(item.text, flowing), names)}
          flowing={flowing}
        />
      </div>
      {!flowing && item.text && (
        <AnswerOperations
          metin={item.text}
          zaman={item.at}
          son={last}
          {...(retryId ? { onRegenerate: () => onEdit(retryId) } : {})}
        />
      )}
    </div>
  );
});

export function CoordinatorChat({
  port,
  modelName,
  initialText = "",
  proje: project = null,
}: {
  port: number;
  modelName: string;
  /** ?yaz= ile gelen taslak (ör. /ekip kartındaki "Koordinatöre yaz"). */
  initialText?: string;
  /** Kenar çubuğunda seçili proje; null → genel oturum. */
  proje?: { slug: string; ad: string; renk: string | null } | null;
}) {
  const { state, baglanti: connection, send } = useChat(port, project?.slug ?? null);
  const address = useVisibleSetup()?.kullanici.hitap;
  // Oturumun gerçek modeli (genel Fable 5.2, proje koordinatörü Opus 5.5); veri gelene dek prop.
  const model = useModel("koordinator", project?.slug ?? null);
  useMarkRead(project?.slug ?? null, state);
  const context = contextView(state.baglam, {
    project: project?.slug ?? null,
    name: project?.ad ?? null,
    color: project?.renk ?? null,
  });
  // Sesli mod kök düzende yaşar; sayfa değişince kesilmez. Proje değişince ses oturumu da o projeye geçer.
  const voice = useVoiceMode();
  const { setProject } = voice;
  useEffect(() => {
    setProject(project?.slug ?? null);
    // Son konuşulan proje: başka sayfadan dönünce ve sesli modda bu proje kullanılır (lib/son-proje.ts).
    writeLastProject(project?.slug ?? null);
  }, [setProject, project?.slug]);
  // Görünüm denemesi (?sahte=1&ses=dinliyor): kart mikrofon açmadan örnek metinle görünür.
  const fakeVoice = useSyncExternalStore(watchAddress, fakeVoiceStatus, () => null);
  const cardVoice: SpeechMode = fakeVoice
    ? {
        ...voice,
        durum: fakeVoice as SpeechStatus,
        soz: coordinatorExtraText.fakeWord,
        cevap: coordinatorExtraText.fakeAnswer,
        kredi: { kullanilan: 3200, limit: 10000, sifirlanma: null, plan: "", guncellendi: "" },
        delay: 640,
      }
    : voice;
  const [text, setText] = useState(initialText);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  // En yeni mesaja dönme düğmesi: kullanıcı alttan uzaklaştıysa.
  const [remote, setRemote] = useState(false);
  // Taslak projeye aittir: proje değişince yazılan metin ve hazır ekler o projede saklanır, yeni projenin
  // taslağı gelir (A için yazılan mesaj B'ye gitmesin). Yüklemesi sürenler taşınmaz.
  const projectKey = project?.slug ?? "";
  const [draftProject, setDraftProject] = useState(projectKey);
  const [drafts, setDrafts] = useState<
    Record<string, { text: string; pending: PendingAttachment[] }>
  >({});
  if (draftProject !== projectKey) {
    setDrafts((d) => ({
      ...d,
      [draftProject]: { text, pending: pending.filter((a) => a.durum === "hazir") },
    }));
    setText(drafts[projectKey]?.text ?? "");
    setPending(drafts[projectKey]?.pending ?? []);
    setDraftProject(projectKey);
    setRemote(false);
  }
  // `/` ve `@` menüleri: imlecin yeri izlenir; Esc ile kapatılan menü metin değişene dek açılmaz.
  const [cursor, setCursor] = useState(initialText.length);
  const [suggestionActive, setSuggestionActive] = useState(0);
  const [closedText, setClosedText] = useState<string | null>(null);
  const selectFile = useRef<(() => void) | null>(null);
  const searchCounter = useRef(0);
  const [expectedSearch, setExpectedSearch] = useState(0);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  // Son kullanıcı kaydırma girdisinin zamanı (tekerlek, dokunma, kaydırma çubuğu, tuş).
  const manual = useRef(-Infinity);
  const markManual = () => {
    manual.current = performance.now();
  };
  const manualScrolling = () => performance.now() - manual.current < 1000;
  // Akışta tıklanan öğe (lib/tiklama-capasi.ts): tıklamanın açtığı boy sohbeti yukarı itmez.
  const anchor = useRef<ClickAnchor | null>(null);
  const pin = (el: HTMLElement) => {
    const attached = keepAnchor(el, anchor.current, performance.now());
    if (attached === null) pinToBottom(el);
    else stick.current = attached;
  };
  const boxRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const mobile = useMobileView();
  // Sesli mod kartı yazma kutusundan kayarak açılır/kapanır (yalnız translate; telefonda kart yok).
  const card = useCardTransition(
    !mobile && cardVoice.durum !== "kapali" && !cardVoice.closing,
    !!cardVoice.hata,
    { boxRef, wrapperRef, cardRef, scrollRef },
  );

  // Sohbet değişince (kenar çubuğundan proje/genel geçişi) en son mesajdan açılır: önceki sohbette
  // yukarı kaydırılmış olmak yenisini etkilemez. Bu efekt aşağıdaki yapıştırmadan önce çalışmalı.
  useLayoutEffect(() => {
    stick.current = true;
  }, [projectKey]);

  // Eski mesajlar başa eklenince ekran yerinde kalır: istekte alttan uzaklık saklanır, sayfa gelince geri konur.
  const oldAnchor = useRef<number | null>(null);
  const [oldWaiting, setOldWaiting] = useState<string | null>(null);
  const firstItemId = state.ogeler[0]?.id;
  if (oldWaiting !== null && oldWaiting !== firstItemId) setOldWaiting(null);
  useEffect(() => {
    if (oldWaiting === null) return;
    // cevap gelmezse (bağlantı koptu) düğme yeniden basılabilir olur
    const z = window.setTimeout(() => setOldWaiting(null), 10_000);
    return () => window.clearTimeout(z);
  }, [oldWaiting]);
  // Boş sayfa da cevaptır: özet satırı (eskiVar) değişince bekleme biter.
  const [seenPrevious, setSeenPrevious] = useState(state.onceki);
  if (seenPrevious !== state.onceki) {
    setSeenPrevious(state.onceki);
    setOldWaiting(null);
  }
  const requestOld = () => {
    const el = scrollRef.current;
    if (!firstItemId || oldWaiting !== null) return;
    if (el) oldAnchor.current = el.scrollHeight - el.scrollTop;
    stick.current = false;
    setOldWaiting(firstItemId);
    send({ t: "eski", before: firstItemId });
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (oldAnchor.current !== null && state.ogeler[0]?.id !== oldWaiting) {
      el.scrollTop = el.scrollHeight - oldAnchor.current;
      oldAnchor.current = null;
    } else if (stick.current) pin(el);
  }, [state, oldWaiting]);

  // Klavyeyle kaydırma (odak sohbetteyken ya da sayfadayken); yazma kutusundaki oklar sayılmaz.
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      const h = e.target as HTMLElement | null;
      if (h?.closest("input, textarea, [contenteditable='true']")) return;
      if (["PageUp", "ArrowUp", "Home", " "].includes(e.key)) manual.current = performance.now();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // İçerik sonradan büyüyünce de (görsel, kart, kod bloğu yüklenince) altta kalır; çizimden önce
  // çalıştığı için zıplama görünmez. Kullanıcı yukarı kaydırdıysa (stick=false) dokunmaz. Kaydırma
  // kutusunun kendi boyu izlenmez: kart geçişi (card-transition.ts) onu kendi kaydırmasıyla yönetir.
  const empty = state.ogeler.length === 0 && connection === "acik";
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) pin(el);
    });
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [empty]);

  // Alt paneller (iş listeleri, yapılacaklar) kendi verisiyle belirir, büyür ve katlanır: kutuları her
  // boy değiştirdiğinde sohbet altta kalır, yoksa son mesaj ya da bekleyen kart panelin arkasında kalırdı.
  const panelsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = panelsRef.current;
    const el = scrollRef.current;
    if (!box || !el) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) pinToBottom(el);
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [empty]);

  const addFiles = (files: File[]) => {
    for (const file of files) {
      const key = crypto.randomUUID();
      setPending((p) => [...p, { durum: "yukleniyor", ad: file.name || chatExtraText.imageName, key }]);
      uploadFile(file)
        .then((extra) =>
          setPending((p) => p.map((a) => (a.key === key ? { durum: "hazir", ek: extra, key } : a))),
        )
        .catch((e: unknown) =>
          setPending((p) =>
            p.map((a) =>
              a.key === key
                ? {
                    durum: "hata",
                    ad: file.name,
                    hata: e instanceof Error ? e.message : "hata",
                    key,
                  }
                : a,
            ),
          ),
        );
    }
  };
  const ready = pending.flatMap((a) => (a.durum === "hazir" ? [a.ek] : []));
  const uploading = pending.some((a) => a.durum === "yukleniyor");
  const canSend = (!!text.trim() || ready.length > 0) && !uploading && connection === "acik";

  // Proje değişince gelen taslağa göre yazı kutusunun yüksekliği.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [draftProject]);

  const grow = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  };

  // Dikte (sesli mod girişleri kapalıyken): konuşma imlecin yerine canlı akar, kesinleşen metin oraya
  // yerleşir; kendiliğinden gönderilmez. Kayıt sürerken Enter (ya da gönder): kaydı bitirir, son parçayı
  // kısa bir süre bekler ve gönderir.
  const { sesliMod: voiceMode, port: voicePort } = useVoiceFeatures();
  const liveDictation = useRef<LiveDictation | null>(null);
  /** Kesin metin yazıldıktan sonraki kutu değeri (React çizmeden gönderim için). */
  const dictationLastText = useRef<string | null>(null);
  /** Kayıt sırasında Enter: bitince gönderilecek; değer bekleme zamanlayıcısı. */
  const sendDictation = useRef<number | null>(null);
  const writeDictation = (text: string): string => {
    const el = inputRef.current;
    const current = el?.value ?? text;
    const cursorNow = el?.selectionStart ?? current.length;
    liveDictation.current ??= new LiveDictation(current, cursorNow, el?.selectionEnd ?? cursorNow);
    const r = liveDictation.current.yaz(current, text, cursorNow);
    setText(r.metin);
    setCursor(r.cursor);
    requestAnimationFrame(() => {
      const k = inputRef.current;
      if (!k) return;
      grow();
      if (!isTouch()) k.focus({ preventScroll: true });
      k.setSelectionRange(r.cursor, r.cursor);
    });
    return r.metin;
  };
  const dictation = useDictation({
    port: voicePort,
    etkin: !voiceMode,
    onPartial: (text) => {
      writeDictation(text);
    },
    onText: (text) => {
      dictationLastText.current = writeDictation(text);
    },
    onLast: () => {
      const send = sendDictation.current !== null;
      if (sendDictation.current !== null) window.clearTimeout(sendDictation.current);
      sendDictation.current = null;
      const last = dictationLastText.current ?? inputRef.current?.value ?? text;
      dictationLastText.current = null;
      liveDictation.current = null;
      if (send) submit(last);
    },
  });
  const dictationOngoing = dictation.durum !== "bos";
  /** Kayıt sürerken gönderme: dur, son parçayı bekle (en çok DIKTE_GONDER_BEKLEME_MS), gönder. */
  const sendDictationFinish = () => {
    if (sendDictation.current !== null) return;
    // Sonuç gecikirse kayıt kapatılır; kutudaki (ara metinli) yazı gönderilir.
    sendDictation.current = window.setTimeout(() => dictation.iptal(), DICTATION_SEND_DELAY_MS);
    dictation.finish();
  };

  const submit = (value: string = text) => {
    const sendable =
      (!!value.trim() || ready.length > 0) && !uploading && connection === "acik";
    if (!sendable) return;
    send({ t: "gonder", text: value.trim(), ...(ready.length ? { attachments: ready } : {}) });
    stick.current = true;
    setText("");
    setCursor(0);
    setPending([]);
    requestAnimationFrame(grow);
  };

  const settings = state.ayarlar;
  const trigger = closedText === text ? null : findTrigger(text, cursor);
  const fileQuery = trigger?.tur === "dosya" ? trigger.sorgu : null;
  // Dosya araması: yazarken kısa bir beklemeyle istenir; cevap kimlikle eşleştirilir.
  useEffect(() => {
    if (fileQuery === null) return;
    const z = window.setTimeout(() => {
      const identity = ++searchCounter.current;
      setExpectedSearch(identity);
      send({ t: "dosya_ara", requestId: identity, query: fileQuery });
    }, 80);
    return () => window.clearTimeout(z);
  }, [fileQuery, send]);
  const commands = settings?.commands;
  const fileResult = state.dosyaSonucu;
  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trigger) return [];
    if (trigger.tur === "komut")
      return filterCommand(commands ?? [], trigger.sorgu).map((command) => ({ tur: "komut", komut: command }));
    return (fileResult?.dosyalar ?? []).map((file) => ({ tur: "dosya", dosya: file }));
    // tetik her çizimde yeni nesne: içeriğine göre izlenir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger?.tur, trigger?.sorgu, commands, fileResult]);
  const activeSuggestion = Math.min(suggestionActive, Math.max(0, suggestions.length - 1));

  const placeCursor = (location: number) => {
    setCursor(location);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(location, location);
      grow();
    });
  };
  const selectSuggestion = (o: Suggestion) => {
    if (!trigger) return;
    const r = applyTrigger(text, trigger, suggestionValue(o));
    setText(r.metin);
    setSuggestionActive(0);
    placeCursor(r.cursor);
  };
  /** `+` menüsünden: komut menüsü mesajın başında, dosya anma imlecin olduğu yerde açılır. */
  const insertTrigger = (mark: "/" | "@") => {
    setClosedText(null);
    setSuggestionActive(0);
    if (mark === "/") {
      if (text.startsWith("/")) return placeCursor(1);
      setText(text ? `/ ${text}` : "/");
      return placeCursor(1);
    }
    const location = inputRef.current?.selectionStart ?? text.length;
    const before = text.slice(0, location);
    const extra = before && !/\s$/.test(before) ? " @" : "@";
    setText(before + extra + text.slice(location));
    placeCursor(location + extra.length);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (trigger) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setClosedText(text);
        return;
      }
      if (suggestions.length > 0) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const direction = e.key === "ArrowDown" ? 1 : -1;
          setSuggestionActive((activeSuggestion + direction + suggestions.length) % suggestions.length);
          return;
        }
        if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
          e.preventDefault();
          selectSuggestion(suggestions[activeSuggestion]!);
          return;
        }
      }
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      selectFile.current?.();
      return;
    }
    // Esc cevabı durdurur (sesli mod açıkken Esc onu kapatır; ona karışılmaz).
    // Dikte sürerken Esc kaydı bitirir (use-dikte); cevaba dokunmaz.
    if (
      e.key === "Escape" &&
      state.calisiyor &&
      cardVoice.durum === "kapali" &&
      dictation.durum === "bos" &&
      !e.defaultPrevented
    ) {
      e.preventDefault();
      send({ t: "durdur" });
      return;
    }
    // Dokunmatik ekranda Return yeni satır açar; gönderme düğmeyle (masaüstünde Enter gönderir).
    if (e.key === "Enter" && !e.shiftKey && !isTouch()) {
      e.preventDefault();
      if (dictationOngoing) sendDictationFinish();
      else submit();
    }
  };

  const edit = useCallback(
    (id: string, text?: string) => {
      stick.current = true;
      send({ t: "duzenle", id, ...(text !== undefined ? { text: text } : {}) });
    },
    [send],
  );

  // Sunucunun uyarısı (ör. eski oturumdaki mesaj düzenlenemez) birkaç saniye görünür.
  const warning = state.uyari;
  const [seenWarning, setSeenWarning] = useState(0);
  useEffect(() => {
    if (!warning || warning.n === seenWarning) return;
    const z = window.setTimeout(() => setSeenWarning(warning.n), 6000);
    return () => window.clearTimeout(z);
  }, [warning, seenWarning]);

  const questionAnswer = useCallback(
    (id: string, answers: Record<string, string> | null) => {
      stick.current = true;
      send({ t: "soru_cevap", id, answers: answers });
    },
    [send],
  );
  const blocks = useMemo(() => block(state.ogeler), [state.ogeler]);
  const lastBlock = blocks.at(-1);
  const columnRef = useRef<HTMLDivElement>(null);
  const lastAssistant = state.ogeler.findLast((o) => o.kind === "asistan")?.id;
  // Yeniden üret: son kullanıcı mesajı güncel oturumdaysa o mesaj yeniden gönderilir.
  const session = settings?.session ?? null;
  const lastUser = state.ogeler.findLast((o) => o.kind === "kullanici");
  const retryId =
    session && lastUser?.kind === "kullanici" && lastUser.session === session
      ? lastUser.id
      : undefined;
  const pendingPermissions = state.izinler.filter((i) => i.status === "bekliyor");
  const flowing = state.ogeler.some((o) => o.kind === "asistan" && o.done === false);
  // Soru kartı cevap beklerken koordinatör durmuş sayılır: alttaki "çalışıyor" yazısı cevabı bekler.
  const questionWaiting = state.ogeler.some((o) => o.kind === "soru" && o.status === "bekliyor");
  // Cevap bekleyen kart (soru ya da izin) varken alt paneller başlığa iner: kart panellerin arkasında kalmaz.
  const cardWaiting = questionWaiting || pendingPermissions.length > 0;
  const lastItemId = state.ogeler.at(-1)?.id;

  // Elle yeni oturum: özet bitip sistem notu düşene (yeni öğe) ya da en geç 90 sn'ye kadar sürüyor sayılır.
  const [newOngoing, setNewOngoing] = useState<string | null>(null);
  useEffect(() => {
    if (newOngoing === null) return;
    if (lastItemId !== newOngoing) {
      setNewOngoing(null);
      return;
    }
    const z = window.setTimeout(() => setNewOngoing(null), 90_000);
    return () => window.clearTimeout(z);
  }, [newOngoing, lastItemId]);

  const hasContent = !!text.trim() || ready.length > 0;
  const modelFallback = (model && nameFromId(model)) ?? modelDisplayName(model) ?? modelName;
  const composer = (
    <>
      <div
        ref={boxRef}
        className={cn(
          "yazma-kutusu group/yk bg-card shadow-composer border-border-input hover:border-border-strong relative isolate flex cursor-text flex-col rounded-xl border p-1",
          dragging && "border-brand bg-muted/40",
          // Öneri listesi üstteki panellerin (iş listesi, yapılacaklar: z-10) önünde açılır.
          trigger && "z-20",
          // Geçişte kutunun kendi zemini yerine kayan zemin çizilir (aşağıda).
          card.transition && "!border-transparent !bg-transparent !shadow-none ![transition:none]",
          card.phase === "acik" && cardVoice.durum === "dinliyor" && "ses-kart-nabiz",
        )}
        onClick={() => inputRef.current?.focus()}
        onDragOver={(e) => {
          if ([...e.dataTransfer.types].includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles([...e.dataTransfer.files]);
        }}
        onPaste={(e) => {
          const files = [...e.clipboardData.files];
          if (files.length) {
            e.preventDefault();
            addFiles(files);
          }
        }}
      >
        {card.transition ? <SlidingGround finish={card.finish} /> : <BottomFade />}
        {/* Sesli mod: kart yazma kutusunun içinden kayarak açılır; sohbet akmaya devam eder. */}
        <SpeechLayer ses={cardVoice} phase={card.phase} cardRef={cardRef} />
        {trigger && (
          <SuggestionMenu
            tur={trigger.tur}
            oneriler={suggestions}
            etkin={activeSuggestion}
            loading={trigger.tur === "dosya" && fileResult?.kimlik !== expectedSearch}
            onActive={setSuggestionActive}
            onSelect={selectSuggestion}
          />
        )}
        <PendingChips
          items={pending}
          onRemove={(key) => setPending((p) => p.filter((a) => a.key !== key))}
        />
        {/* Tek satır (Claude Code düzeni): + · yazı · ses · durdur/gönder; yazı büyüdükçe düğmeler altta kalır. */}
        <div className="flex items-end gap-1">
          <AttachmentMenu
            onFiles={addFiles}
            onCommand={() => insertTrigger("/")}
            onFileMention={() => insertTrigger("@")}
            fileSelectRef={selectFile}
          />
          <textarea
            ref={inputRef}
            value={text}
            rows={1}
            autoFocus={!!initialText}
            onChange={(e) => {
              setText(e.target.value);
              setCursor(e.target.selectionStart);
              setSuggestionActive(0);
              grow();
            }}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            placeholder={empty ? t.todayWhat : state.calisiyor ? t.placeholderOrder : t.placeholderCommand}
            aria-label={t.placeholder}
            className="placeholder:text-muted-foreground placeholder:transition-opacity focus:placeholder:opacity-70 min-h-8 w-full min-w-0 flex-1 resize-none bg-transparent px-1 py-1 font-sans text-[15px] leading-6 outline-none"
          />
          {state.calisiyor && (
            <StopButton
              onClick={() => send({ t: "durdur" })}
              etiket={t.durdur}
              className="basilir animate-rozet active:scale-[0.94]"
            />
          )}
          {voiceMode ? <SpeechButton ses={cardVoice} /> : <DictationButton dictation={dictation} />}
          {hasContent && (
            <button
              type="button"
              data-gonder
              onClick={(e) => {
                e.stopPropagation();
                if (dictationOngoing) sendDictationFinish();
                else submit();
              }}
              disabled={!canSend && !dictationOngoing}
              aria-label={t.gonder}
              title={t.gonder}
              className="bg-brand-strong hover:bg-brand disabled:hover:bg-brand-strong basilir animate-rozet inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-white active:scale-[0.94] disabled:opacity-50 disabled:active:scale-100"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </div>
      </div>
      {/* Dikte hatası (izin yok, servis yok…): kutunun hemen altında, birkaç saniye. */}
      {dictation.hata && (
        <p
          role="alert"
          data-dikte-hata
          className="text-status-error animate-rozet px-3 pt-1.5 font-sans text-[13px] leading-5"
        >
          {dictation.hata}
        </p>
      )}
      {/* Kutunun altı: solda oturumun projesi, sağda model, izin kipi ve bağlam halkası. */}
      <div data-yazi-alt className="flex h-9 items-center gap-1 pt-1 pr-1 pl-3 font-sans">
        <span className="text-muted-foreground inline-flex min-w-0 items-center gap-2 text-[13px] leading-5 font-medium">
          <span
            className={cn("size-1.5 shrink-0 rounded-full", accentClass(context.color ?? "neutral"))}
            aria-hidden
          />
          <span className="truncate">{context.name}</span>
        </span>
        {voiceMode && <VoiceSettings ses={voice} />}
        {warning && warning.n !== seenWarning && (
          <span
            role="status"
            data-sohbet-uyari
            className="text-status-waiting animate-rozet min-w-0 truncate pl-2 text-[13px] leading-5"
          >
            {warning.metin}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <ModelSelector
            ayarlar={settings}
            fallbackName={modelFallback}
            onSelect={(m) => send({ t: "ayar", model: m })}
          />
          <ModeSelector ayarlar={settings} onSelect={(mode: ChatMode) => send({ t: "ayar", mode: mode })} />
          <SessionCheck
            token={state.baglamToken}
            calisiyor={state.calisiyor || connection !== "acik"}
            suruyor={newOngoing !== null}
            onNew={() => {
              send({ t: "yeni_oturum" });
              setNewOngoing(lastItemId ?? "");
            }}
          />
        </span>
      </div>
    </>
  );

  return (
    <SidePanelProvider columnRef={columnRef}>
      <div
        ref={columnRef}
        data-sohbet-sutunu
        className={cn(
          "sohbet-kok bg-background relative flex min-h-0 flex-1 flex-col",
          chatSerif.variable,
        )}
      >
        <div
          ref={scrollRef}
          data-sohbet-kaydirma
          onClickCapture={(e) => {
            anchor.current = getAnchor(e.target, performance.now());
          }}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
            // Alttan yalnız kullanıcı koparır: içerik değişiminden (sohbet geçişinde kırpılma, kart
            // geçişi, geç gelen olay) doğan kaydırma, o an alt boşluk büyük görünse de yapıştırmayı bozmaz.
            if (remaining < 120) stick.current = true;
            else if (manualScrolling()) stick.current = false;
            setRemote(!stick.current && remaining > 400);
          }}
          onWheel={(e) => {
            if (e.deltaY < 0) manual.current = performance.now();
          }}
          onTouchMove={markManual}
          onPointerDown={markManual}
          // Alt solgu maske değil, yazma kutusunun üstündeki örtü (AltSolgu): kart açılırken onunla kayar.
          className="min-h-0 flex-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,black_12px)]"
        >
          <ContextSeparator baglam={context} />
          {empty ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pb-[10vh]">
              {/* Sohbet açılınca kısa girişle belirir; boş sohbette koordinatör çalışırken
                  (ör. yeni sohbet açıldığında süren iş) noktalarda dalga geçer. */}
              <MensynMark className="size-9" intro animate={state.calisiyor} />
              <h1 className="text-foreground-soft animate-sayfa text-center text-[30px] leading-tight font-light tracking-[-0.025em]">
                <span suppressHydrationWarning>
                  {t.hello(new Date().getHours())}
                  {address && `, ${address}`}
                </span>
              </h1>
            </div>
          ) : (
            // Yeni gelen her öğe hafifçe yükselerek belirir (var olanlar yeniden oynamaz).
            <div className="[&>*]:animate-fade-in mx-auto flex max-w-[46rem] flex-col gap-4 px-6 pt-6 pb-8 mobil:px-4 mobil:pb-4">
              {state.onceki && (
                <PreviousSpeech
                  onceki={state.onceki}
                  loading={oldWaiting !== null}
                  onOld={requestOld}
                />
              )}
              {blocks.map((b, i) =>
                b.tur === "calisma" ? (
                  <div key={b.id} className="s-oge">
                    <WorkGroup adimlar={b.adimlar} canli={state.calisiyor && b === lastBlock} />
                  </div>
                ) : b.tur === "ekip" ? (
                  <div key={b.id} className="s-oge">
                    <TeamGroup ogeler={b.ogeler} />
                  </div>
                ) : (
                  <div
                    key={b.id}
                    // Kartların gölgesi kırpılmasın: içerik atlama yalnız düz metin öğelerinde.
                    className={cn(
                      (b.oge.kind === "asistan" ||
                        b.oge.kind === "kullanici" ||
                        b.oge.kind === "ekip") &&
                        "s-oge",
                      b.oge.kind === "kullanici" && i > 0 && "mt-4",
                    )}
                  >
                    <Item
                      oge={b.oge}
                      son={b.oge.id === lastAssistant && !state.calisiyor}
                      editable={
                        b.oge.kind === "kullanici" && !!session && b.oge.session === session
                      }
                      retryId={
                        b.oge.id === lastAssistant && !state.calisiyor ? retryId : undefined
                      }
                      onQuestionAnswer={questionAnswer}
                      onEdit={edit}
                    />
                  </div>
                ),
              )}
              {pendingPermissions.map((i) => (
                <PermissionCard
                  key={i.id}
                  izin={i}
                  onAnswer={(permission) => send({ t: "izin_cevap", id: i.id, permission: permission })}
                />
              ))}
              {connection !== "acik" ? (
                <p className="text-muted-foreground text-sm">
                  {connection === "kopuk"
                    ? coordinatorExtraText.cannotConnect
                    : coordinatorExtraText.connecting}
                </p>
              ) : (
                // Sonda sesli moddaki kürenin küçüğü: boşta nefes alır, çalışırken burulur. Sesli modda
                // küre yalnız konuşma kartında durur, burada yalnız ne yaptığı yazar.
                <div
                  className="flex h-7 items-center gap-2"
                  data-sohbet-sonu
                  data-soru-bekliyor={questionWaiting}
                >
                  {cardVoice.durum === "kapali" && (
                    <Visualizer
                      durum={state.calisiyor ? "yaziya" : "hazirlaniyor"}
                      giris={cardVoice.entryAnalysis}
                      cikis={cardVoice.exitAnalysis}
                      dot={160}
                      className="-mx-2.5 size-12"
                    />
                  )}
                  {questionWaiting ? (
                    <span className="text-muted-foreground animate-rozet text-sm">
                      {t.questionWaiting}
                    </span>
                  ) : (
                    state.calisiyor && (
                      // Satır çalışma başlayınca açılır; sayaç açıldığı andan sayar.
                      <FlowStatus
                        // Süren adım kendi satırında yazıyor; burada yalnız süre kalır.
                        etiket={
                          flowing || lastBlock?.tur === "calisma"
                            ? undefined
                            : actionText(state.eylem).replace(/…$/, "")
                        }
                        dot={cardVoice.durum !== "kapali"}
                        className="animate-rozet min-w-0 truncate"
                      />
                    )
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="relative px-3 pb-2 mobil:px-2 mobil:pb-1">
          {/* Yukarı kaydırılınca: en yeni mesaja dönen küçük yuvarlak düğme. */}
          {remote && (
            <button
              type="button"
              onClick={() => {
                const el = scrollRef.current;
                if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
              }}
              aria-label={t.goToEnd}
              title={t.goToEnd}
              className="bg-card text-muted-foreground hover:text-foreground shadow-pop basilir animate-rozet absolute -top-11 left-1/2 z-10 inline-flex size-8 -translate-x-1/2 items-center justify-center rounded-full border"
            >
              <ArrowDown className="size-4" />
            </button>
          )}
          <div ref={wrapperRef} className="mx-auto max-w-[46rem]">
            <div ref={panelsRef}>
              <div data-is-kutusu>
                <TaskLists proje={project?.slug ?? null} compact={cardWaiting} />
              </div>
              <Todos
                liste={state.yapilacaklar}
                calisiyor={state.calisiyor}
                compact={cardWaiting}
              />
            </div>
            {composer}
          </div>
        </div>
      </div>
    </SidePanelProvider>
  );
}
