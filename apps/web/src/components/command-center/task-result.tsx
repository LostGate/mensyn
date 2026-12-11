"use client";

// Gündem gelen kutusunda seçili "biten sonuç" satırının kartı: sohbetteki sonuç kartının aynısı
// (görsel, PDF, video önizleme; Aç / İndir; dal). Kart satır seçilince /api/agenda/result'tan gelir.
// "Aç" sohbetteki gibi uygulama içi yan panelde açılır: masaüstünde gelen kutusunun sağında, dar
// ekranda (telefon) tam ekran.
import { useEffect, useRef, useState } from "react";
import { SidePanelProvider } from "@/components/chat/side-panel";
import { ResultCard } from "@/components/coordinator/result-card";
import "@/components/chat/chat.css";
import type { TaskResultCard } from "@/lib/task-result";
import { commandCenterTexts } from "@/lib/strings";

const t = commandCenterTexts;

type State = { no: number; card: TaskResultCard | null; error: boolean };

// Aynı oturumda tekrar açılan kart beklemeden gelir; arkada tazelenir.
const cache = new Map<number, TaskResultCard>();

export function TaskResult({ no }: { no: number }) {
  const [state, setState] = useState<State>(() => ({
    no,
    card: cache.get(no) ?? null,
    error: false,
  }));
  const current = state.no === no ? state : { no, card: cache.get(no) ?? null, error: false };

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/agenda/result?no=${no}`, { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const { card } = (await r.json()) as { card: TaskResultCard };
        cache.set(no, card);
        setState({ no, card, error: false });
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setState((s) => ({ no, card: s.no === no ? s.card : null, error: true }));
      });
    return () => ctrl.abort();
  }, [no]);

  if (current.card) return <WithPanel card={current.card} />;
  return (
    <p
      className={current.error ? "km-hata km-sonuc-durum" : "km-sonuc-durum"}
      role={current.error ? "alert" : "status"}
    >
      {current.error ? t.resultError : t.resultLoading}
    </p>
  );
}

function WithPanel({ card }: { card: TaskResultCard }) {
  const box = useRef<HTMLDivElement>(null);
  // Panel gelen kutusu panelinin yanına açılır (sohbette sohbet sütununun yanına açıldığı gibi).
  const column = useRef<HTMLElement | null>(null);
  useEffect(() => {
    column.current = box.current?.closest<HTMLElement>(".km-panel") ?? null;
  }, []);
  return (
    <div ref={box}>
      <SidePanelProvider columnRef={column}>
        <ResultCard oge={card} />
      </SidePanelProvider>
    </div>
  );
}
