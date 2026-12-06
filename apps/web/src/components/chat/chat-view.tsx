"use client";

// Ana ekran sohbeti: tek, kalıcı konuşma. Mesajlar /api/chat/stream'ten canlı gelir (akan yanıt
// dahil); gönderilen mesaj koordinatör tarafından ~1 sn içinde ele alınır.
// Görsel dil Claude Desktop ile aynı: Koordinatör balonsuz serif metin + altında eylem çubuğu ve
// turuncu işaret, Direktör sağda bej balon, boş sohbette ortada selam + yazma kutusu + öneriler.
import { useVisibleSetup } from "@/components/first-setup";
import { ArrowUp, ChevronRight, FileText, ListChecks, Square, Wrench } from "lucide-react";
import { VoiceButton } from "./voice-button";
import {
  AttachButton,
  MessageAttachments,
  PendingChips,
  uploadFile,
  type PendingAttachment,
} from "./attachments";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { ChatItem } from "@/lib/chat-types";
import { clockTime } from "@/lib/format";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { ChatCardView } from "./cards";
import { chatExtraText } from "@/lib/strings-extra";
import { ChatMarkdown } from "./markdown";
import { CopyButton } from "./copy-button";
import { Spark } from "../spark";
import { Dropdown } from "./collapsible";

const t = lazy(() => texts.sohbet);
const PAGE = 60;

function mergeItems(prev: ChatItem[], incoming: ChatItem[]): ChatItem[] {
  const map = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => a.id - b.id);
}

function maxUpdated(items: ChatItem[], start = ""): string {
  return items.reduce((m, i) => (i.updatedAt > m ? i.updatedAt : m), start);
}

function Traces({ traces, live }: { traces: string[]; live: boolean }) {
  if (live) {
    return (
      <p
        className="text-shimmer truncate font-sans text-sm leading-6 font-medium"
        aria-live="polite"
      >
        {traces.at(-1) ?? t.yaziyor}
      </p>
    );
  }
  if (traces.length === 0) return null;
  return <TracesHistory traces={traces} />;
}

function TracesHistory({ traces }: { traces: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="font-sans">
      <button
        type="button"
        className="s-satir h-7 text-sm"
        aria-expanded={open}
        onClick={() => setOpen((a) => !a)}
      >
        {t.doneThings(traces.length)}
        <ChevronRight className="s-ok" aria-hidden />
      </button>
      <Dropdown acik={open}>
        <ul className="text-muted-foreground mt-1.5 ml-1 flex flex-col gap-1.5 border-l pl-4 text-[13px]">
          {traces.map((tr, i) => (
            <li key={i} className="truncate">
              {tr}
            </li>
          ))}
        </ul>
      </Dropdown>
    </div>
  );
}

function Cards({ item }: { item: ChatItem }) {
  if (item.cards.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5 font-sans">
      {item.cards.map((c, i) => (
        <ChatCardView key={i} card={c} />
      ))}
    </div>
  );
}

/** Yanıt altındaki eylem çubuğu (Claude kalıbı): kopyala + saat; son yanıtta hep görünür. */
function Actions({ item, always }: { item: ChatItem; always: boolean }) {
  return (
    <div
      className={cn(
        "transition-soft -ml-1.5 flex items-center gap-0.5 font-sans transition-opacity",
        always ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
      )}
    >
      {item.content && <CopyButton text={item.content} />}
      <span className="text-subtle-foreground px-1.5 text-xs">{clockTime(item.at)}</span>
    </div>
  );
}

function Message({ item, last }: { item: ChatItem; last: boolean }) {
  if (item.role === "direktor") {
    return (
      <div className="group flex flex-col items-end gap-1.5">
        <MessageAttachments items={item.attachments ?? []} />
        {item.content && (
          <div className="bg-bubble text-foreground w-fit max-w-[min(85%,60ch)] rounded-xl px-4 py-2.5 text-[16px] leading-relaxed break-words whitespace-pre-wrap">
            {item.content}
          </div>
        )}
        <div className="transition-soft flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <span className="text-subtle-foreground px-1.5 text-xs">{clockTime(item.at)}</span>
          {item.content && <CopyButton text={item.content} />}
        </div>
      </div>
    );
  }
  if (item.role === "bildirim") {
    // Kart kendini anlatır; kartsız bildirim tek satırlık sistem notudur.
    if (item.cards.length > 0) return <Cards item={item} />;
    return (
      <p className="text-muted-foreground flex items-center gap-2 text-[13px]">
        <span className="bg-subtle-foreground size-1 shrink-0 rounded-full" aria-hidden />
        <span className="min-w-0 truncate">{item.content}</span>
        <span className="text-subtle-foreground ml-auto shrink-0 text-[11px]">
          {clockTime(item.at)}
        </span>
      </p>
    );
  }
  const writing = item.status === "yaziyor";
  return (
    <div className="group flex flex-col gap-3">
      {(writing || item.traces.length > 0) && <Traces traces={item.traces} live={writing} />}
      {item.content && (
        <div className="text-foreground font-serif text-[16px] leading-[1.7]">
          <ChatMarkdown text={item.content} flowing={writing} />
        </div>
      )}
      <Cards item={item} />
      {item.status === "durduruldu" && (
        <span className="text-subtle-foreground text-xs">{t.stopped}</span>
      )}
      {item.status === "hata" && !item.content && (
        <span className="text-status-error text-sm">{t.hata}</span>
      )}
      {!writing && <Actions item={item} always={last} />}
    </div>
  );
}

const CHIP_ICONS = [ListChecks, FileText, Wrench];

export function ChatView({
  initial,
  projectId,
  projectName,
  coordinatorDown,
  modelName,
}: {
  initial: ChatItem[];
  projectId?: string;
  projectName?: string;
  coordinatorDown?: boolean;
  /** Koordinatörün modeli (yazma kutusunun sağ altında, Claude'daki model etiketi). */
  modelName: string;
}) {
  const address = useVisibleSetup()?.kullanici.hitap;
  const [items, setItems] = useState<ChatItem[]>(initial);
  const [hasOlder, setHasOlder] = useState(initial.length >= PAGE);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [dragging, setDragging] = useState(false);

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
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const since = useRef(maxUpdated(initial));
  const keepOffset = useRef<number | null>(null);

  const merge = useCallback((incoming: ChatItem[]) => {
    since.current = maxUpdated(incoming, since.current);
    setItems((prev) => mergeItems(prev, incoming));
  }, []);

  // Canlı akış; koparsa son görülen zamandan yeniden bağlanır.
  useEffect(() => {
    let source: EventSource | undefined;
    let retry: number | undefined;
    let closed = false;
    const open = () => {
      source = new EventSource(`/api/chat/stream?since=${encodeURIComponent(since.current)}`);
      source.addEventListener("mesajlar", (e) => {
        merge(JSON.parse((e as MessageEvent<string>).data) as ChatItem[]);
      });
      source.onerror = () => {
        source?.close();
        if (!closed) retry = window.setTimeout(open, 2000);
      };
    };
    open();
    return () => {
      closed = true;
      source?.close();
      if (retry !== undefined) window.clearTimeout(retry);
    };
  }, [merge]);

  // Altta duruluyorsa yeni içerikle birlikte aşağı kay; eski mesaj yüklenince konumu koru.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (keepOffset.current !== null) {
      el.scrollTop = el.scrollHeight - keepOffset.current;
      keepOffset.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [items]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const loadOlder = async () => {
    const first = items[0];
    if (!first) return;
    const res = await fetch(`/api/chat?before=${first.id}`);
    if (!res.ok) return;
    const { messages } = (await res.json()) as { messages: ChatItem[] };
    const el = scrollRef.current;
    if (el) keepOffset.current = el.scrollHeight - el.scrollTop;
    setHasOlder(messages.length >= PAGE);
    setItems((prev) => mergeItems(prev, messages));
  };

  const grow = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  };

  const writing = items.some((m) => m.role === "koordinator" && m.status === "yaziyor");
  const last = items.at(-1);
  const waiting = !writing && last?.role === "direktor";

  const send = async (value = text) => {
    const content = value.trim();
    if ((!content && ready.length === 0) || sending || uploading) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: content,
          ...(projectId ? { projectId } : {}),
          ...(ready.length ? { attachments: ready } : {}),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: number };
      const now = new Date().toISOString();
      stick.current = true;
      // Akış gerçek satırı getirince bunun yerini alır (updatedAt boş: her zaman ezilir).
      setItems((prev) =>
        mergeItems(prev, [
          {
            id,
            at: now,
            updatedAt: "",
            role: "direktor",
            status: "bekliyor",
            content,
            cards: [],
            traces: [],
            attachments: ready,
          },
        ]),
      );
      setText("");
      setPending([]);
      requestAnimationFrame(grow);
    } catch {
      setError(t.hata);
    } finally {
      setSending(false);
    }
  };

  const stop = () => {
    void fetch("/api/chat/stop", { method: "POST" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const canSend = (!!text.trim() || ready.length > 0) && !sending && !uploading;

  const empty = items.length === 0;
  const lastCoord = items.findLast((m) => m.role === "koordinator")?.id;

  const composer = (
    <div className="w-full">
      <div
        className={cn(
          "bg-card shadow-composer focus-within:shadow-composer-focus hover:border-border-strong focus-within:border-border-strong transition-soft flex cursor-text flex-col rounded-[20px] border px-1.5 pt-1.5 pb-2 transition-[border-color,box-shadow]",
          dragging && "border-brand bg-muted/40",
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
        <PendingChips
          items={pending}
          onRemove={(key) => setPending((p) => p.filter((a) => a.key !== key))}
        />
        <textarea
          ref={inputRef}
          value={text}
          rows={1}
          autoFocus
          onChange={(e) => {
            setText(e.target.value);
            grow();
          }}
          onKeyDown={onKeyDown}
          placeholder={
            projectName ? t.placeholderProject(projectName) : empty ? t.todayWhat : t.placeholder
          }
          aria-label={t.placeholder}
          className="placeholder:text-subtle-foreground min-h-12 w-full resize-none bg-transparent px-2.5 pt-2 pb-1 text-base leading-relaxed outline-none"
        />
        <div className="flex items-center gap-1.5 px-1">
          <AttachButton onFiles={addFiles} label={t.add} />
          <VoiceButton
            value={text}
            onChange={(v) => {
              setText(v);
              grow();
            }}
            label={t.sesli}
          />
          {projectName && (
            <span className="text-foreground-soft bg-muted ml-1 inline-flex h-7 items-center rounded-md px-2 text-xs font-medium">
              {projectName}
            </span>
          )}
          <span className="ml-auto flex items-center gap-2">
            <span className="text-muted-foreground hidden px-1.5 text-[13px] sm:inline">
              {modelName}
            </span>
            {writing && !text.trim() && ready.length === 0 ? (
              <button
                type="button"
                onClick={stop}
                aria-label={t.durdur}
                title={t.durdur}
                className="bg-brand-strong hover:bg-brand transition-soft inline-flex size-8 items-center justify-center rounded-lg text-white transition-colors"
              >
                <Square className="size-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void send()}
                disabled={!canSend}
                aria-label={t.gonder}
                className="bg-brand-strong hover:bg-brand disabled:hover:bg-brand-strong transition-soft inline-flex size-8 items-center justify-center rounded-lg text-white transition-[background-color,opacity] disabled:opacity-50"
              >
                <ArrowUp className="size-4" strokeWidth={2.25} />
              </button>
            )}
          </span>
        </div>
      </div>
      {error && <p className="text-status-error mt-1.5 px-4 text-xs">{error}</p>}
    </div>
  );

  if (empty) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[42rem] flex-1 flex-col justify-center gap-8 px-6 pb-[12vh]">
          <h1 className="text-foreground-soft flex items-center justify-center gap-3 font-serif text-[40px] leading-tight font-light tracking-[-0.015em]">
            <Spark className="size-9" />
            <span suppressHydrationWarning>
              {t.hello(new Date().getHours())}
              {address && `, ${address}`}
            </span>
          </h1>
          {composer}
          <div className="flex flex-wrap justify-center gap-2">
            {t.examples.map((o, i) => {
              const Icon = CHIP_ICONS[i % CHIP_ICONS.length]!;
              return (
                <button
                  key={o}
                  type="button"
                  onClick={() => {
                    setText(o);
                    inputRef.current?.focus();
                    requestAnimationFrame(grow);
                  }}
                  className="text-foreground-soft hover:bg-card hover:border-border-strong hover:text-foreground transition-soft inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm transition-colors"
                >
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                  {o}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 pt-6 pb-10">
          {hasOlder && (
            <button
              type="button"
              onClick={() => void loadOlder()}
              className="text-muted-foreground hover:text-foreground hover:bg-muted transition-soft self-center rounded-lg px-3 py-1 text-xs transition-colors"
            >
              {t.older}
            </button>
          )}
          {items.map((m) => (
            <Message key={m.id} item={m} last={m.id === lastCoord && !waiting} />
          ))}
          {waiting && coordinatorDown ? (
            <span className="text-muted-foreground text-sm">{t.noCoordinator}</span>
          ) : (
            // Claude kalıbı: konuşmanın sonunda turuncu işaret; yanıt beklenirken/yazılırken döner.
            <Spark className="size-7" animate={waiting || writing} />
          )}
        </div>
      </div>

      <div className="px-6 pb-2">
        <div className="mx-auto max-w-3xl">
          {composer}
          <p className="text-subtle-foreground mt-2 text-center text-xs">{t.uyari}</p>
        </div>
      </div>
    </div>
  );
}
