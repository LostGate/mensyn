// Durum sayfası satırları (Linear kalıbı): sol işaret, başlık, proje çipi, sağda meta; kutu içinde ince ayırıcılar.
import { paddingCropping } from "@/lib/motion";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ApprovalItem, TaskItem } from "@/lib/queries";
import { brief, clockTime, relativeTime } from "@/lib/format";
import { sizeLabel, fastPathExitText, decisionLabel, texts } from "@/lib/strings";
import { shellExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import {
  FastPathBadge,
  KindIcon,
  ProjectChip,
  StepMarker,
  TaskStatusBadge,
  ToneBadge,
} from "./status";

const rowClass =
  "group hover:bg-muted/50 transition-soft flex items-center gap-3.5 px-4 py-3 transition-colors";

export function ApprovalRow({ item }: { item: ApprovalItem }) {
  const lines = item.summary.split("\n").filter(Boolean);
  const planSteps = item.task.plan ?? [];
  const firstLine =
    item.kind === "sinir"
      ? (lines[0] ?? "")
      : item.kind === "plan" && planSteps.length > 0
        ? texts.onay.planSummary(
            planSteps.length,
            planSteps.reduce((sum, s) => sum + s.estimatedMinutes, 0),
          )
        : brief((lines[1] ?? "").replace(/^•\s*/, ""), 140);
  return (
    <Link href={`/onay/${item.id}`} className={rowClass}>
      <KindIcon kind={item.kind} className="size-8 rounded-[10px]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[14px] font-medium">
            {item.task.title || item.task.requestText}
          </span>
        </span>
        <span className="text-muted-foreground mt-0.5 flex items-center gap-2 text-[13px]">
          <span className="shrink-0">{texts.approvalType[item.kind]}</span>
          <span className="text-subtle-foreground">·</span>
          <ProjectChip
            name={item.project.name}
            color={item.project.accentColor}
            className="shrink-0"
          />
          {firstLine && (
            <>
              <span className="text-subtle-foreground">·</span>
              <span className="truncate">{firstLine.replace(/^•\s*/, "")}</span>
            </>
          )}
        </span>
      </span>
      <span className="text-subtle-foreground shrink-0 text-xs whitespace-nowrap tabular-nums">
        {relativeTime(item.createdAt)}
      </span>
      <ChevronRight
        className="text-subtle-foreground group-hover:text-foreground size-4 shrink-0 transition-colors"
        aria-hidden
      />
    </Link>
  );
}

function quotaResume(task: TaskItem): string | null {
  if (task.status !== "kota_bekliyor" || !task.error) return null;
  try {
    const wait = (JSON.parse(task.error) as { quotaWait?: { waitUntil?: string } }).quotaWait;
    return wait?.waitUntil ? clockTime(wait.waitUntil) : null;
  } catch {
    return null;
  }
}

function markerOf(task: TaskItem): Parameters<typeof StepMarker>[0]["state"] {
  if (task.status === "engellendi") return "error";
  if (["plan_onayi", "karar", "duraklatildi", "kota_bekliyor"].includes(task.status))
    return "waiting";
  if (["yurutme", "kalite_kontrol", "teslim", "netlestirme", "planlama"].includes(task.status))
    return "active";
  return "pending";
}

export function TaskRow({ task }: { task: TaskItem }) {
  const total = task.plan?.length ?? 0;
  const done = task.progress?.completedSteps.length ?? 0;
  const showProgress = total > 0 && ["yurutme", "kalite_kontrol", "teslim"].includes(task.status);
  const resume = quotaResume(task);
  const detail =
    task.status === "engellendi"
      ? task.error?.split("\n")[0]
      : resume
        ? shellExtraText.devam(resume)
        : task.currentStep;

  return (
    <Link href={`/gorev/${task.id}`} className={rowClass}>
      <StepMarker state={markerOf(task)} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
            {task.title || task.requestText}
          </span>
          {task.fastPath && <FastPathBadge />}
          {!task.fastPath && task.fastPathExitReason && (
            <span
              className="text-subtle-foreground shrink-0 text-xs"
              title={fastPathExitText(task.fastPathExitReason)}
            >
              {texts.gorev.fastPathOutput}
            </span>
          )}
        </span>
        <span className="text-muted-foreground flex min-w-0 items-center gap-2 text-[13px]">
          <ProjectChip
            name={task.project.name}
            color={task.project.accentColor}
            className="shrink-0"
          />
          {task.size && (
            <>
              <span className="text-subtle-foreground">·</span>
              <span>{sizeLabel[task.size]}</span>
            </>
          )}
          {showProgress && (
            <>
              <span className="text-subtle-foreground">·</span>
              <span className="tabular-nums">{texts.gorev.step(done, total)}</span>
            </>
          )}
          {task.pendingQuestions > 0 && (
            <ToneBadge tone="waiting">
              {texts.sections.sorular} {task.pendingQuestions}
            </ToneBadge>
          )}
          {detail && (
            <>
              <span className="text-subtle-foreground">·</span>
              <span
                className={cn(
                  "min-w-0 truncate",
                  task.status === "engellendi" ? "text-status-error" : undefined,
                )}
              >
                {detail}
              </span>
            </>
          )}
        </span>
        {showProgress && (
          <span className="bg-muted mt-1.5 block h-1 w-full max-w-64 overflow-hidden rounded-full">
            <span
              className="bg-status-running transition-soft block h-full transition-[clip-path]"
              style={{ clipPath: paddingCropping(Math.max(4, Math.round((done / total) * 100))) }}
            />
          </span>
        )}
      </span>
      <TaskStatusBadge status={task.status} />
      <span className="text-subtle-foreground w-24 shrink-0 text-right text-xs whitespace-nowrap tabular-nums">
        {relativeTime(task.updatedAt)}
      </span>
    </Link>
  );
}

export function CompletedRow({ task }: { task: TaskItem & { outcome: string | null } }) {
  const failed = task.status === "iptal" || task.outcome === "reddedildi";
  return (
    <Link href={`/gorev/${task.id}`} className={cn(rowClass, "py-2.5")}>
      <StepMarker state={failed ? "pending" : "done"} />
      <span className="min-w-0 flex-1 truncate text-sm">{task.title || task.requestText}</span>
      {task.fastPath && <FastPathBadge />}
      <ProjectChip name={task.project.name} color={task.project.accentColor} className="shrink-0" />
      <span className="text-muted-foreground w-24 shrink-0 text-right text-xs">
        {task.status === "iptal"
          ? shellExtraText.iptal
          : (decisionLabel[task.outcome ?? "onaylandi"] ?? shellExtraText.completed)}
      </span>
      <span className="text-subtle-foreground w-24 shrink-0 text-right text-xs whitespace-nowrap tabular-nums">
        {relativeTime(task.completedAt)}
      </span>
    </Link>
  );
}
