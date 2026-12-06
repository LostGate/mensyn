"use client";

// Ekip kartında kullanıcıyı bekleyen iş (2026-11-16, 2026-11-24): adım akışının yerinde soru özeti ve
// her bekleme türü için kartın üstünde gerçek düğmeler; panel ya da pencere açmak isteğe bağlı.
//  - izin: İzin ver / Reddet (tek seferlik; kalıcı seçenekler Ayrıntı'da)
//  - soru kartı (AskUserQuestion): seçenekler kartta küçük liste; çok sorulu kartta adım adım,
//    çoklu seçimde işaretle + Devam; terminaldeki gözden geçirmede Cevapları gönder / Atla
//  - düz metin soru: kartta tek satır cevap alanı
//  - onay kartı: Onayla / Düzelt (düzeltme notu kartta yazılır)
// Gönderim paneldekiyle aynı yoldan (/api/meeting/answer, /api/approval-cards/<id>); tıklanınca hemen
// sonuç görünür (iyimser), ikinci tıklama gitmez, sunucu reddederse düğmeler kısa hatayla geri gelir.
import { ArrowUp, Check, ChevronRight, PencilLine, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PendingCard, permissionLabel } from "@/components/meeting/pending-card";
import {
  surveyStep,
  surveyBody,
  screenMultiBody,
  cardIdentity,
  cardOptions,
  type TeamPending,
} from "@/lib/team-pending";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { meetingAddress } from "@/lib/page-urls";
import type { SurveyAnswer } from "@/lib/meeting-survey";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

const ot = lazy(() => texts.onaylar);

/** Onay kartı yalnız çalışan yeni bir işle meşgul değilken kartta (meşgulken adımlar görünür kalır). */
const APPROVAL_SHOWN_STATES = new Set(["bosta", "bitti", "kapali", "hata"]);

/** Kartta gösterilecek bekleyen: çalışan işteyken onay kartı geri durur (üst çubukta, Toplantı'da). */
export function visiblePending(
  b: TeamPending | undefined,
  badgeType: string,
): TeamPending | undefined {
  return b?.kind === "onay-karti" && !APPROVAL_SHOWN_STATES.has(badgeType) ? undefined : b;
}

/** Gönderilen cevabın türü: kartta kalan kısa sonucu belirler. */
type Result = "izin" | "ret" | "cevap" | "onay" | "duzelt";

const resultText = (s: Result): string =>
  ({
    izin: teamExtraText.sonuc.izin,
    ret: ot.durum.reddedildi,
    cevap: teamExtraText.sonuc.cevap,
    onay: ot.durum.onaylandi,
    duzelt: ot.durum.revizede,
  })[s];

interface Status {
  kimlik: string;
  d: "bos" | "gitti" | "hata";
  sonuc?: Result;
  hata?: string;
  /** Anket: cevaplanan sorular (adım adım). */
  cevaplar: SurveyAnswer[];
  /** Çoklu seçimli soru: işaretliler (anket: seçenek dizini, ekran anketi: seçenek no). */
  marked: number[] | null;
  /** Onay kartı: düzeltme notu yazılıyor mu. */
  duzelt: boolean;
}

/** Kartta görünen tek seçenek (düğme). */
export interface CardButton {
  label: string;
  description?: string;
  /** evet: birincil; ret: geri çevir; diger: seçenek. */
  kind: "evet" | "diger" | "ret";
  /** Çoklu seçimde işaretli mi (tek seçimde yok). */
  marked?: boolean;
}

const empty = (identity: string): Status => ({
  kimlik: identity,
  d: "bos",
  cevaplar: [],
  marked: null,
  duzelt: false,
});

async function post(url: string, body: object) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(j?.error ?? teamExtraText.server(res.status));
  }
}

/**
 * Karttan cevap: görünen düğmeler, seçme (1–9 tuşları da), metin ve onay kararı. Durum bekleyenin
 * kimliğine bağlı: sıradaki istek (ya da ekran anketinde sıradaki soru) gelince düğmeler yeniden
 * belirir. Gönderilen istek ikinci kez gitmez (sonuç hâli düğmeleri kaldırır, kilit çift tıkı keser).
 */
export function useCardAnswer(b: TeamPending | undefined) {
  const identity = b ? cardIdentity(b) : "";
  const [raw, setStatus] = useState<Status>(() => empty(identity));
  const status = raw.kimlik === identity ? raw : empty(identity);
  const lock = useRef("");
  const update = (f: (d: Status) => Status) =>
    setStatus((o) => f(o.kimlik === identity ? o : empty(identity)));
  const answerPath = "/api/meeting/answer";

  const send = async (url: string, body: object, result: Result, back?: Partial<Status>) => {
    if (!b || lock.current === identity) return;
    lock.current = identity;
    update((o) => ({ ...o, d: "gitti", sonuc: result, hata: undefined }));
    try {
      await post(url, body);
    } catch (e) {
      lock.current = "";
      update((o) => ({
        ...o,
        ...back,
        d: "hata",
        sonuc: result,
        hata: e instanceof Error ? e.message : undefined,
      }));
    }
  };

  // Görünen düğmeler ve soru satırı (bekleyen türüne ve anket adımına göre).
  const fixed = b ? cardOptions(b, permissionLabel) : [];
  let buttons: CardButton[] = fixed;
  let question: { text: string; no?: number; total?: number } | null = null;
  let multi = false;
  const screenFirst =
    b?.kind === "ekran-anket"
      ? (b.kart.question?.options.filter((o) => o.marked).map((o) => o.no) ?? [])
      : [];
  if (b?.kind === "anket") {
    const step = surveyStep(b, status.cevaplar.length);
    buttons = [];
    if (step) {
      multi = step.question.multi;
      question = { text: step.question.question, no: step.no, total: step.total };
      buttons = step.question.options.map((o, i) => ({
        label: o.label,
        description: o.description || undefined,
        kind: "diger",
        marked: multi ? (status.marked ?? []).includes(i) : undefined,
      }));
    }
  } else if (b?.kind === "ekran-anket") {
    const s = b.kart.question;
    const tab = b.kart.tabs;
    const order = tab.findIndex((k) => !k.answered);
    question = s
      ? {
          text: s.text,
          ...(tab.length > 1 && order >= 0 ? { no: order + 1, total: tab.length } : {}),
        }
      : { text: teamExtraText.review };
    if (s?.multi) {
      multi = true;
      const marked = status.marked ?? screenFirst;
      buttons = s.options.map((o) => ({
        label: o.label,
        description: o.description || undefined,
        kind: "diger",
        marked: marked.includes(o.no),
      }));
    }
  }

  const advanceSurvey = (answers: SurveyAnswer[]) => {
    if (b?.kind !== "anket") return;
    if (answers.length < b.questions.length)
      return update((o) => ({ ...o, cevaplar: answers, marked: null }));
    // Son soru: hepsi birlikte gider; hata olursa anket baştan seçilir.
    update((o) => ({ ...o, cevaplar: answers, marked: null }));
    void send(answerPath, surveyBody(b, answers), "cevap", { cevaplar: [], marked: null });
  };

  const mark = (value: number, first: number[]) =>
    update((o) => {
      const s = new Set(o.marked ?? first);
      if (s.has(value)) s.delete(value);
      else s.add(value);
      return { ...o, marked: [...s] };
    });

  /** i. düğme: tek seçimde hemen gönderir (ya da anketin sıradaki sorusuna geçer), çokluda işaretler. */
  const select = (i: number) => {
    if (!b || status.d === "gitti" || !buttons[i]) return;
    if (b.kind === "anket") {
      if (multi) return mark(i, []);
      return advanceSurvey([...status.cevaplar, { selected: [i] }]);
    }
    if (b.kind === "ekran-anket" && multi && b.kart.question)
      return mark(b.kart.question.options[i]!.no, screenFirst);
    const k = fixed[i];
    if (!k) return;
    const result: Result = k.kind === "ret" ? "ret" : b.kind === "izin" ? "izin" : "cevap";
    void send(answerPath, k.body, result);
  };

  /** Çoklu seçimde işaretlileri gönderir (anket: sıradaki soruya geçer). */
  const continued = () => {
    if (!b || status.d === "gitti") return;
    if (b.kind === "anket") {
      const selected = [...(status.marked ?? [])].sort((x, y) => x - y);
      return advanceSurvey([...status.cevaplar, { selected: selected }]);
    }
    if (b.kind === "ekran-anket" && b.kart.question)
      void send(answerPath, screenMultiBody(b, status.marked ?? screenFirst), "cevap");
  };
  const continueReady = buttons.some((x) => x.marked);

  const sendText = (text: string) => {
    if (b?.kind !== "soru" || !text.trim()) return;
    void send(
      answerPath,
      { kind: "soru", role: b.role, time: b.time, text: text.trim() },
      "cevap",
    );
  };

  const approve = () => {
    if (b?.kind !== "onay-karti") return;
    void send(`/api/approval-cards/${b.kartId}`, { decision: "onayla" }, "onay");
  };
  const sendCorrection = (not: string) => {
    if (b?.kind !== "onay-karti" || !not.trim()) return;
    update((o) => ({ ...o, duzelt: false }));
    // Hata olursa not alanı yazılan notla geri açılır.
    void send(`/api/approval-cards/${b.kartId}`, { decision: "duzelt", note: not.trim() }, "duzelt", {
      duzelt: true,
    });
  };
  const openCorrection = (openUp: boolean) => update((o) => ({ ...o, duzelt: openUp }));

  return {
    b,
    buttons,
    question: question,
    multi: multi,
    continueReady,
    select,
    devam: continued,
    sendText,
    onayla: approve,
    sendCorrection,
    openCorrection,
    status: status,
  };
}

export type CardAnswer = ReturnType<typeof useCardAnswer>;

// Düğme dili (koyu kart zemini, 2026-11-25): tek yükseklik (masaüstü 32 px, telefonda ve dokunmatikte
// 44 px), tek köşe. Birincil beyaz dolgu değil, kartın bekleme renginde (amber) ton + saç teli: kartta
// tek vurgu o renk kalır. İkincil hafif dolgu + saç teli, sessiz yalnız yazı.
const button =
  "basilir pointer-events-auto inline-flex h-8 max-w-full min-w-0 items-center justify-center gap-2 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-white/50 focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-40 mobil:h-11 mobil:px-4 mobil:text-[14px] pointer-coarse:h-11";
const primary =
  "bg-terminal-onay/[0.14] text-terminal-onay ring-1 ring-terminal-onay/35 ring-inset hover:bg-terminal-onay/[0.22]";
const secondary =
  "bg-white/[0.05] text-terminal-fg ring-1 ring-white/[0.10] ring-inset hover:bg-white/[0.10]";
const silent = "text-terminal-soft hover:bg-white/[0.08] hover:text-terminal-fg";
const field =
  "pointer-events-auto min-w-0 rounded-lg bg-white/[0.06] px-3 text-[13px] text-terminal-fg ring-1 ring-white/[0.14] ring-inset outline-none placeholder:text-terminal-soft/75 focus:ring-white/40 mobil:text-[16px]";

/**
 * Kartta düğme ızgarası: eşit iki sütun, yetim düğme yok (tek sayıda sonuncu tam genişlik). Dar
 * kartta (1366) da etiketler kesilmeden okunur; 3 sütunda 79 px'e iniyordu.
 */
export function grid(n: number): string {
  if (n <= 1) return "grid-cols-1";
  return n % 2 ? "grid-cols-2 [&>:last-child]:col-span-2" : "grid-cols-2";
}

/** Yazı alanları kartın tıklamasına (terminali aç) ve tuşlarına (1–9, Enter) karışmasın. */
const stop = {
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
  onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
};

export function CardPending({
  text: text,
  cevap: answer,
  onReply,
  onTerminal,
  face,
}: {
  /** Ayrıntı okunamadıysa gösterilecek kısa metin ("Onayınızı bekliyor"). */
  text: string;
  cevap: CardAnswer;
  onReply: () => void;
  /** Terminali açar (ekip kartı). İzin isteminde İzin ver çıkarılamadıysa tek yol budur. */
  onTerminal?: () => void;
  /**
   * Ekip kartında (2026-11-25): yüz sabit boyutta solda, soru sağında sola hizalı (en çok 2–3
   * satır), düğmeler altta tam genişlikte eşit ızgara. Yoksa (telefon alt sayfası) ortalı dizilim.
   */
  face?: React.ReactNode;
}) {
  const { b, buttons, question: question, multi: multi, status: status } = answer;
  const card = face !== undefined;
  const title =
    question?.text ?? (b?.kind === "onay-karti" ? `#${b.no} ${b.summary}` : (b?.summary ?? text));
  const step = question?.total && question.total > 1 ? `${question.no}/${question.total}` : null;
  const openUp = (e: React.MouseEvent) => {
    e.stopPropagation();
    onReply();
  };
  // İzin isteminde düğme çıkarılamadı (istem okunamadı ya da tanınmayan seçenekler): tek başına
  // Reddet bırakılmaz, istem terminalde yanıtlanır.
  const inTerminal = b?.kind === "izin" && !buttons.length && !!onTerminal;
  // Soru metni ayrıntıyı (Toplantı'daki tam kart) açar. Yan dizilimde satır sınırı iç yazıda:
  // kısa kartta globals.css'teki [data-kart-soru] kuralı soruyu tek satıra indirmesin.
  const questionItem = (
    <button
      type="button"
      data-kart-soru
      onClick={openUp}
      title={b?.summary ?? text}
      className={cn(
        "pointer-events-auto rounded-lg text-[13px] leading-5 font-medium text-pretty text-terminal-fg decoration-white/30 underline-offset-[3px] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white/40 [overflow-wrap:anywhere]",
        card ? "min-w-0 flex-1 text-left" : "line-clamp-2 max-w-full text-center",
      )}
    >
      <span className={cn(card && "line-clamp-2 @min-[400px]/kart:line-clamp-3")}>
        {step && (
          <span className="mr-1.5 text-terminal-muted tabular-nums" data-kart-adim>
            {step}
          </span>
        )}
        {title}
      </span>
    </button>
  );
  return (
    <div
      data-kart-bekleyen={b?.kind ?? "bilinmiyor"}
      data-kart-yerlesim={card ? "yan" : "orta"}
      className={cn(
        "flex w-full min-w-0 flex-col",
        card ? "min-h-0 gap-3" : "max-w-[420px] shrink-0 items-center gap-2",
      )}
    >
      {card ? (
        <div className="flex min-w-0 items-center gap-3">
          {face}
          {questionItem}
          {/* Ayrıntı (tam istem, kalıcı izin, serbest cevap): sorunun yanında ok. */}
          <button
            type="button"
            data-kart-yanitla
            aria-label={teamExtraText.ayrinti}
            title={teamExtraText.ayrinti}
            onClick={openUp}
            className="basilir pointer-events-auto -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-terminal-muted outline-none hover:bg-white/[0.08] hover:text-terminal-fg focus-visible:ring-2 focus-visible:ring-white/40 pointer-coarse:size-11"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      ) : (
        questionItem
      )}
      {status.d === "gitti" ? (
        <p
          role="status"
          data-kart-sonuc={status.sonuc ?? ""}
          className="animate-ortu inline-flex h-8 items-center gap-2 text-[13px] font-medium text-terminal-soft mobil:h-11"
        >
          {status.sonuc === "ret" ? (
            <X className="size-3.5" aria-hidden />
          ) : status.sonuc === "duzelt" ? (
            <PencilLine className="size-3.5" aria-hidden />
          ) : (
            <Check className="size-3.5 text-terminal-bitti" aria-hidden />
          )}
          {resultText(status.sonuc ?? "cevap")}
        </p>
      ) : b?.kind === "soru" ? (
        <TextAnswer cevap={answer} kart={card} />
      ) : b?.kind === "onay-karti" ? (
        <ApprovalAnswer cevap={answer} kart={card} />
      ) : (
        <div
          className={
            card
              ? cn(
                  "grid min-h-0 w-full gap-2 overflow-y-auto",
                  grid(buttons.length + (multi ? 1 : 0)),
                )
              : "flex max-w-full flex-wrap items-center justify-center gap-2"
          }
          role={multi ? "group" : undefined}
          aria-label={multi ? teamExtraText.multiSelection : undefined}
        >
          {buttons.map((s, i) => (
            <button
              key={`${i}:${s.label}`}
              type="button"
              data-kart-secenek={i + 1}
              data-kart-secenek-tur={s.kind}
              aria-pressed={s.marked}
              title={`${s.description ?? s.label}${i < 9 ? ` (${i + 1})` : ""}`}
              aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
              onClick={(e) => {
                e.stopPropagation();
                answer.select(i);
              }}
              className={cn(
                button,
                s.kind === "evet" ? primary : s.kind === "ret" ? silent : secondary,
                s.marked && "bg-white/[0.2] ring-white/45 hover:bg-white/[0.24]",
              )}
            >
              {s.marked !== undefined && (
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] ring-1 ring-inset",
                    s.marked
                      ? "bg-terminal-fg text-terminal-bg ring-terminal-fg"
                      : "ring-white/40",
                  )}
                >
                  {s.marked && <Check className="size-3" strokeWidth={3} />}
                </span>
              )}
              <span className="truncate">{s.label}</span>
            </button>
          ))}
          {multi && (
            <button
              type="button"
              data-kart-devam
              disabled={!answer.continueReady}
              onClick={(e) => {
                e.stopPropagation();
                answer.devam();
              }}
              className={cn(button, primary)}
            >
              {teamExtraText.devam}
            </button>
          )}
          {/* Ayrıntı ayrı öğe; seçenek yoksa tek yol. Yan dizilimde Ayrıntı sorunun yanındaki ok,
              burada yalnız seçeneksiz istemin Yanıtla düğmesi kalır. */}
          {(!card || !buttons.length) && (
            <button
              type="button"
              data-kart-yanitla={card ? undefined : ""}
              data-kart-terminal={inTerminal ? "" : undefined}
              onClick={
                inTerminal
                  ? (e) => {
                      e.stopPropagation();
                      onTerminal();
                    }
                  : openUp
              }
              className={cn(button, buttons.length ? silent : secondary)}
            >
              {inTerminal
                ? teamExtraText.openInTerminal
                : buttons.length
                  ? teamExtraText.ayrinti
                  : teamExtraText.reply}
            </button>
          )}
        </div>
      )}
      {status.d === "hata" && (
        <p
          role="alert"
          data-kart-hata
          className={cn(
            "max-w-full text-[12px] text-terminal-hata",
            card ? "text-left" : "text-center",
          )}
        >
          {status.hata
            ? teamExtraText.gonderilemedi(status.hata)
            : teamExtraText.sendFailedRetry}
        </p>
      )}
    </div>
  );
}

/** Düz metin soru: kartta tek satır cevap; Enter gönderir. */
function TextAnswer({ cevap: answer, kart: card }: { cevap: CardAnswer; kart: boolean }) {
  const [text, setText] = useState("");
  return (
    <form
      data-kart-metin
      {...stop}
      onSubmit={(e) => {
        e.preventDefault();
        answer.sendText(text);
      }}
      className={cn("pointer-events-auto flex w-full items-center gap-2", !card && "max-w-[360px]")}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={teamExtraText.yourAnswer}
        placeholder={teamExtraText.writeYourAnswer}
        maxLength={4000}
        className={cn(field, "h-8 flex-1 mobil:h-11 pointer-coarse:h-11")}
      />
      <button
        type="submit"
        disabled={!text.trim()}
        aria-label={teamExtraText.gonder}
        title={teamExtraText.sendEnter}
        className={cn(button, primary, "w-8 px-0 mobil:w-11 mobil:px-0 pointer-coarse:w-11")}
      >
        <ArrowUp className="size-4" strokeWidth={2.25} aria-hidden />
      </button>
    </form>
  );
}

/** Onay kartı: Onayla / Düzelt; düzeltme notu kartta yazılır (Ctrl+Enter gönderir, Esc vazgeçer). */
function ApprovalAnswer({ cevap: answer, kart: card }: { cevap: CardAnswer; kart: boolean }) {
  const { b, status: status } = answer;
  const [not, setNot] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (status.duzelt) ref.current?.focus();
  }, [status.duzelt]);
  if (b?.kind !== "onay-karti") return null;
  if (status.duzelt)
    return (
      <div
        {...stop}
        data-kart-duzelt
        className={cn("pointer-events-auto flex w-full flex-col gap-2", !card && "max-w-[360px]")}
      >
        <textarea
          ref={ref}
          value={not}
          onChange={(e) => setNot(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) answer.sendCorrection(not);
            if (e.key === "Escape") answer.openCorrection(false);
          }}
          rows={card ? 1 : 2}
          aria-label={teamExtraText.correctionNote}
          placeholder={ot.fixNote}
          className={cn(field, "resize-none py-2 leading-[18px]")}
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => answer.openCorrection(false)} className={cn(button, silent)}>
            {ot.giveUp}
          </button>
          <button
            type="button"
            data-kart-duzelt-gonder
            disabled={!not.trim()}
            onClick={() => answer.sendCorrection(not)}
            className={cn(button, primary)}
          >
            {ot.gonder}
          </button>
        </div>
      </div>
    );
  return (
    <div
      className={
        card
          ? "grid w-full grid-cols-2 gap-2"
          : "flex max-w-full flex-wrap items-center justify-center gap-2"
      }
    >
      <button
        type="button"
        data-kart-onayla
        onClick={(e) => {
          e.stopPropagation();
          answer.onayla();
        }}
        title={ot.onayla[b.action] ?? ot.onayla.birlestir}
        className={cn(button, primary)}
      >
        {/* Kartta kısa etiket (dar kartta üç düğme tek satıra sığsın); yayında ne olacağı yazılı kalır. */}
        {ot.onayla[b.action] ?? ot.onayla.birlestir}
      </button>
      <button
        type="button"
        data-kart-duzelt-ac
        onClick={(e) => {
          e.stopPropagation();
          answer.openCorrection(true);
        }}
        className={cn(button, secondary)}
      >
        {ot.duzelt}
      </button>
      {/* Yan dizilimde Ayrıntı sorunun yanındaki ok (aynı tam kartı açar). */}
      {!card && (
        <Link
          href={meetingAddress({ kart: b.no })}
          onClick={(e) => e.stopPropagation()}
          className={cn(button, silent)}
        >
          {teamExtraText.ayrinti}
        </Link>
      )}
    </div>
  );
}

/** Tam bekleyen kartı (Toplantı'dakiyle aynı) pencerede; Esc ya da dışına tıklamak kapatır. */
export function PendingWindow({
  b,
  onClose,
}: {
  b: TeamPending | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (b && !d.open) {
      setNow(Date.now());
      d.showModal();
    }
    if (!b && d.open) d.close();
  }, [b]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === ref.current) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={b ? `${b.sender.name}: ${b.summary}` : undefined}
      className="bg-background text-foreground m-auto w-[min(640px,calc(100vw-32px))] rounded-2xl border p-4 shadow-[0_12px_48px_rgb(0_0_0/0.35)] backdrop:bg-black/40"
    >
      {b && <PendingCard b={b} project={undefined} now={now} />}
    </dialog>
  );
}
