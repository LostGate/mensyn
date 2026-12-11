"use client";

// Sohbet kartları. Geri alınamaz kararlar (onay, ret, iptal) yalnızca buradaki düğmelerle verilir;
// Koordinatör bu kartları gösterir ama kararı veremez.
// Görsel dil: beyaz, ince kenarlıklı kart, sınırlı genişlik, üstte tür simgesi + etiket + proje,
// altta tek birincil düğme ve sade ikincil eylemler (Claude Code izin kartı / Jules plan kartı kalıbı).
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, CircleAlert, X } from "lucide-react";
import { useState } from "react";
import type { ChatCard } from "@/lib/chat-types";
import { lazy } from "@/lib/language";
import { decisionLabel, texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { FileList } from "../file-list";
import { ChatMarkdown } from "./markdown";
import { dateTime } from "@/lib/format";
import { chatExtraText } from "@/lib/strings-extra";
import { KindIcon, ProjectChip, TaskStatusBadge, ToneBadge } from "../status";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

const t = lazy(() => texts.sohbet.kart);

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? t.hata);
  }
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t.hata);
    } finally {
      setBusy(false);
    }
  };
  return { busy, done, error, run };
}

function Shell({
  children,
  className,
  attention,
}: {
  children: React.ReactNode;
  className?: string;
  /** Direktör'ün kararını bekleyen kart: kenarlık biraz daha belirgin. */
  attention?: boolean;
}) {
  return (
    <div
      className={cn(
        "animate-fade-in shadow-card w-[min(100%,600px)] rounded-xl border bg-card text-[14px]",
        attention && "border-border-strong",
        className,
      )}
    >
      {children}
    </div>
  );
}

function Header({
  kind,
  label,
  card,
  right,
}: {
  kind: Parameters<typeof KindIcon>[0]["kind"];
  label: string;
  card: { projectName: string; projectColor: string };
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 px-4 pt-3.5">
      <KindIcon kind={kind} />
      <span className="text-[13px] font-medium">{label}</span>
      <span className="text-subtle-foreground text-xs">·</span>
      <ProjectChip name={card.projectName} color={card.projectColor} />
      {right && <span className="ml-auto">{right}</span>}
    </div>
  );
}

function Body({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("px-4 pt-3 pb-4", className)}>{children}</div>;
}

function Footer({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 px-4 pb-3.5">{children}</div>;
}

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-muted-foreground hover:text-foreground transition-soft ml-auto inline-flex h-8 items-center gap-1 text-[13px] font-medium transition-colors"
    >
      {children}
      <ArrowUpRight className="size-3.5" aria-hidden />
    </Link>
  );
}

function TaskCard({ card }: { card: Extract<ChatCard, { tur: "gorev" }> }) {
  return (
    <Link
      href={`/gorev/${card.taskId}`}
      className="animate-fade-in shadow-card hover:border-border-strong transition-soft flex w-[min(100%,600px)] items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors"
    >
      <span className="min-w-0 flex-1">
        <ProjectChip name={card.projectName} color={card.projectColor} />
        <span className="mt-0.5 block truncate text-[14px] font-medium">{card.title}</span>
      </span>
      <TaskStatusBadge status={card.status} />
      <ArrowUpRight className="text-subtle-foreground size-4 shrink-0" aria-hidden />
    </Link>
  );
}

function ApprovalCard({ card }: { card: Extract<ChatCard, { tur: "onay" }> }) {
  const { busy, done, error, run } = useAction();
  const [confirmReject, setConfirmReject] = useState(false);
  const pending = card.status === "bekliyor" && !done;
  const isLimit = card.kind === "sinir";
  const isCritical = card.kind === "kritik";
  const decide = (decision: "onaylandi" | "reddedildi") =>
    run(() => post(`/api/approvals/${card.approvalId}`, { decision }));

  return (
    <Shell attention={pending}>
      <Header kind={card.kind} label={texts.approvalType[card.kind]} card={card} />
      <Body>
        <p className="leading-snug font-medium">{card.title}</p>
        {card.line && (
          <p className="text-muted-foreground mt-1 line-clamp-3 text-sm leading-relaxed">
            {card.line}
          </p>
        )}
        {card.files.length > 0 && (
          <div className="mt-3">
            <FileList taskId={card.taskId} files={card.files} compact />
          </div>
        )}
        {isCritical && pending && (
          <p className="text-status-error mt-3 flex items-center gap-1.5 text-[13px]">
            <CircleAlert className="size-4" aria-hidden />
            {t.criticalWarning}
          </p>
        )}
      </Body>
      <Footer>
        {pending ? (
          <>
            {!isCritical && !confirmReject && (
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() => void decide("onaylandi")}
              >
                <Check aria-hidden />
                {isLimit ? t.allow : t.onayla}
              </Button>
            )}
            {confirmReject ? (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy}
                  onClick={() => void decide("reddedildi")}
                >
                  {t.reddet}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmReject(false)}
                >
                  {texts.onay.giveUp}
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmReject(true)}
              >
                <X aria-hidden />
                {t.reddet}
              </Button>
            )}
            <CardLink href={`/onay/${card.approvalId}`}>{t.review}</CardLink>
          </>
        ) : (
          <>
            <ToneBadge tone={card.status === "reddedildi" || card.reverted ? "idle" : "done"}>
              {card.reverted
                ? t.undone
                : done
                  ? t.saved
                  : card.auto
                    ? t.otomatik
                    : (decisionLabel[card.status] ?? card.status)}
            </ToneBadge>
            {(card.kind === "teslim" || card.kind === "kritik") &&
              card.status === "onaylandi" &&
              card.taskStatus === "kapandi" &&
              !card.reverted && <RevertButton taskId={card.taskId} />}
            <CardLink href={`/gorev/${card.taskId}`}>{t.gorev}</CardLink>
          </>
        )}
      </Footer>
      {error && <p className="text-status-error px-4 pb-3 text-xs">{error}</p>}
    </Shell>
  );
}

/** Birleştirilmiş işi geri alma: iki adımlı teyit, sonra `geri_al` komutu. */
function RevertButton({ taskId }: { taskId: string }) {
  const { busy, done, error, run } = useAction();
  const [confirm, setConfirm] = useState(false);
  if (done) return <ToneBadge tone="idle">{t.undoSent}</ToneBadge>;
  if (!confirm) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
        {t.undo}
      </Button>
    );
  }
  return (
    <span className="bg-muted/60 mt-1 flex basis-full flex-col gap-2.5 rounded-xl px-3.5 py-3">
      <span className="text-muted-foreground text-[13px] leading-relaxed">{t.undoQuestion}</span>
      <span className="flex gap-2">
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => post(`/api/tasks/${taskId}/command`, { kind: "geri_al" }))}
        >
          {t.undo}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(false)}>
          {texts.onay.giveUp}
        </Button>
      </span>
      {error && <span className="text-status-error text-xs">{error}</span>}
    </span>
  );
}

function QuestionCard({ card }: { card: Extract<ChatCard, { tur: "soru" }> }) {
  const { busy, done, error, run } = useAction();
  const [answer, setAnswer] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const send = (value: string) => {
    if (!value.trim()) return;
    void run(async () => {
      await post(`/api/questions/${card.questionId}`, { answer: value.trim() });
      setSent(value.trim());
    });
  };

  if (card.answered || done) {
    return (
      <Shell>
        <Header kind="soru" label={texts.sections.sorular} card={card} />
        <Body className="pb-3.5">
          <p className="text-muted-foreground text-sm leading-relaxed">{card.question}</p>
          <p className="mt-2 flex items-center gap-2 text-sm">
            <Check className="text-status-done size-4 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{t.answered(card.answer ?? sent ?? "")}</span>
          </p>
        </Body>
      </Shell>
    );
  }
  return (
    <Shell attention>
      <Header
        kind="soru"
        label={texts.sections.sorular}
        card={card}
        right={card.urgent ? <ToneBadge tone="waiting">{texts.soru.urgent}</ToneBadge> : undefined}
      />
      <Body className="pb-3.5">
        <Link
          href={`/gorev/${card.taskId}`}
          className="text-muted-foreground hover:text-foreground block truncate text-xs"
        >
          {card.title}
        </Link>
        <p className="mt-1.5 leading-relaxed whitespace-pre-line">{card.question}</p>
        {card.options.length > 0 && (
          <div className="mt-3 flex flex-col gap-1.5">
            {card.options.map((o) => (
              <button
                key={o}
                type="button"
                disabled={busy}
                onClick={() => send(o)}
                className="hover:bg-muted hover:border-border-strong transition-soft w-full rounded-lg border px-3.5 py-2 text-left text-sm transition-colors disabled:opacity-50"
              >
                {o}
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 flex items-end gap-2">
          <Textarea
            rows={1}
            value={answer}
            disabled={busy}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(answer);
              }
            }}
            placeholder={texts.soru.answerPlaceholder}
            className="min-h-9 py-2 text-sm"
          />
          <Button
            variant="primary"
            size="md"
            onClick={() => send(answer)}
            disabled={busy || !answer.trim()}
          >
            {texts.soru.gonder}
          </Button>
        </div>
        {error && <p className="text-status-error mt-2 text-xs">{error}</p>}
      </Body>
    </Shell>
  );
}

function CancelCard({ card }: { card: Extract<ChatCard, { tur: "iptal_onayi" }> }) {
  const { busy, done, error, run } = useAction();
  if (card.status === "iptal" || card.status === "kapandi") {
    return (
      <Shell>
        <Header kind="gorev" label={t.gorev} card={card} />
        <Body className="flex items-center gap-2 pb-3.5 text-sm">
          <span className="min-w-0 flex-1 truncate">{card.title}</span>
          <TaskStatusBadge status={card.status} />
        </Body>
      </Shell>
    );
  }
  return (
    <Shell attention>
      <Header kind="gorev" label={texts.intervention.cancel} card={card} />
      <Body>
        <p className="font-medium">{card.title}</p>
        <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{t.cancelQuestion}</p>
      </Body>
      <Footer>
        {done ? (
          <ToneBadge tone="idle">{t.cancelSent}</ToneBadge>
        ) : (
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(() => post(`/api/tasks/${card.taskId}/command`, { kind: "iptal" }))
            }
          >
            {t.cancel}
          </Button>
        )}
        <CardLink href={`/gorev/${card.taskId}`}>{t.gorev}</CardLink>
      </Footer>
      {error && <p className="text-status-error px-4 pb-3 text-xs">{error}</p>}
    </Shell>
  );
}

function FilesCard({ card }: { card: Extract<ChatCard, { tur: "dosyalar" }> }) {
  return (
    <Shell>
      <Header kind="teslim" label={t.dosyalar} card={card} />
      <Body className="pb-3.5">
        <Link
          href={`/gorev/${card.taskId}`}
          className="mb-3 block truncate font-medium hover:underline"
        >
          {card.title}
        </Link>
        <FileList taskId={card.taskId} files={card.files} compact />
      </Body>
    </Shell>
  );
}

function MeetingCard({ card }: { card: Extract<ChatCard, { tur: "toplanti" }> }) {
  return (
    <Shell>
      <div className="flex items-center gap-2.5 px-4 pt-3.5">
        <CalendarDays className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <span className="text-[13px] font-medium">
          {chatExtraText.toplanti[card.kind] ?? card.kind}
        </span>
        <span className="text-subtle-foreground ml-auto text-xs">{dateTime(card.at)}</span>
      </div>
      <Body className="text-[16px] leading-[1.6]">
        <ChatMarkdown text={card.rapor} />
      </Body>
    </Shell>
  );
}

function PermissionCard({ card }: { card: Extract<ChatCard, { tur: "izin" }> }) {
  const { busy, done, error, run } = useAction();
  const [choice, setChoice] = useState<"izin" | "ret" | null>(null);
  const decided = card.durum !== "bekliyor" || done;
  const label = done && choice ? t.permissionStatus[choice] : t.permissionStatus[card.durum];
  const decide = (decision: "izin" | "ret") => {
    setChoice(decision);
    void run(() => post("/api/chat/permission", { id: card.id, decision }));
  };
  return (
    <Shell attention={!decided}>
      <div className="flex items-center gap-2.5 px-4 pt-3.5">
        <CircleAlert className="text-status-waiting size-4 shrink-0" aria-hidden />
        <span className="text-[13px] font-medium">{t.permissionTitle}</span>
      </div>
      <Body>
        <p className="font-medium">{card.eylem}</p>
        <p className="text-muted-foreground mt-1 font-mono text-[13px] leading-relaxed break-all">
          {card.ayrinti}
        </p>
      </Body>
      <Footer>
        {decided ? (
          <ToneBadge tone={(choice ?? card.durum) === "izin" ? "done" : "idle"}>{label}</ToneBadge>
        ) : (
          <>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => decide("izin")}>
              <Check aria-hidden />
              {t.allow}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => decide("ret")}>
              <X aria-hidden />
              {t.reddet}
            </Button>
          </>
        )}
      </Footer>
      {error && <p className="text-status-error px-4 pb-3 text-xs">{error}</p>}
    </Shell>
  );
}

function CommandLine({ card }: { card: Extract<ChatCard, { tur: "komut" }> }) {
  return (
    <Link
      href={`/gorev/${card.taskId}`}
      className="text-muted-foreground hover:text-foreground flex items-center gap-2 text-[13px]"
    >
      <Check className="text-status-done size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0">{t.komut(card.komut)}</span>
      <span className="text-subtle-foreground min-w-0 truncate">· {card.title}</span>
    </Link>
  );
}

export function ChatCardView({ card }: { card: ChatCard }) {
  switch (card.tur) {
    case "gorev":
      return <TaskCard card={card} />;
    case "onay":
      return <ApprovalCard card={card} />;
    case "soru":
      return <QuestionCard card={card} />;
    case "iptal_onayi":
      return <CancelCard card={card} />;
    case "komut":
      return <CommandLine card={card} />;
    case "dosyalar":
      return <FilesCard card={card} />;
    case "izin":
      return <PermissionCard card={card} />;
    case "toplanti":
      return <MeetingCard card={card} />;
  }
}
