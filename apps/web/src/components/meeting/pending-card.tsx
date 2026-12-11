"use client";

// Toplantı sayfasında tek bekleyen: üstte kim · proje · ne zamandan beri, altta türüne göre gövde.
//  - izin: terminaldeki istem (başlık, komut/dosya) ve ekrandaki seçenekler; seçenek terminale gider
//  - anket: soru kartı (koordinatör sohbetindeki kartla aynı bileşen)
//  - soru: düz metin soru (kırpılmış, açılır) + cevap kutusu
//  - koordinatör izni, onay kartı
// Gönderilince kart "gönderildi" durumuna geçer; bekleyen kalkınca akış kartı listeden düşürür.
import type { ChatItem, ChatQuestion } from "@workspace/shared";
import type { TeamSurveyQuestion } from "@workspace/db";
import { ArrowUpRight, Check, ListChecks, MessageSquareText, ShieldQuestion } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import type { MeetingPending } from "@workspace/db";
import { QuestionCard } from "@/components/coordinator/question-card";
import { ApprovalDecision } from "@/components/approvals/decision";
import { meetingAddress } from "@/lib/page-urls";
import { RichText } from "@/components/rich-text";
import { ProjectChip } from "@/components/status";
import { local } from "@/lib/language";
import { meetingTexts } from "@/lib/strings";
import { selectionFromAnswer } from "@/lib/meeting-survey";
import { cn } from "@/lib/utils";

const t = meetingTexts;

export type ProjectInfo = { name: string; color: string | null };

type Status =
  { kind: "bos" } | { kind: "gidiyor" } | { kind: "gitti" } | { kind: "hata"; mesaj: string };

async function answer(body: object): Promise<void> {
  const res = await fetch("/api/meeting/answer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const b = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(b?.error ?? t.hata);
  }
}

function useSubmission() {
  const [status, setStatus] = useState<Status>({ kind: "bos" });
  const send = async (body: object) => {
    if (status.kind === "gidiyor" || status.kind === "gitti") return;
    setStatus({ kind: "gidiyor" });
    try {
      await answer(body);
      setStatus({ kind: "gitti" });
    } catch (e) {
      setStatus({ kind: "hata", mesaj: e instanceof Error ? e.message : t.hata });
    }
  };
  return {
    status: status,
    gonder: send,
    busy: status.kind === "gidiyor" || status.kind === "gitti",
  };
}

const button =
  "basilir inline-flex h-8 items-center justify-center gap-2 rounded-lg px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45 mobil:h-10 mobil:px-4";
const primary = cn(button, "bg-foreground text-background hover:opacity-85");
const secondary = cn(button, "border bg-card text-foreground hover:bg-muted");
const silent = cn(button, "text-muted-foreground hover:bg-muted hover:text-foreground");

function StatusLine({ status: status }: { status: Status }) {
  if (status.kind === "hata")
    return (
      <p role="alert" className="text-status-error text-[13px]">
        {status.mesaj}
      </p>
    );
  if (status.kind === "gitti")
    return (
      <p role="status" className="text-muted-foreground text-[13px]">
        {t.sent}
      </p>
    );
  return null;
}

function GoToTerminal({ rol: role }: { rol: string }) {
  return (
    <Link href={`/ekip/terminal/${role}`} className={silent}>
      {t.goToTerminal}
      <ArrowUpRight className="size-3.5" aria-hidden />
    </Link>
  );
}

/** İzin seçeneğinin Türkçe etiketi: "Yes" → İzin ver, "Yes, and …" → kalıcı izin, "No…" → Reddet. */
export function permissionLabel(text: string): {
  label: string;
  kind: "evet" | "hep" | "hayir" | "diger";
} {
  const m = text.trim();
  if (/^yes$/i.test(m)) return { label: t.allow, kind: "evet" };
  if (/switch to auto mode/i.test(m)) return { label: t.allowAuto, kind: "hep" };
  if (/^yes, allow all edits/i.test(m)) return { label: t.allowSession, kind: "hep" };
  if (/^yes, and (always allow|don.t ask again)/i.test(m))
    return { label: t.allowAlways, kind: "hep" };
  if (/^yes\b/i.test(m)) return { label: m, kind: "hep" };
  if (/^no\b/i.test(m)) return { label: t.reddet, kind: "hayir" };
  return { label: m, kind: "diger" };
}

/** Gündem gelen kutusunda gövde satırın altında açılır: kart çerçevesi ve başlık satırda zaten var. */
const Embedded = createContext(false);

function Shell({
  icon: Icon,
  title: title,
  children,
}: {
  icon: typeof ShieldQuestion;
  title: string;
  children: React.ReactNode;
}) {
  if (useContext(Embedded)) return <div className="flex flex-col gap-3">{children}</div>;
  return (
    <div className="bg-card shadow-composer flex flex-col gap-3 rounded-2xl border p-4 mobil:p-3">
      <div className="flex min-h-7 items-start gap-3">
        <span className="bg-brand/12 text-brand inline-flex size-7 shrink-0 items-center justify-center rounded-lg">
          <Icon className="size-4" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 pt-1 text-[14px] leading-5 font-medium text-pretty [overflow-wrap:anywhere]">
          {title}
        </p>
      </div>
      {children}
    </div>
  );
}

function PermissionBody({ b }: { b: Extract<MeetingPending, { kind: "izin" }> }) {
  const { status: status, gonder: send, busy } = useSubmission();
  const prompt = b.istem;
  const options = prompt?.options ?? [];
  const no = options.find((s) => permissionLabel(s.text).kind === "hayir");
  return (
    <Shell icon={ShieldQuestion} title={b.summary}>
      {prompt ? (
        <pre className="bg-code-bg text-foreground-soft max-h-64 overflow-auto rounded-lg border border-[var(--code-border)] px-3 py-2 font-mono text-[13px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {[prompt.title, ...prompt.body].join("\n")}
        </pre>
      ) : (
        <p className="text-muted-foreground text-[13px]">{t.promptReading}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {options
          .filter((s) => s !== no)
          .map((s) => {
            const { label: label, kind: type } = permissionLabel(s.text);
            return (
              <button
                key={s.no}
                type="button"
                disabled={busy}
                title={s.text}
                data-izin-secenek={s.no}
                onClick={() =>
                  void send({ kind: "izin", role: b.role, time: b.time, choice: s.no })
                }
                className={type === "evet" ? primary : secondary}
              >
                {label}
              </button>
            );
          })}
        <button
          type="button"
          disabled={busy}
          data-izin-secenek="ret"
          onClick={() =>
            void send({ kind: "izin", role: b.role, time: b.time, choice: no?.no ?? "ret" })
          }
          className={silent}
        >
          {t.reddet}
        </button>
        <span className="ml-auto">
          <GoToTerminal rol={b.role} />
        </span>
      </div>
      <StatusLine status={status} />
    </Shell>
  );
}

const SHORT_LINE = 7;

function QuestionBody({ b }: { b: Extract<MeetingPending, { kind: "soru" }> }) {
  const { status: status, gonder: send, busy } = useSubmission();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const long = (b.text?.split("\n").length ?? 0) > SHORT_LINE || (b.text?.length ?? 0) > 600;
  const submit = () => {
    if (text.trim()) void send({ kind: "soru", role: b.role, time: b.time, text });
  };
  return (
    <Shell icon={MessageSquareText} title={b.summary}>
      {b.text && (
        <div className="relative">
          <div
            className={cn(
              "text-foreground-soft text-[14px] leading-[1.55] [overflow-wrap:anywhere]",
              long && !open && "max-h-[9.5rem] overflow-hidden",
            )}
          >
            <RichText text={b.text} />
          </div>
          {long && !open && (
            <div className="from-card pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t" />
          )}
          {long && (
            <button
              type="button"
              onClick={() => setOpen((a) => !a)}
              className="text-link basilir mt-1 text-[13px] font-medium"
            >
              {open ? t.shorten : t.showAll}
            </button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          disabled={busy}
          rows={2}
          placeholder={t.yourAnswer}
          aria-label={t.yourAnswer}
          className="bg-input border-border-input placeholder:text-muted-foreground focus-visible:border-ring min-h-16 w-full resize-y rounded-[var(--radius-input)] border px-3 py-2 text-[14px] leading-5 outline-none disabled:opacity-60"
        />
        <div className="flex items-center gap-2">
          <GoToTerminal rol={b.role} />
          <button
            type="button"
            disabled={busy || !text.trim()}
            onClick={submit}
            className={cn(primary, "ml-auto")}
          >
            {status.kind === "gidiyor" ? t.sending : t.gonder}
          </button>
        </div>
      </div>
      <StatusLine status={status} />
    </Shell>
  );
}

/** Kuyruktaki anket sorusu (eski adlı) → sohbet sorusu. */
const questionOf = (q: TeamSurveyQuestion): ChatQuestion => ({
  question: q.question,
  title: q.title,
  multi: q.multi,
  options: q.options.map((x) => ({ label: x.label, description: x.description })),
});

function SurveyBody({
  b,
}: {
  b: Extract<MeetingPending, { kind: "anket" | "koordinator-anket" }>;
}) {
  const { status: status, gonder: send } = useSubmission();
  const embedded = useContext(Embedded);
  const item: Extract<ChatItem, { kind: "soru" }> = {
    id: b.anahtar,
    at: b.time,
    kind: "soru",
    text: b.summary,
    questions: b.kind === "anket" ? b.questions.map(questionOf) : b.questions,
    status: "bekliyor",
  };
  const onAnswer = (answers: Record<string, string> | null) => {
    if (b.kind === "koordinator-anket")
      void send({ kind: b.kind, project: b.project, itemId: b.ogeId, answers });
    else
      void send({
        kind: "anket",
        role: b.role,
        time: b.time,
        answers: answers
          ? b.questions.map((s) => selectionFromAnswer(s, answers[s.question] ?? ""))
          : null,
      });
  };
  return (
    <div className="flex flex-col gap-2">
      {/* Hata olursa kart yeniden kurulsun (soru kartı gönderilince kendini kilitler). */}
      <QuestionCard
        key={status.kind === "hata" ? `${b.anahtar}:h` : b.anahtar}
        oge={item}
        onAnswer={onAnswer}
        keys={false}
        variant={embedded ? "gelen" : "sohbet"}
      />
      {b.kind === "anket" && (
        <div className="flex justify-end">
          <GoToTerminal rol={b.role} />
        </div>
      )}
      <StatusLine status={status} />
    </div>
  );
}

/**
 * Terminalde açık soru kartı (ekrandan): o anki soru, koordinatör sohbetindeki kartla aynı bileşenle.
 * Çok sorulu kartta cevap verilince terminal sıradaki soruya geçer, akış onu buraya getirir; sonda
 * gözden geçirme adımı ("Cevapları gönder").
 */
function ScreenSurveyBody({ b }: { b: Extract<MeetingPending, { kind: "ekran-anket" }> }) {
  const { status: status, gonder: send, busy } = useSubmission();
  const embedded = useContext(Embedded);
  const card = b.kart;
  const s = card.question;
  const submit = (answer: object) =>
    void send({
      kind: "ekran-anket",
      role: b.role,
      time: b.time,
      question: s?.text ?? null,
      answer,
    });
  const tabs = card.tabs.length > 1 && (
    <ol className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px]">
      {card.tabs.map((k, i) => (
        <li key={`${k.title}:${i}`} className="flex items-center gap-1">
          {k.answered ? (
            <Check className="text-status-done size-3" aria-hidden />
          ) : (
            <span className="bg-border-strong size-1.5 rounded-full" aria-hidden />
          )}
          <span className={cn(k.answered ? "text-foreground-soft" : "text-muted-foreground")}>
            {k.title}
          </span>
        </li>
      ))}
    </ol>
  );
  if (!s)
    return (
      <div className="flex flex-col gap-2">
        {tabs}
        <Shell icon={ListChecks} title={t.review}>
          {card.review?.warning && (
            <p className="text-status-waiting text-[13px]">{card.review.warning}</p>
          )}
          <ul className="flex flex-col gap-2">
            {card.review?.lines.map((l) => (
              <li key={l} className="flex items-start gap-2 text-[14px] leading-5">
                <Check className="text-status-done h-5 w-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 [overflow-wrap:anywhere]">{l}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => submit({ action: "gonder" })}
              className={primary}
            >
              {t.sendAnswers}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => submit({ action: "atla" })}
              className={silent}
            >
              {t.skip}
            </button>
            <span className="ml-auto">
              <GoToTerminal rol={b.role} />
            </span>
          </div>
          <StatusLine status={status} />
        </Shell>
      </div>
    );
  const survey: ChatQuestion = {
    question: s.text,
    title: s.title,
    multi: s.multi,
    options: s.options.map((x) => ({ label: x.label, description: x.description })),
  };
  const item: Extract<ChatItem, { kind: "soru" }> = {
    id: b.anahtar,
    at: b.time,
    kind: "soru",
    text: s.text,
    questions: [survey],
    status: "bekliyor",
  };
  const onAnswer = (answers: Record<string, string> | null) => {
    if (!answers) return submit({ action: "atla" });
    const c = selectionFromAnswer(
      { question: s.text, title: s.title, multi: s.multi, options: s.options },
      answers[s.text] ?? "",
    );
    submit({
      action: "sec",
      secim: c.selected.map((i) => s.options[i]!.no),
      ...(c.other ? { diger: c.other } : {}),
    });
  };
  return (
    <div className="flex flex-col gap-2">
      {tabs}
      <QuestionCard
        key={`${b.anahtar}:${s.text}:${status.kind === "hata" ? "h" : ""}`}
        oge={item}
        onAnswer={onAnswer}
        keys={false}
        variant={embedded ? "gelen" : "sohbet"}
      />
      <div className="flex justify-end">
        <GoToTerminal rol={b.role} />
      </div>
      <StatusLine status={status} />
    </div>
  );
}

function CoordinatorPermission({
  b,
}: {
  b: Extract<MeetingPending, { kind: "koordinator-izin" }>;
}) {
  const { status: status, gonder: send, busy } = useSubmission();
  const decision = (permission: boolean) =>
    void send({
      kind: "koordinator-izin",
      project: b.project,
      permissionId: b.izinId,
      allow: permission,
    });
  return (
    <Shell icon={ShieldQuestion} title={b.summary}>
      {b.detail && (
        <pre className="bg-code-bg text-foreground-soft max-h-64 overflow-auto rounded-lg border border-[var(--code-border)] px-3 py-2 font-mono text-[13px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {b.detail}
        </pre>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => decision(true)} className={primary}>
          {t.allow}
        </button>
        <button type="button" disabled={busy} onClick={() => decision(false)} className={silent}>
          {t.reddet}
        </button>
      </div>
      <StatusLine status={status} />
    </Shell>
  );
}

function ApprovalCardBody({ b }: { b: Extract<MeetingPending, { kind: "onay-karti" }> }) {
  return (
    <Shell icon={ListChecks} title={`#${b.no} ${b.summary}`}>
      {b.description && (
        <p className="text-foreground-soft text-[14px] leading-[1.55] text-pretty">
          {b.description}
        </p>
      )}
      <ApprovalDecision id={b.kartId} eylem={b.action} />
      <div className="flex justify-end">
        <Link
          href={meetingAddress({ kart: b.no })}
          scroll={false}
          className={cn(silent, "mobil:h-11")}
        >
          {t.ayrinti}
          <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </Shell>
  );
}

/** Cevaplama gövdesi kartsız (Gündem gelen kutusunun seçili satırı); akışlar kartla aynı. */
export function PendingBody({ b }: { b: MeetingPending }) {
  return (
    <Embedded.Provider value={true}>
      {b.kind === "izin" ? (
        <PermissionBody b={b} />
      ) : b.kind === "soru" ? (
        <QuestionBody b={b} />
      ) : b.kind === "anket" || b.kind === "koordinator-anket" ? (
        <SurveyBody b={b} />
      ) : b.kind === "ekran-anket" ? (
        <ScreenSurveyBody b={b} />
      ) : b.kind === "koordinator-izin" ? (
        <CoordinatorPermission b={b} />
      ) : (
        <ApprovalCardBody b={b} />
      )}
    </Embedded.Provider>
  );
}

export function waitingDuration(time: string, now: number): string {
  return t.bekleme(Math.max(0, now - Date.parse(time)));
}

export function PendingCard({
  b,
  project: project,
  now,
}: {
  b: MeetingPending;
  project: ProjectInfo | undefined;
  now: number;
}) {
  return (
    <article
      data-bekleyen={b.anahtar}
      data-bekleyen-tur={b.kind}
      aria-label={`${b.sender.name}: ${b.summary}`}
      className="animate-kademe flex flex-col gap-2"
    >
      <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px]">
        <span className="text-foreground font-medium">{b.sender.name}</span>
        <span>{t.tur[b.kind]}</span>
        {project && (
          <ProjectChip
            name={project.name}
            color={project.color ?? "blue"}
            className="max-w-[40%]"
          />
        )}
        <time
          dateTime={b.time}
          className="text-muted-foreground ml-auto shrink-0 tabular-nums"
          title={new Date(b.time).toLocaleString(local())}
        >
          {waitingDuration(b.time, now)}
        </time>
      </div>
      {b.kind === "izin" ? (
        <PermissionBody b={b} />
      ) : b.kind === "soru" ? (
        <QuestionBody b={b} />
      ) : b.kind === "anket" || b.kind === "koordinator-anket" ? (
        <SurveyBody b={b} />
      ) : b.kind === "ekran-anket" ? (
        <ScreenSurveyBody b={b} />
      ) : b.kind === "koordinator-izin" ? (
        <CoordinatorPermission b={b} />
      ) : (
        <ApprovalCardBody b={b} />
      )}
    </article>
  );
}
