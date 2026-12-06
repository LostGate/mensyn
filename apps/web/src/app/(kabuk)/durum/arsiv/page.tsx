// Görev arşivi (eski Durum ekranı): bekleyen kararlar, sorular, süren ve biten görevler.
import { CoordinatorClosed } from "@/components/coordinator-off";
import { PageHeader } from "@/components/page-header";
import { LiveUpdates } from "@/components/live-updates";
import { Notice } from "@/components/notice";
import { QuestionCard } from "@/components/question-card";
import { ApprovalRow, CompletedRow, TaskRow } from "@/components/rows";
import { Empty, Group, SectionTitle } from "@/components/ui/card";
import { relativeTime } from "@/lib/format";
import { queueText, texts } from "@/lib/strings";
import {
  coordinatorIsDown,
  findProject,
  getOverview,
  visibleUpdateStatus,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function StatusArchive({
  searchParams,
}: {
  searchParams: Promise<{ proje?: string }>;
}) {
  const { proje: project } = await searchParams;
  const active = findProject(project);
  const overview = getOverview(active?.id);
  const down = coordinatorIsDown();
  const update = visibleUpdateStatus();
  const updateFailed = update !== null && ["geri_alindi", "basarisiz"].includes(update.status);

  return (
    <>
      <PageHeader
        title={active ? active.name : queueText.archiveTitle}
        back={{ href: "/toplanti", label: texts.upper.toplanti }}
      />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-9 px-6 pt-6 pb-24">
        {down && <CoordinatorClosed />}
        {update && (
          <Notice
            tone={updateFailed ? "error" : "idle"}
            detail={updateFailed ? update.message : undefined}
          >
            {update.status === "basarili"
              ? texts.update.successful(update.commit ?? "")
              : update.status === "geri_alindi"
                ? texts.update.undone
                : update.status === "basarisiz"
                  ? texts.update.failed
                  : texts.update.suruyor}
          </Notice>
        )}

        <section>
          <SectionTitle count={overview.approvals.length}>{texts.sections.onaylar}</SectionTitle>
          {overview.approvals.length === 0 ? (
            <Empty>{texts.sections.emptyApproval}</Empty>
          ) : (
            <Group>
              {overview.approvals.map((a) => (
                <ApprovalRow key={a.id} item={a} />
              ))}
            </Group>
          )}
        </section>

        {overview.questions.length > 0 && (
          <section>
            <SectionTitle count={overview.questions.length}>
              {texts.sections.sorular}
            </SectionTitle>
            <div className="flex flex-col gap-3">
              {overview.questions.map((q) => (
                <QuestionCard
                  key={q.id}
                  id={q.id}
                  question={q.question}
                  options={q.options}
                  urgent={q.urgent}
                  taskId={q.taskId}
                  taskTitle={q.task.title || q.task.requestText.slice(0, 80)}
                  projectName={q.project.name}
                  projectColor={q.project.accentColor}
                  when={relativeTime(q.createdAt)}
                />
              ))}
            </div>
          </section>
        )}

        <section>
          <SectionTitle count={overview.inProgress.length}>
            {texts.sections.continuing}
          </SectionTitle>
          {overview.inProgress.length === 0 ? (
            <Empty>{texts.sections.emptyContinue}</Empty>
          ) : (
            <Group>
              {overview.inProgress.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </Group>
          )}
        </section>

        <section>
          <SectionTitle count={overview.completed.length}>
            {texts.sections.completed}
          </SectionTitle>
          {overview.completed.length === 0 ? (
            <Empty>{texts.sections.emptyComplete}</Empty>
          ) : (
            <Group>
              {overview.completed.map((t) => (
                <CompletedRow key={t.id} task={t} />
              ))}
            </Group>
          )}
        </section>
      </div>
      <LiveUpdates />
    </>
  );
}
