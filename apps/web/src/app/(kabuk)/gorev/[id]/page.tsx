// Görev ayrıntısı (PLAN 8, ekran 3), sade düzen: önce Direktör'e gereken (durum, özet, dosyalar,
// bekleyen soru/onay), sonra plan ve zaman çizelgesi. Teknik günlük ve git bilgisi katlıdır.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EventFeed } from "@/components/event-feed";
import { FileList } from "@/components/file-list";
import { LiveUpdates } from "@/components/live-updates";
import { QuestionCard } from "@/components/question-card";
import { SizeControl } from "@/components/size-control";
import { RichText } from "@/components/rich-text";
import {
  FastPathBadge,
  ProjectChip,
  StatusDot,
  StepMarker,
  TaskStatusBadge,
} from "@/components/status";
import { TaskControls } from "@/components/task-controls";
import { Card, Group, SectionTitle } from "@/components/ui/card";
import { Folded } from "@/components/ui/folded";
import { clockTime, dateTime, relativeTime } from "@/lib/format";
import { fastPathExitText, decisionLabel, texts, roleShortName } from "@/lib/strings";
import { listTaskFiles } from "@/lib/files";
import { getTaskDetail } from "@/lib/queries";
import {
  dedupeMilestones,
  isLegacySummary,
  isMilestone,
  milestoneText,
  stepTitle,
} from "@/lib/task-view";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** "Neler oldu" listesinde gösterilen son kilometre taşı sayısı. */
const MILESTONE_LIMIT = 12;

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = getTaskDetail(id);
  if (!detail) notFound();
  const {
    task,
    project,
    events,
    questions,
    approvals,
    workers,
    pendingCommand,
    lastRejectedCommand,
  } = detail;

  const completed = task.progress?.completedSteps ?? [];
  const running = ["yurutme", "kalite_kontrol"].includes(task.status);
  const currentStep = task.plan?.find((s) => !completed.includes(s.step))?.step;
  const liveStep = workers.find((w) => w.currentStep)?.currentStep;
  const plan = task.plan ?? [];
  const milestones = dedupeMilestones(events.filter(isMilestone), plan)
    .slice(-MILESTONE_LIMIT)
    .reverse();
  const technical = events.filter((e) => e.kind !== "log");
  const pendingQuestions = questions.filter((q) => q.status === "bekliyor");
  const pendingApprovals = approvals.filter((a) => a.status === "bekliyor");
  const decided = approvals.filter((a) => a.status !== "bekliyor");
  const files = listTaskFiles(task.id);
  const stepResults = task.progress?.stepResults ?? [];
  const summary = isLegacySummary(task.resultSummary) ? null : task.resultSummary;
  return (
    <>
      <PageHeader
        back={{ href: "/toplanti", label: texts.upper.toplanti }}
        eyebrow={<ProjectChip name={project.name} color={project.accentColor} />}
        title={texts.gorev.baslik}
        right={<TaskStatusBadge status={task.status} />}
      />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-9 px-6 pt-6 pb-24 mobil:gap-6 mobil:px-4 mobil:pt-4">
        <header className="flex flex-col gap-4">
          <h1 className="font-serif text-[24px] leading-8 font-medium">
            {task.title || task.requestText}
          </h1>
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            {task.fastPath && <FastPathBadge />}
            {task.size && (
              <SizeControl
                taskId={task.id}
                size={task.size}
                reason={task.sizeReason}
                status={task.status}
                resumeStatus={task.resumeStatus}
                commandPending={pendingCommand !== null}
              />
            )}
            {task.size && <span className="text-subtle-foreground">·</span>}
            <span>{relativeTime(task.createdAt)}</span>
            {!task.fastPath && task.fastPathExitReason && (
              <>
                <span className="text-subtle-foreground">·</span>
                <span>
                  {texts.gorev.fastPathOutput}: {fastPathExitText(task.fastPathExitReason)}
                </span>
              </>
            )}
            {liveStep && running && (
              <>
                <span className="text-subtle-foreground">·</span>
                <span className="text-shimmer font-medium">{liveStep}</span>
              </>
            )}
          </div>
          <TaskControls
            taskId={task.id}
            status={task.status}
            pending={pendingCommand}
            lastRejected={
              lastRejectedCommand ? texts.intervention.reddedildi(lastRejectedCommand) : null
            }
          />
        </header>

        {task.status === "engellendi" && task.error && (
          <Card className="border-status-error/30 text-status-error p-4 text-sm whitespace-pre-line">
            {task.error}
          </Card>
        )}

        {pendingApprovals.map((a) => (
          <Link
            key={a.id}
            href={`/onay/${a.id}`}
            className="rounded-card border-status-waiting/50 hover:bg-muted/50 transition-soft flex items-center gap-3 border px-4 py-3.5 text-sm font-medium transition-colors"
          >
            <StatusDot tone="waiting" pulse />
            {texts.approvalType[a.kind]} — {texts.gorev.goToApproval}
            <ChevronRight className="text-subtle-foreground ml-auto size-4" aria-hidden />
          </Link>
        ))}

        {pendingQuestions.map((q) => (
          <QuestionCard
            key={q.id}
            id={q.id}
            question={q.question}
            options={q.options}
            urgent={q.urgent}
            taskId={task.id}
            taskTitle={task.title || ""}
            projectName={project.name}
            projectColor={project.accentColor}
            when={relativeTime(q.createdAt)}
          />
        ))}

        {(summary || files.length > 0) && (
          <section>
            <SectionTitle>{texts.gorev.ozet}</SectionTitle>
            <Card className="flex flex-col gap-4 p-5 text-[16px] leading-relaxed">
              {summary && <RichText text={summary} />}
              {files.length > 0 && <FileList taskId={task.id} files={files} />}
            </Card>
          </section>
        )}

        {plan.length > 0 && (
          <section>
            <SectionTitle count={plan.length}>{texts.gorev.plan}</SectionTitle>
            <Group>
              {plan.map((s) => {
                const done = completed.includes(s.step);
                const active = running && s.step === currentStep;
                return (
                  <details key={s.step} className="group/step">
                    <summary className="hover:bg-muted/50 transition-soft flex items-center gap-3.5 px-4 py-3 transition-colors">
                      <StepMarker state={done ? "done" : active ? "active" : "pending"} />
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[14px]",
                          !done && !active && "text-muted-foreground",
                          active && "font-medium",
                        )}
                      >
                        {stepTitle(s)}
                      </span>
                      <span className="text-subtle-foreground shrink-0 text-xs tabular-nums">
                        {roleShortName[s.role]} · ~{s.estimatedMinutes} dk
                      </span>
                      <ChevronRight
                        className="text-subtle-foreground size-4 shrink-0 transition-transform duration-(--sure-orta) group-open/step:rotate-90"
                        aria-hidden
                      />
                    </summary>
                    <p className="text-muted-foreground px-4 pb-3.5 pl-[3.1rem] text-sm leading-relaxed">
                      {s.description}
                    </p>
                  </details>
                );
              })}
            </Group>
          </section>
        )}

        <section>
          <SectionTitle>{texts.gorev.whatHappened}</SectionTitle>
          {milestones.length === 0 ? (
            <p className="text-subtle-foreground px-1 text-sm">{texts.gorev.flowEmpty}</p>
          ) : (
            <ol className="relative flex flex-col gap-0 pl-1">
              <span
                className="bg-foreground/12 absolute top-2 bottom-2 left-[calc(0.25rem+7px)] w-px"
                aria-hidden
              />
              {milestones.map((e, i) => (
                <li key={e.id} className="relative flex items-start gap-3.5 py-1.5">
                  <StepMarker
                    state={
                      e.kind === "hata"
                        ? "error"
                        : i === 0 && running
                          ? "active"
                          : i === 0 && task.status !== "kapandi"
                            ? "waiting"
                            : "done"
                    }
                    className="mt-0.5 ring-4 ring-background"
                  />
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-sm leading-snug",
                      e.kind === "durum" ? "font-medium" : "text-muted-foreground",
                      e.kind === "hata" && "text-status-error",
                    )}
                  >
                    {milestoneText(e, plan)}
                  </span>
                  <span className="text-subtle-foreground shrink-0 text-xs tabular-nums">
                    {clockTime(e.at)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <div className="flex flex-col gap-3 border-t pt-5">
          <Folded title={texts.gorev.talep}>
            <Card className="text-muted-foreground p-4 text-sm leading-relaxed whitespace-pre-line">
              {task.requestText}
            </Card>
          </Folded>

          {stepResults.length > 0 && (
            <Folded title={texts.onay.teamSummaries} count={stepResults.length}>
              <Card className="flex flex-col gap-4 p-4 text-sm leading-relaxed">
                {stepResults.map((r, i) => (
                  <p key={i} className="text-muted-foreground whitespace-pre-line">
                    {r.summary}
                  </p>
                ))}
              </Card>
            </Folded>
          )}

          <Folded title={texts.gorev.technicalLog} count={technical.length}>
            <Card className="px-4 py-2">
              <EventFeed events={technical.slice(-300).reverse()} />
            </Card>
          </Folded>

          <Folded title={texts.gorev.details}>
            <Card className="p-4">
              <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">{texts.gorev.dal}</dt>
                <dd className="font-mono text-[13px] break-all">{task.branch ?? "—"}</dd>
                <dt className="text-muted-foreground">{texts.gorev.workingCopy}</dt>
                <dd className="font-mono text-[13px] break-all">{task.worktreePath ?? "—"}</dd>
                <dt className="text-muted-foreground">{texts.gorev.kimlik}</dt>
                <dd className="font-mono text-[13px]">{task.id}</dd>
                <dt className="text-muted-foreground">{texts.gorev.attempt}</dt>
                <dd>{task.progress?.qaRound ?? 0}</dd>
                <dt className="text-muted-foreground">{texts.gorev.creation}</dt>
                <dd>{dateTime(task.createdAt)}</dd>
                <dt className="text-muted-foreground">{texts.gorev.update}</dt>
                <dd>{dateTime(task.updatedAt)}</dd>
                {decided.length > 0 && (
                  <>
                    <dt className="text-muted-foreground">{texts.gorev.onaylar}</dt>
                    <dd className="flex flex-col gap-1">
                      {decided.map((a) => (
                        <Link key={a.id} href={`/onay/${a.id}`} className="hover:underline">
                          {texts.approvalType[a.kind]}: {decisionLabel[a.status]}
                          {a.decisionNote ? ` — ${a.decisionNote}` : ""}
                        </Link>
                      ))}
                    </dd>
                  </>
                )}
              </dl>
            </Card>
          </Folded>
        </div>
      </div>
      <LiveUpdates />
    </>
  );
}
