"use client";

// Koordinatörün sorusu (AskUserQuestion), Claude Desktop'taki soru kartı gibi: seçenek satırları
// (numara tuşlarıyla da seçilir), "Önerilen" vurgusu, çoklu seçim, "Diğer" serbest yazı ve birden
// çok soruda sekmeler. Tek seçimli soruda dokunuş cevaptır; son soruda cevaplar oturuma gider.
import { optionName, type ChatItem, type ChatQuestion } from "@workspace/shared";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Pencil, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { shellExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { chatSerif } from "../chat/font";
import "../chat/chat.css";

const t = lazy(() => texts.sohbet.soru);
type QuestionItem = Extract<ChatItem, { kind: "soru" }>;

/** Bir sorunun yerel cevabı: seçili etiketler + "Diğer" metni. */
interface JobSelection {
  etiketler: string[];
  diger: string;
  digerAcik: boolean;
}

/** Sohbet alanı bundan alçaksa kart yüksekliği alana sığdırılmaz (px). */
const MIN_CLAMP_FIELD = 480;

const emptySelection = (): JobSelection => ({ etiketler: [], diger: "", digerAcik: false });

/** Seçimden araca dönecek cevap (çoklu seçimde virgülle; "Diğer" metni sona). */
export function answerText(s: JobSelection): string {
  const other = s.digerAcik ? s.diger.trim() : "";
  return [...s.etiketler, ...(other ? [other] : [])].join(", ");
}

// Görünüm (galeri 11): numaralı tek satırlık seçenekler, satırlar arası ince çizgi, üzerine gelinen
// satır açık zeminle ve sağda okla belli olur; son satır kalem simgeli "başka bir cevap".
function OptionLine({
  no,
  ad: name,
  aciklama: description,
  onerilen: suggested,
  selected,
  coklu: multi,
  passive,
  vurgu: emphasize = false,
  onSelect,
}: {
  no: number;
  ad: string;
  aciklama: string;
  onerilen: boolean;
  selected: boolean;
  coklu: boolean;
  passive: boolean;
  /** Önerilen seçenek çerçeve ve dolu etiketle belirgin (Gündem gelen kutusu). */
  vurgu?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={selected}
      disabled={passive}
      onClick={onSelect}
      data-secenek={no}
      data-secili={selected}
      data-onerilen={(emphasize && suggested) || undefined}
      className={cn("s-secenek", passive && "pointer-events-none opacity-60")}
    >
      <span aria-hidden className="s-secenek-no">
        {selected ? <Check className="size-4" /> : no}
      </span>
      <span className="flex min-w-0 flex-1 flex-col py-1">
        <span className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "text-foreground min-w-0 leading-5 [overflow-wrap:anywhere]",
              emphasize ? "text-[14px] font-medium" : "text-[15px]",
            )}
          >
            {name}
          </span>
          {suggested && (
            <span
              className={cn(
                "inline-flex h-5 items-center rounded-full px-2 text-[12px] font-medium",
                emphasize ? "bg-foreground text-background" : "text-muted-foreground bg-bubble",
              )}
            >
              {t.onerilen}
            </span>
          )}
        </span>
        {description && (
          <span className="text-muted-foreground mt-1 text-[13px] leading-5 text-pretty">
            {description}
          </span>
        )}
      </span>
      {!multi && <ArrowRight className="s-secenek-ok" aria-hidden />}
    </button>
  );
}

function OtherLine({
  no,
  secim: selection,
  coklu: multi,
  passive,
  onChange,
  onSend,
}: {
  no: number;
  secim: JobSelection;
  coklu: boolean;
  passive: boolean;
  onChange: (s: Partial<JobSelection>) => void;
  onSend: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const full = selection.digerAcik && !!selection.diger.trim();
  return (
    <label
      data-secenek={no}
      data-secili={full}
      className={cn("s-secenek cursor-text", passive && "pointer-events-none opacity-60")}
    >
      <span aria-hidden className="s-secenek-no">
        {full ? <Check className="size-4" /> : <Pencil className="size-3.5" />}
      </span>
      <input
        ref={ref}
        value={selection.diger}
        disabled={passive}
        maxLength={2000}
        onFocus={() => onChange({ digerAcik: true, ...(multi ? {} : { etiketler: [] }) })}
        onChange={(e) => onChange({ diger: e.target.value, digerAcik: true })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && selection.diger.trim()) {
            e.preventDefault();
            onSend();
          }
          if (e.key === "Escape") ref.current?.blur();
        }}
        placeholder={t.diger}
        aria-label={t.diger}
        className="placeholder:text-muted-foreground text-foreground h-7 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
      />
    </label>
  );
}

/** Cevap bekleyen soru kartı. */
function PendingCard({
  oge: item,
  onAnswer,
  keys = true,
  variant = "sohbet",
}: {
  oge: QuestionItem;
  onAnswer: (answers: Record<string, string> | null) => void;
  /** Numara tuşları (sayfada tek kart varken); Toplantı sayfasında birden çok kart olduğu için kapalı. */
  keys?: boolean;
  /** gelen: Gündem gelen kutusunda dar sütun için sade soru metni, gölgesiz kart, belirgin önerilen. */
  variant?: "sohbet" | "gelen";
}) {
  const inbox = variant === "gelen";
  const questions = item.questions;
  const [step, setStep] = useState(0);
  const [selections, setSelections] = useState<JobSelection[]>(() => questions.map(emptySelection));
  // Aynı karede gelen iki tıklama birbirini ezmesin: son hâl ref'te tutulur.
  const currentRef = useRef(selections);
  const [sent, setSent] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  // Kart sohbet alanından uzun olamaz: soru ve alttaki düğmeler hep görünür, seçenekler kendi
  // içinde kayar (alçak pencere, çok seçenek).
  useLayoutEffect(() => {
    const card = cardRef.current;
    const field = card?.closest<HTMLElement>(".overflow-y-auto");
    if (!card || !field) return;
    // Alçak alanda (telefonda üst şeritler, klavye) sınır kaldırılır: kart sohbetle birlikte kayar,
    // yoksa uzun soruda seçenek listesi sıfıra iner ve alt düğmeler kırpılır.
    const set = () => {
      const h = field.clientHeight;
      if (h < MIN_CLAMP_FIELD) card.style.removeProperty("--kart-en-cok");
      else card.style.setProperty("--kart-en-cok", `${h - 24}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(field);
    return () => ro.disconnect();
  }, []);

  // Kart sohbet alanına sığmıyorsa sorunun başı görünsün (yoksa sohbet zaten en altta kalır).
  useEffect(() => {
    const card = cardRef.current;
    const field = card?.closest<HTMLElement>(".overflow-y-auto");
    if (!card || !field) return;
    const gap = 12;
    const upper = card.getBoundingClientRect().top - field.getBoundingClientRect().top;
    // Kartın başından sohbetin sonuna kadar olan kısım (kart + bekleme satırı) alana sığmıyorsa.
    const remaining = field.scrollHeight - (field.scrollTop + upper);
    if (remaining + gap > field.clientHeight) field.scrollTop += upper - gap;
  }, [step]);
  const question = questions[step]!;
  const selection = selections[step]!;
  const last = step === questions.length - 1;
  const answered = (i: number) => answerText(selections[i]!) !== "";
  const allAnswered = questions.every((_, i) => answered(i));

  const send = (list: JobSelection[]) => {
    if (sent) return;
    const answers: Record<string, string> = {};
    questions.forEach((s, i) => {
      const c = answerText(list[i]!);
      if (c) answers[s.question] = c;
    });
    if (Object.keys(answers).length < questions.length) return;
    setSent(true);
    onAnswer(answers);
  };

  const update = (i: number, p: (s: JobSelection) => Partial<JobSelection>) => {
    const newValue = currentRef.current.map((s, j) => (j === i ? { ...s, ...p(s) } : s));
    currentRef.current = newValue;
    setSelections(newValue);
    return newValue;
  };

  // İleri: sıradaki cevapsız soruya; yoksa (hepsi cevaplı) gönder.
  const advance = (list: JobSelection[]) => {
    const order = questions.findIndex((_, i) => i > step && !answerText(list[i]!));
    const before = questions.findIndex((_, i) => !answerText(list[i]!));
    if (order >= 0) setStep(order);
    else if (before >= 0) setStep(before);
    else send(list);
  };

  const select = (label: string) => {
    if (question.multi) {
      update(step, (s) => ({
        etiketler: s.etiketler.includes(label)
          ? s.etiketler.filter((e) => e !== label)
          : [...s.etiketler, label],
      }));
      return;
    }
    // Tek seçim: dokunuş cevaptır (Diğer kapanır), sıradaki soruya geçilir ya da gönderilir.
    const newValue = update(step, () => ({ etiketler: [label], digerAcik: false }));
    advance(newValue);
  };

  // Numara tuşları (1–4 seçenek, 5 Diğer): odak yazı alanındayken değil.
  useEffect(() => {
    if (!keys) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (sent || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) return;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1) return;
      if (n <= question.options.length) {
        e.preventDefault();
        select(question.options[n - 1]!.label);
      } else if (n === question.options.length + 1) {
        e.preventDefault();
        cardRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const primary = last || allAnswered ? t.gonder : t.forward;
  const primaryPassive = sent || (last || allAnswered ? !allAnswered : !answered(step));

  const skip = () => {
    setSent(true);
    onAnswer(null);
  };
  const navigation =
    "text-muted-foreground hover:text-foreground hover:bg-muted basilir inline-flex size-7 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      ref={cardRef}
      data-soru-karti={item.id}
      role="group"
      aria-label={question.question}
      data-gorunum={variant}
      className={cn(
        "sohbet-kok bg-card flex max-h-(--kart-en-cok) flex-col overflow-hidden border font-sans",
        inbox ? "rounded-xl" : "shadow-composer rounded-2xl",
        chatSerif.variable,
      )}
    >
      {/* Telefonda çok soruda gezinme satırı sorunun üstüne çıkar: soru metni tam genişlik alır. */}
      <div
        className={cn(
          "flex items-start gap-3 px-4 pt-4 pb-2",
          questions.length > 1 &&
            "mobil:flex-col-reverse mobil:items-stretch mobil:gap-0 mobil:pt-2",
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p
            data-soru-metni
            className={cn(
              "text-foreground text-pretty",
              inbox
                ? "text-[15px] leading-[22px] font-medium [overflow-wrap:anywhere]"
                : "font-(family-name:--s-serif) text-[18px] leading-[26px]",
            )}
          >
            {question.question}
          </p>
          {question.multi && (
            <p className="text-muted-foreground text-[13px] leading-5">{t.coklu}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 mobil:-mr-2 mobil:justify-end">
          {questions.length > 1 && (
            <>
              <button
                type="button"
                className={navigation}
                disabled={step === 0}
                onClick={() => setStep(step - 1)}
                aria-label={shellExtraText.previousQuestion}
              >
                <ChevronLeft className="size-4" aria-hidden />
              </button>
              <span
                className="text-muted-foreground min-w-9 text-center text-[13px] tabular-nums"
                aria-label={`${t.questionNo} ${step + 1} / ${questions.length}`}
              >
                {step + 1} / {questions.length}
              </span>
              <button
                type="button"
                className={navigation}
                disabled={last}
                onClick={() => setStep(step + 1)}
                aria-label={shellExtraText.nextQuestion}
              >
                <ChevronRight className="size-4" aria-hidden />
              </button>
            </>
          )}
          <button
            type="button"
            className={navigation}
            disabled={sent}
            onClick={skip}
            aria-label={t.skip}
            title={t.skip}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div
        role={question.multi ? "group" : "radiogroup"}
        aria-label={question.question}
        className="flex min-h-0 flex-col overflow-y-auto px-1"
      >
        {question.options.map((s, i) => {
          const { name: name, recommended: suggested } = optionName(s.label);
          return (
            <OptionLine
              key={s.label}
              no={i + 1}
              ad={name}
              aciklama={s.description}
              onerilen={suggested}
              coklu={question.multi}
              passive={sent}
              vurgu={inbox}
              selected={selection.etiketler.includes(s.label)}
              onSelect={() => select(s.label)}
            />
          );
        })}
        <OtherLine
          no={question.options.length + 1}
          secim={selection}
          coklu={question.multi}
          passive={sent}
          onChange={(p) => update(step, () => p)}
          onSend={() => advance(currentRef.current)}
        />
      </div>
      <div className="mt-1 flex items-center justify-end gap-2 border-t px-4 py-3">
        <button
          type="button"
          disabled={sent}
          onClick={skip}
          className="text-foreground hover:bg-muted basilir h-8 rounded-lg border px-3 text-[13px] font-medium disabled:opacity-50 mobil:h-10 mobil:px-4"
        >
          {t.skip}
        </button>
        {/* Tek soruda tek seçim dokunuşla gider; düğme Diğer ve çoklu seçim için. */}
        {(questions.length > 1 || question.multi || selection.digerAcik) && (
          <button
            type="button"
            disabled={primaryPassive}
            onClick={() =>
              last || allAnswered ? send(currentRef.current) : advance(currentRef.current)
            }
            className="bg-foreground text-background basilir h-8 rounded-lg px-4 text-[13px] font-medium hover:opacity-85 disabled:opacity-35 disabled:hover:opacity-35 mobil:h-10 mobil:px-5"
          >
            {sent ? t.sending : primary}
          </button>
        )}
      </div>
    </div>
  );
}

/** Cevaplanmış/atlanmış soru: geçmişte kompakt satır. */
function ClosedCard({ oge: item }: { oge: QuestionItem }) {
  return (
    <div
      data-soru-karti={item.id}
      data-durum={item.status}
      className="flex flex-col gap-2 font-sans text-[14px] leading-5"
    >
      {item.questions.map((s: ChatQuestion) => {
        const answer = item.answers?.[s.question];
        return (
          <div key={s.question} className="flex min-w-0 flex-col">
            <span className="text-muted-foreground text-pretty">{s.question}</span>
            {answer ? (
              <span className="text-foreground flex items-start gap-2 font-medium">
                <Check className="text-status-done mt-1 size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 break-words">
                  {answer
                    .split(", ")
                    .map((c) => optionName(c).name)
                    .join(", ")}
                </span>
              </span>
            ) : (
              <span className="text-muted-foreground">
                {item.status === "atlandi" ? t.skipped : t.unanswered}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function QuestionCard({
  oge: item,
  onAnswer,
  keys,
  variant,
}: {
  oge: QuestionItem;
  onAnswer: (answers: Record<string, string> | null) => void;
  keys?: boolean;
  variant?: "sohbet" | "gelen";
}) {
  return item.status === "bekliyor" ? (
    <PendingCard oge={item} onAnswer={onAnswer} keys={keys} variant={variant} />
  ) : (
    <ClosedCard oge={item} />
  );
}
