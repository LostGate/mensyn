"use client";

// Gündem gelen kutusu (Linear Inbox satırı): avatar + tür rozeti, iki satır, sağda zaman. Onay kartı
// öğesi zengindir (açıklama, küçük resimler, dal, Onayla/Düzelt/Reddet; approval-item.tsx) ve tıklanınca
// kartın tamamı aynı sayfada panelde açılır (?kart=N, card-drawer.tsx). Diğer satırlarda eylemler yalnız
// seçiliyken; soru, anket ve izinde cevaplama gövdesi, biten sonuçta sonuç kartı satırın altında açılır.
// Klavye: ↑/↓ (j/k) gez, ↵ onayla, D düzelt, E ertele (24 saat), X kapat. Okunanlar tarayıcıda tutulur.
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleAlert,
  CircleHelp,
  CornerDownLeft,
  Diamond,
  File,
  Inbox,
  Lock,
  type LucideIcon,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PendingBody } from "@/components/meeting/pending-card";
import type { IncomingItem, IncomingType } from "@/lib/command-center-types";
import { local } from "@/lib/language";
import { commandCenterTexts, texts } from "@/lib/strings";
import { meetingAddress } from "@/lib/page-urls";
import { Face, shortDuration, emphasis } from "./parts";
import { TaskResult } from "./task-result";
import { ApprovalItem, type NoteMode } from "./approval-item";
import { CardDrawer } from "./card-drawer";

const t = commandCenterTexts;

const BADGE: Record<IncomingType, LucideIcon> = {
  soru: CircleHelp,
  takildi: CircleAlert,
  onay: Check,
  izin: Lock,
  karar: Diamond,
  sonuc: File,
};

type Tab = "tumu" | "karar" | "bilgi";

const READ_KEY = "gundem.okunan";
/** "Tümü"de biten sonuçlardan yalnız en yenileri; hepsi Bilgi sekmesinde. */
const ALL_INFO_MAX = 5;
const READ_LIMIT = 400;

// Okunanlar tarayıcı deposunda; sunucu çiziminde boş (ilk çizim sunucuyla aynı kalır).
const EMPTY: ReadonlySet<string> = new Set();
let readItems: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function loadReadItems(): ReadonlySet<string> {
  if (readItems) return readItems;
  try {
    const v = JSON.parse(localStorage.getItem(READ_KEY) ?? "[]") as unknown;
    readItems = new Set(
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [],
    );
  } catch {
    readItems = new Set();
  }
  return readItems;
}

function markRead(key: string): void {
  const o = loadReadItems();
  if (o.has(key)) return;
  readItems = new Set([...o, key]);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify([...readItems].slice(-READ_LIMIT)));
  } catch {
    // depo dolu ya da kapalı: yalnız bu oturumda
  }
  for (const d of listeners) d();
}

function useReadItems() {
  const read = useSyncExternalStore(
    (d) => {
      listeners.add(d);
      return () => void listeners.delete(d);
    },
    loadReadItems,
    () => EMPTY,
  );
  return { okunan: read, mark: markRead };
}

async function request(url: string, body: object, method = "POST"): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(t.actionError);
}

const topicRequest = (o: IncomingItem, operation: "ertele" | "kapat") =>
  request("/api/agenda/topic", {
    action: operation,
    kind: "not",
    text: o.baslik.slice(0, 400),
    source: "gelen",
    id: `gelen:${o.anahtar}`,
    ...(operation === "ertele" ? { hours: 24 } : {}),
  });

function Avatar({ o }: { o: IncomingItem }) {
  const Badge = BADGE[o.tur];
  const faceStatus =
    o.tur === "takildi" ? "hata" : o.tur === "sonuc" ? "bosta" : ("bekliyor" as const);
  return (
    <div className="km-av">
      {o.kim ? (
        <Face durum={faceStatus} height={32} etiket={o.kim.ad} />
      ) : (
        <span
          className="km-proje"
          style={{ "--pc": emphasis(o.proje?.renk ?? "") } as CSSProperties}
          aria-hidden
        >
          {(o.proje?.ad ?? "G").charAt(0).toLocaleUpperCase(local())}
        </span>
      )}
      <span className="km-rozet" data-tur={o.tur} aria-hidden>
        <Badge />
      </span>
    </div>
  );
}

/** Anket öğesi seçiliyken satır başlığı: soruların kısa başlıkları (soru metni kartta tam yazılı). */
function surveyHeading(o: IncomingItem): string | null {
  const b = o.bekleyen;
  if (!b) return null;
  const titles =
    b.kind === "anket" || b.kind === "koordinator-anket"
      ? b.questions.map((s) => s.title?.trim()).filter(Boolean)
      : b.kind === "ekran-anket"
        ? [b.kart.question?.title?.trim()].filter(Boolean)
        : [];
  return titles.length ? titles.join(" · ") : null;
}

const isSurvey = (o: IncomingItem) =>
  o.bekleyen?.kind === "anket" ||
  o.bekleyen?.kind === "koordinator-anket" ||
  o.bekleyen?.kind === "ekran-anket";

export function IncomingBox({ gelen: incoming, now }: { gelen: IncomingItem[]; now: number }) {
  const router = useRouter();
  const params = useSearchParams();
  const [note, setNote] = useState<{ anahtar: string; mode: NoteMode } | null>(null);
  // Panel adresle açılır (?kart=N): yenileme, geri tuşu ve bildirim bağlantısı aynı yere döner.
  const openNo = Number(params.get("kart") ?? NaN);
  const pushed = useRef(false);
  const [tab, setTab] = useState<Tab>("tumu");
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { okunan: read, mark } = useReadItems();
  const list = useRef<HTMLDivElement>(null);

  const visible = useMemo(
    () => incoming.filter((o) => !removed.has(o.anahtar)),
    [incoming, removed],
  );
  const numbers = {
    tumu: Math.min(visible.length, visible.filter((o) => o.grup === "karar").length + ALL_INFO_MAX),
    karar: visible.filter((o) => o.grup === "karar").length,
    bilgi: visible.filter((o) => o.grup === "bilgi").length,
  };
  const lines =
    tab === "tumu"
      ? [
          ...visible.filter((o) => o.grup === "karar"),
          ...visible.filter((o) => o.grup === "bilgi").slice(0, ALL_INFO_MAX),
        ]
      : visible.filter((o) => o.grup === tab);
  // Seçim kayboldu (satır kalktı, sekme değişti): sıradaki satır seçilir.
  const selectedItem = lines.find((o) => o.anahtar === selected) ?? lines[0] ?? null;

  useEffect(() => {
    if (selectedItem) mark(selectedItem.anahtar);
  }, [selectedItem, mark]);

  const cards = visible.filter((o) => o.kart);
  const openItem = Number.isFinite(openNo) ? cards.find((o) => o.kart!.no === openNo) : undefined;
  const openCard = useCallback((o: IncomingItem) => {
    if (!o.kart) return;
    const url = meetingAddress({ kart: o.kart.no });
    if (pushed.current) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
    pushed.current = true;
  }, []);
  const closeCard = useCallback(() => {
    // Açılış bu sayfada geçmişe eklendiyse geri dönülür (geri tuşu panelden önceki hâle döner).
    if (pushed.current) window.history.back();
    else window.history.replaceState(null, "", meetingAddress());
    pushed.current = false;
  }, []);
  useEffect(() => {
    const pop = () => {
      pushed.current = false;
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  const select = (key: string, focus = false) => {
    setSelected(key);
    setError(null);
    if (focus)
      list.current
        ?.querySelector<HTMLElement>(`[data-anahtar="${CSS.escape(key)}"]`)
        ?.focus({ preventScroll: false });
  };

  /** Eylemden sonra satır listeden düşer (canlı akış kaynağı kapatınca kesinleşir). */
  const make = async (o: IncomingItem, f: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const i = lines.findIndex((x) => x.anahtar === o.anahtar);
    const next = lines[i + 1] ?? lines[i - 1];
    try {
      await f();
      setRemoved((k) => new Set([...k, o.anahtar]));
      if (next) setSelected(next.anahtar);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.actionError);
    } finally {
      setBusy(false);
    }
  };

  const approve = (o: IncomingItem) =>
    o.kaynak.tip === "kart" &&
    make(o, () =>
      request(`/api/approval-cards/${(o.kaynak as { id: string }).id}`, { decision: "onayla" }),
    );
  const fix = (o: IncomingItem) => {
    if (o.kart) setNote({ anahtar: o.anahtar, mode: "duzelt" });
    else if (o.kaynak.tip === "kart")
      router.push(meetingAddress({ kart: o.kaynak.no }), { scroll: false });
  };
  const sendNote = (o: IncomingItem, mode: NoteMode, text: string) =>
    o.kaynak.tip === "kart" &&
    make(o, async () => {
      await request(`/api/approval-cards/${(o.kaynak as { id: string }).id}`, {
        decision: mode,
        note: text,
      });
      setNote(null);
    });
  /** Panelde karar verildi: öğe listeden düşer, panel kapanır (adres sayfa tazelenmeden önce temizlenir). */
  const decidedInDrawer = (o: IncomingItem) => {
    const i = lines.findIndex((x) => x.anahtar === o.anahtar);
    const next = lines[i + 1] ?? lines[i - 1];
    setRemoved((k) => new Set([...k, o.anahtar]));
    if (next) setSelected(next.anahtar);
    window.history.replaceState(null, "", meetingAddress());
    pushed.current = false;
  };
  const postpone = (o: IncomingItem) => make(o, () => topicRequest(o, "ertele"));
  const close = (o: IncomingItem) =>
    o.kapatilabilir &&
    make(o, () =>
      o.kaynak.tip === "yol"
        ? request("/api/roadmap/record", { id: o.kaynak.id, action: "kapat" })
        : topicRequest(o, "kapat"),
    );

  const keyboard = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    // Portaldaki yan panelden (sonuç kartının "Aç"ı) gelen tuşlar React ağacında buraya da kabarır.
    if (!e.currentTarget.contains(target)) return;
    if (target.closest("input, textarea, select, [contenteditable='true'], .km-govde")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const i = selectedItem ? lines.indexOf(selectedItem) : -1;
    const key = e.key.toLowerCase();
    if (key === "arrowdown" || key === "j") {
      const s = lines[Math.min(lines.length - 1, i + 1)];
      if (s) select(s.anahtar, true);
    } else if (key === "arrowup" || key === "k") {
      const s = lines[Math.max(0, i - 1)];
      if (s) select(s.anahtar, true);
    } else if (!selectedItem || target.closest("button, a")) {
      return;
    } else if (key === "enter") {
      if (selectedItem.kaynak.tip === "kart") void approve(selectedItem);
      else return;
    } else if (key === "d") {
      if (selectedItem.kaynak.tip === "kart") fix(selectedItem);
      else return;
    } else if (key === "e") {
      void postpone(selectedItem);
    } else if (key === "x") {
      if (selectedItem.kapatilabilir) void close(selectedItem);
      else return;
    } else {
      return;
    }
    e.preventDefault();
  };

  const tabs = (["tumu", "karar", "bilgi"] as const).filter((s) => s === "tumu" || numbers[s] > 0);

  return (
    <section className="km-panel" aria-labelledby="km-gelen">
      <div className="km-panel-ust">
        <span className="km-k-baslik" id="km-gelen">
          {t.gelen}
        </span>
        <div className="km-sekmeler" role="tablist" aria-label={t.gelen}>
          {tabs.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={tab === s}
              className="km-sekme"
              onClick={() => setTab(s)}
            >
              {t.sekme[s]} <b className="sayi">{numbers[s]}</b>
            </button>
          ))}
        </div>
      </div>
      {lines.length === 0 ? (
        <div className="km-bos" role="status">
          <span className="km-ic">
            <Inbox aria-hidden />
          </span>
          <b>{numbers.tumu === 0 ? t.bos : t.emptyTab}</b>
        </div>
      ) : (
        <>
          <div className="km-liste" ref={list} onKeyDown={keyboard} role="list">
            {lines.map((o) => {
              const isSelected = selectedItem?.anahtar === o.anahtar;
              const card = o.kaynak.tip === "kart" ? o.kaynak : null;
              if (o.kart)
                return (
                  <div key={o.anahtar} role="listitem">
                    <ApprovalItem
                      o={o}
                      kart={o.kart}
                      selected={isSelected}
                      unread={!read.has(o.anahtar)}
                      now={now}
                      busy={busy}
                      note={note?.anahtar === o.anahtar ? note.mode : null}
                      avatar={<Avatar o={o} />}
                      onSelect={() => select(o.anahtar)}
                      onOpen={() => openCard(o)}
                      onApprove={() => void approve(o)}
                      onNote={(mode) => {
                        select(o.anahtar);
                        setNote(mode ? { anahtar: o.anahtar, mode } : null);
                      }}
                      onSendNote={(mode, text) => void sendNote(o, mode, text)}
                    />
                    {isSelected && error && (
                      <p className="km-hata" role="alert">
                        {error}
                      </p>
                    )}
                  </div>
                );
              const survey = isSurvey(o);
              const heading = isSelected && survey ? surveyHeading(o) : null;
              return (
                <div key={o.anahtar} role="listitem">
                  <div
                    className="km-satir"
                    data-anahtar={o.anahtar}
                    data-secili={isSelected || undefined}
                    data-okundu={(o.grup === "bilgi" && read.has(o.anahtar)) || undefined}
                    data-acik={(isSelected && (!!o.bekleyen || o.tur === "sonuc")) || undefined}
                    tabIndex={isSelected ? 0 : -1}
                    aria-current={isSelected || undefined}
                    onClick={() => select(o.anahtar)}
                    onFocus={() => !isSelected && select(o.anahtar)}
                  >
                    <Avatar o={o} />
                    <div className="km-metin">
                      <div className="km-t">
                        {!read.has(o.anahtar) && <i className="km-okunmadi" aria-hidden />}
                        <span>{heading ?? o.baslik}</span>
                      </div>
                      <div className="km-a">{o.alt.join(" · ")}</div>
                    </div>
                    <div className="km-sag">
                      {isSelected && (card || o.kapatilabilir) && (
                        <span className="km-eylemler">
                          {card ? (
                            <>
                              <button
                                type="button"
                                className="km-e ana"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void approve(o);
                                }}
                              >
                                {texts.onaylar.onayla[card.eylem] ?? t.eylem.onayla}{" "}
                                <kbd>
                                  <CornerDownLeft aria-hidden />
                                </kbd>
                              </button>
                              <button
                                type="button"
                                className="km-e"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  fix(o);
                                }}
                              >
                                {t.eylem.duzelt} <kbd>D</kbd>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="km-e"
                              disabled={busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void close(o);
                              }}
                            >
                              {t.eylem.kapat} <kbd>X</kbd>
                            </button>
                          )}
                        </span>
                      )}
                      <time dateTime={o.zaman} title={new Date(o.zaman).toLocaleString(local())}>
                        {shortDuration(o.zaman, now)}
                      </time>
                    </div>
                  </div>
                  {isSelected && error && (
                    <p className="km-hata" role="alert">
                      {error}
                    </p>
                  )}
                  {isSelected && o.bekleyen && (
                    <div className="km-govde" data-anket={survey || undefined}>
                      <PendingBody b={o.bekleyen} />
                    </div>
                  )}
                  {isSelected && o.tur === "sonuc" && o.kaynak.tip === "is" && (
                    <div className="km-govde">
                      <TaskResult no={o.kaynak.no} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="km-alt-ipucu" aria-hidden>
            <span>
              <kbd>
                <ArrowUp />
              </kbd>
              <kbd>
                <ArrowDown />
              </kbd>
              {t.ipucu.browse}
            </span>
            <span>
              <kbd>
                <CornerDownLeft />
              </kbd>
              {t.ipucu.onayla}
            </span>
            <span>
              <kbd>E</kbd>
              {t.ipucu.ertele}
            </span>
            <span>
              <kbd>X</kbd>
              {t.ipucu.kapat}
            </span>
          </div>
        </>
      )}
      {openItem?.kart && (
        <CardDrawer
          kart={openItem.kart}
          renk={openItem.proje ? emphasis(openItem.proje.renk) : undefined}
          sira={{ i: cards.indexOf(openItem), n: cards.length }}
          onClose={closeCard}
          onMove={(d) => {
            const next = cards[cards.indexOf(openItem) + d];
            if (next) {
              select(next.anahtar);
              openCard(next);
            }
          }}
          onDecided={() => decidedInDrawer(openItem)}
        />
      )}
    </section>
  );
}
