"use client";

// /api/live SSE'sine sayfa başına tek bağlantı: rozet, kullanım satırı vb. aynı EventSource'u paylaşır.
// Son değer saklanır; sonradan abone olan bileşen hemen alır. Abone kalmayınca bağlantı kapanır;
// koparsa EventSource kendiliğinden yeniden bağlanır.
import type { TeamPending } from "./team-pending";
import type { UnreadMap } from "@workspace/db";

export type LiveEvent =
  | "onay"
  | "kullanim"
  | "sonuc"
  | "okunmamis"
  | "toplanti"
  | "yapilacak"
  // başlık göstergesi: yalnız sistemIste() ile istenince (?sistem=1) gelir
  | "sistem"
  | "sistem-gecmis";

/** "toplanti" olayının verisi (JSON): kullanıcıyı bekleyenlerin sayısı ve tek satırları. */
export interface MeetingEvent {
  count: number;
  items: { key: string; summary: string; from: string; project: string | null; kind?: string }[];
  /** Çalışan terminallerinin bekleyenleri, tam hâliyle (ekip kartından yanıt, lib/ekip-bekleyen.ts). */
  team?: TeamPending[];
}

/** "okunmamis" olayının verisi (JSON): okunmamışı olan oturumlar (slug, genel "") → gösterge türü. */
export type UnreadEvent = UnreadMap;

/** "sonuc" olayının verisi (JSON): en son sonuç kartı (masaüstü bildirimi); yoksa null. */
export type ResultEvent = { id: string; title: string; project: string | null } | null;

/** "kullanim" olayının verisi (JSON): plan kullanımı yüzdeleri. */
export interface UsageEvent {
  session: number | null;
  week: number | null;
}

type Listener = (data: string) => void;
const listeners = new Map<LiveEvent, Set<Listener>>();
const lastData = new Map<LiveEvent, string>();
let source: EventSource | null = null;
let sourceAddress = "";
let systemRequester = 0;

const address = () => (systemRequester > 0 ? "/api/live?sistem=1" : "/api/live");

function bind() {
  const target = address();
  if (source && sourceAddress === target) return;
  source?.close();
  sourceAddress = target;
  const es = new EventSource(target);
  source = es;
  for (const event of listeners.keys()) bindToEvent(es, event);
}

function bindToEvent(es: EventSource, event: LiveEvent) {
  es.addEventListener(event, (e) => {
    if (source !== es) return;
    const data = (e as MessageEvent<string>).data;
    if (event !== "sistem-gecmis") lastData.set(event, data);
    for (const f of listeners.get(event) ?? []) f(data);
  });
}

function closeIfNeeded() {
  if ([...listeners.values()].every((k) => k.size === 0) && source) {
    source.close();
    source = null;
    sourceAddress = "";
    lastData.clear();
  }
}

export function liveSubscriber(event: LiveEvent, d: Listener): () => void {
  let set = listeners.get(event);
  const newEvent = !set;
  if (!set) listeners.set(event, (set = new Set()));
  set.add(d);
  if (!source) bind();
  else if (newEvent) bindToEvent(source, event);
  const last = lastData.get(event);
  if (last !== undefined) d(last);
  return () => {
    set.delete(d);
    closeIfNeeded();
  };
}

/**
 * Başlık göstergesinin sistem ölçümlerini iste (görünürken): ortak bağlantı ?sistem=1 ile yeniden açılır,
 * son isteyen bırakınca parametresiz açılır ve sunucu örneklemeyi durdurur. Bırakma fonksiyonu döner.
 * Yeniden bağlanmada sunucu ilk değerleri yeniden gönderir; dinleyiciler aynı değeri zaten yok sayar
 * (EventSource kopunca da aynısı olur).
 */
export function requestSystem(): () => void {
  systemRequester++;
  lastData.delete("sistem");
  if (source || [...listeners.values()].some((k) => k.size)) bind();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    systemRequester--;
    lastData.delete("sistem");
    if (source) bind();
  };
}
