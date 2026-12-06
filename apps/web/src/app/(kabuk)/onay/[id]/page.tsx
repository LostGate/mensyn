// Onay kartı (PLAN 8, ekran 4): kısa özet, plan/diff önizlemesi, katlanabilir hafıza diff'i ve
// altta yapışık karar çubuğu.
import Link from "next/link";
import { notFound } from "next/navigation";
import { GraduationCap, ShieldAlert } from "lucide-react";
import type { PlanStep } from "@workspace/shared";
import { PageHeader } from "@/components/page-header";
import { ApprovalDecision } from "@/components/approval-decision";
import { DiffStat, UnifiedDiff, diffCounts } from "@/components/diff-view";
import { FileList } from "@/components/file-list";
import { Notice } from "@/components/notice";
import { RichInline, RichText } from "@/components/rich-text";
import {
  KindIcon,
  ProjectChip,
  StatusDot,
  StepMarker,
  TaskStatusBadge,
  ToneBadge,
} from "@/components/status";
import { Card, SectionTitle } from "@/components/ui/card";
import { Folded } from "@/components/ui/folded";
import { brief, relativeTime } from "@/lib/format";
import { sizeLabel, decisionLabel, texts, roleShortName } from "@/lib/strings";
import { listTaskFiles } from "@/lib/files";
import { getApproval } from "@/lib/queries";
import { isLegacySummary, stepTitle } from "@/lib/task-view";

export const dynamic = "force-dynamic";

interface DiffPreview {
  type: "diff";
  stat: string | null;
  files: string[];
  branch?: string | null;
  base?: string;
}
interface PlanPreview {
  type: "plan";
  steps: PlanStep[];
  learningOpportunity?: string | null;
  notes?: string | null;
}

function findPreview<T extends { type: string }>(previews: unknown[], type: T["type"]): T | null {
  return (
    (previews.find(
      (p): p is T => typeof p === "object" && p !== null && (p as { type?: string }).type === type,
    ) as T | undefined) ?? null
  );
}

export default async function ApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = getApproval(id);
  if (!item) notFound();
  const { task, project } = item;
  const decided = item.status !== "bekliyor";
  const plan = findPreview<PlanPreview>(item.previews, "plan");
  const diff = findPreview<DiffPreview>(item.previews, "diff");
  const action = item.requestedAction as {
    tool?: string;
    action?: string;
    input?: { command?: string; file_path?: string };
  } | null;
  const stepResults = task.progress?.stepResults ?? [];
  const isDelivery = item.kind === "teslim" || item.kind === "kritik";
  const guarded = findPreview<{ type: "korumali"; files: string[] }>(item.previews, "korumali");
  const staging = findPreview<{
    type: "deneme";
    ok: boolean;
    steps: { name: string; ok: boolean; durationMs: number; output: string }[];
  }>(item.previews, "deneme");
  const memory = item.memoryDiff ? diffCounts(item.memoryDiff) : null;
  const files = isDelivery ? listTaskFiles(task.id) : [];
  return (
    <>
      <PageHeader
        back={{ href: "/toplanti", label: texts.upper.toplanti }}
        eyebrow={<ProjectChip name={project.name} color={project.accentColor} />}
        title={texts.approvalType[item.kind]}
        right={<TaskStatusBadge status={task.status} />}
      />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pt-6 pb-8 mobil:gap-6 mobil:px-4 mobil:pt-4">
        <header className="flex flex-col gap-3">
          {/* Telefonda tür adı hemen üstteki sayfa başlığında; burada yinelenmez. */}
          <div className="flex items-center gap-2.5 mobil:hidden">
            <KindIcon kind={item.kind} />
            <span className="text-muted-foreground text-[13px] font-medium">
              {texts.approvalType[item.kind]}
            </span>
            <span className="text-subtle-foreground text-xs">·</span>
            <span className="text-subtle-foreground text-xs">{relativeTime(item.createdAt)}</span>
          </div>
          <h1 className="font-serif text-[24px] leading-8 font-medium">
            <Link href={`/gorev/${task.id}`} className="hover:underline">
              {task.title || task.requestText}
            </Link>
          </h1>
          {task.size && (
            <div className="text-muted-foreground text-[13px]">{sizeLabel[task.size]}</div>
          )}
        </header>

        {decided && (
          <Notice tone="idle">
            {texts.onay.alreadyDecided(decisionLabel[item.status] ?? item.status)}
            {item.decisionNote ? ` — ${item.decisionNote}` : ""}
          </Notice>
        )}

        {item.kind === "kritik" && guarded && (
          <Card className="border-status-error/40 flex flex-col gap-2 p-5">
            <div className="text-status-error flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert className="size-4" aria-hidden />
              {texts.onay.criticalTitle}
            </div>
            <p className="text-sm leading-relaxed">{texts.onay.criticalDescription}</p>
            <ul className="flex flex-col gap-1">
              {guarded.files.map((f) => (
                <li key={f} className="font-mono text-[13px]">
                  {f}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {files.length > 0 && (
          <section>
            <SectionTitle count={files.length}>{texts.onay.dosyalar}</SectionTitle>
            <FileList taskId={task.id} files={files} />
          </section>
        )}

        {item.kind === "sinir" && (
          <section>
            <SectionTitle>{texts.onay.requestedOperation}</SectionTitle>
            <Card className="flex flex-col gap-3 p-5">
              <p className="text-[16px] leading-relaxed">{texts.onay.limitDescription}</p>
              <div className="flex items-center gap-2">
                <ToneBadge tone="waiting">
                  {action?.action ?? item.summary.split("\n")[0]}
                </ToneBadge>
                {action?.tool && (
                  <span className="text-subtle-foreground text-xs">{action.tool}</span>
                )}
              </div>
              {(action?.input?.command ?? action?.input?.file_path) && (
                <pre className="rounded-input bg-muted overflow-x-auto px-4 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
                  {action?.input?.command ?? action?.input?.file_path}
                </pre>
              )}
            </Card>
          </section>
        )}

        {item.kind === "plan" && plan && (
          <section>
            <SectionTitle
              count={plan.steps.length}
              action={
                <span className="text-subtle-foreground text-xs">
                  {texts.onay.estimatedDuration(
                    plan.steps.reduce((sum, s) => sum + s.estimatedMinutes, 0),
                  )}
                </span>
              }
            >
              {texts.onay.plan}
            </SectionTitle>
            <Card className="flex flex-col gap-5 p-5">
              <ol className="relative flex flex-col gap-4">
                <span
                  className="bg-foreground/12 absolute top-3 bottom-3 left-[7px] w-px"
                  aria-hidden
                />
                {plan.steps.map((s) => (
                  <li key={s.step} className="relative flex gap-3.5">
                    <StepMarker state="pending" className="mt-1 ring-4 ring-card" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-baseline gap-3">
                        <span className="text-[14px] leading-snug font-medium">{stepTitle(s)}</span>
                        <span className="text-subtle-foreground ml-auto shrink-0 text-xs whitespace-nowrap">
                          {roleShortName[s.role]} · ~{s.estimatedMinutes} dk
                        </span>
                      </span>
                      <span className="text-muted-foreground text-sm leading-relaxed">
                        <RichInline text={s.description} />
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
              {plan.learningOpportunity && (
                <div className="bg-accent-purple/10 flex gap-3 rounded-xl px-4 py-3 text-sm">
                  <GraduationCap className="text-accent-purple size-4 shrink-0 translate-y-0.5" />
                  <span>
                    <span className="font-medium">{texts.onay.learningOpportunity}: </span>
                    <RichInline text={plan.learningOpportunity} />
                  </span>
                </div>
              )}
              {plan.notes && (
                <div className="text-muted-foreground flex flex-col gap-2 border-t pt-4 text-sm leading-relaxed">
                  <span className="text-foreground font-medium">{texts.onay.notlar}</span>
                  <RichText text={plan.notes} dropPrefix={texts.onay.notlar} />
                </div>
              )}
            </Card>
          </section>
        )}

        {isDelivery && (
          <>
            <section>
              <SectionTitle>{texts.onay.ozet}</SectionTitle>
              <Card className="p-5">
                {!isLegacySummary(task.resultSummary) ? (
                  <div className="text-[16px] leading-relaxed">
                    <RichText text={task.resultSummary!} />
                  </div>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {stepResults.map((r, i) => (
                      <li key={i} className="flex gap-3 text-[16px] leading-relaxed">
                        <span className="bg-status-done mt-2.5 size-1.5 shrink-0 rounded-full" />
                        <span>
                          <RichInline text={brief(r.summary)} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </section>
            <section>
              <SectionTitle>{texts.onay.changes}</SectionTitle>
              <Card className="p-5">
                <DiffStat stat={diff?.stat ?? null} files={diff?.files ?? []} />
              </Card>
            </section>
            {staging && (
              <section>
                <SectionTitle
                  action={
                    <ToneBadge tone={staging.ok ? "done" : "error"}>
                      {staging.ok ? texts.onay.attemptPassed : texts.onay.attemptFailed}
                    </ToneBadge>
                  }
                >
                  {texts.onay.attempt}
                </SectionTitle>
                <Card className="px-5 py-2">
                  <ul className="flex flex-col divide-y text-sm">
                    {staging.steps.map((st) => (
                      <li key={st.name} className="flex items-center gap-2.5 py-2">
                        <StatusDot tone={st.ok ? "done" : "error"} />
                        <span className="flex-1">{st.name}</span>
                        <span className="text-subtle-foreground text-xs tabular-nums">
                          {Math.max(1, Math.round(st.durationMs / 1000))} sn
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            )}
          </>
        )}

        <div className="flex flex-col gap-3 border-t pt-5">
          {item.kind !== "sinir" && (
            <Folded
              title={texts.onay.hafiza}
              meta={
                memory ? (
                  <span className="tabular-nums">
                    <span className="text-diff-add">+{memory.add}</span>{" "}
                    <span className="text-diff-del">−{memory.del}</span>
                  </span>
                ) : (
                  texts.onay.noMemory
                )
              }
            >
              {item.memoryDiff && <UnifiedDiff diff={item.memoryDiff} />}
            </Folded>
          )}

          {isDelivery && (
            <Folded title={texts.onay.details}>
              <Card className="flex flex-col gap-4 p-4 text-sm">
                <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5">
                  <dt className="text-muted-foreground">{texts.onay.dal}</dt>
                  <dd className="font-mono text-[13px]">{diff?.branch ?? task.branch ?? "—"}</dd>
                  <dt className="text-muted-foreground">{texts.onay.base}</dt>
                  <dd className="font-mono text-[13px]">{diff?.base ?? "main"}</dd>
                </dl>
                {stepResults.length > 0 && (
                  <div className="flex flex-col gap-3 border-t pt-4">
                    <h3 className="text-muted-foreground text-xs font-semibold">
                      {texts.onay.stepSummaries}
                    </h3>
                    {stepResults.map((r, i) => (
                      <p
                        key={i}
                        className="text-muted-foreground leading-relaxed whitespace-pre-line"
                      >
                        {r.summary}
                      </p>
                    ))}
                  </div>
                )}
              </Card>
            </Folded>
          )}
        </div>
      </div>
      {!decided && <ApprovalDecision id={item.id} kind={item.kind} />}
    </>
  );
}
