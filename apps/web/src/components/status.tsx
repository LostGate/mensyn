// Durum ve proje renkleri: renk yalnızca anlam taşıdığında kullanılır (PLAN 8).
import { Check, ClipboardList, PackageCheck, ShieldAlert, Sparkles, Zap } from "lucide-react";
import type { ApprovalKind, RoleState, TaskStatus } from "@workspace/shared";
import { cn } from "@/lib/utils";
import { statusLabel, texts } from "@/lib/strings";
import { Badge } from "./ui/badge";

export type Tone = "running" | "waiting" | "error" | "done" | "idle";

export function toneOfTask(status: TaskStatus): Tone {
  switch (status) {
    case "netlestirme":
    case "planlama":
    case "yurutme":
    case "kalite_kontrol":
    case "teslim":
      return "running";
    case "plan_onayi":
    case "karar":
    case "duraklatildi":
    case "kota_bekliyor":
      return "waiting";
    case "engellendi":
      return "error";
    case "kapandi":
      return "done";
    default:
      return "idle";
  }
}

export function toneOfRole(state: RoleState): Tone {
  return state === "calisiyor" ? "running" : state === "bekliyor" ? "waiting" : "idle";
}

const dotClass: Record<Tone, string> = {
  running: "bg-status-running",
  waiting: "bg-status-waiting",
  error: "bg-status-error",
  done: "bg-status-done",
  idle: "bg-status-idle",
};

const badgeClass: Record<Tone, string> = {
  // Renkli zemin üstünde yazı kontrastı ≥4,5:1 olsun diye yazı tonu gövde rengine doğru kaydırılır.
  running:
    "bg-status-running/10 text-[color-mix(in_oklch,var(--status-running)_72%,var(--foreground))]",
  waiting:
    "bg-status-waiting/15 text-[color-mix(in_oklch,var(--status-waiting)_65%,var(--foreground))]",
  error: "bg-status-error/10 text-status-error",
  done: "bg-status-done/10 text-[color-mix(in_oklch,var(--status-done)_72%,var(--foreground))]",
  idle: "bg-muted text-muted-foreground",
};

export const approvalKindIcon: Record<ApprovalKind, typeof ClipboardList> = {
  plan: ClipboardList,
  teslim: PackageCheck,
  sinir: ShieldAlert,
  kritik: Sparkles,
};

export function StatusDot({
  tone,
  pulse,
  hollow,
  className,
}: {
  tone: Tone;
  pulse?: boolean;
  hollow?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex size-2 shrink-0", className)} aria-hidden>
      {pulse && (
        <span
          className={cn("absolute inset-0 animate-ping rounded-full opacity-40", dotClass[tone])}
        />
      )}
      <span
        className={cn(
          "relative inline-flex size-2 rounded-full",
          hollow ? "border-status-idle border bg-transparent" : dotClass[tone],
        )}
      />
    </span>
  );
}

/**
 * Zaman çizelgesi / adım işareti (Things 3 ve AI Elements kalıbı):
 * bitti = dolu daire + tik, sürüyor = nabızlı mavi halka, bekliyor = boş halka, hata = kırmızı.
 */
export function StepMarker({
  state,
  className,
}: {
  state: "done" | "active" | "pending" | "error" | "waiting";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative flex size-4 shrink-0 items-center justify-center rounded-full",
        state === "done" && "bg-status-done text-white",
        state === "active" && "border-status-running border-2",
        state === "waiting" && "border-status-waiting border-2",
        state === "pending" && "border-status-idle border-2",
        state === "error" && "bg-status-error text-white",
        className,
      )}
      aria-hidden
    >
      {state === "active" && (
        <span className="bg-status-running absolute inset-0 animate-ping rounded-full opacity-30" />
      )}
      {state === "done" && <Check className="size-2.5" strokeWidth={3} />}
      {state === "error" && <span className="h-0.5 w-2 rounded-full bg-white" />}
      {(state === "active" || state === "waiting") && (
        <span
          className={cn(
            "size-1.5 rounded-full",
            state === "active" ? "bg-status-running" : "bg-status-waiting",
          )}
        />
      )}
    </span>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const tone = toneOfTask(status);
  return (
    <Badge className={badgeClass[tone]}>
      <StatusDot tone={tone} pulse={tone === "running"} />
      {statusLabel[status]}
    </Badge>
  );
}

/** Hızlı yoldan geçen görevin rozeti; renk taşımaz, simgeyle ayrışır. */
export function FastPathBadge({ className }: { className?: string }) {
  return (
    <Badge
      className={cn("bg-muted text-muted-foreground shrink-0", className)}
      title={texts.gorev.fastPathDescription}
    >
      <Zap className="size-3" aria-hidden />
      {texts.gorev.fastPath}
    </Badge>
  );
}

export function ToneBadge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <Badge className={badgeClass[tone]}>{children}</Badge>;
}

const accentBg: Record<string, string> = {
  blue: "bg-accent-blue",
  amber: "bg-accent-amber",
  green: "bg-accent-green",
  purple: "bg-accent-purple",
  pink: "bg-accent-pink",
  teal: "bg-accent-teal",
};

export const ACCENT_COLORS = Object.keys(accentBg);

export function accentClass(color: string): string {
  if (color === "neutral") return "bg-subtle-foreground"; // Genel teslimler (projesiz)
  return accentBg[color] ?? accentBg.blue!;
}

export function ProjectChip({
  name,
  color,
  className,
}: {
  name: string;
  color: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "text-muted-foreground inline-flex min-w-0 items-center gap-2 text-xs font-medium",
        className,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", accentClass(color))} aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Onay türü simgesi: küçük yuvarlatılmış kare içinde (kart ve satır başlıkları). */
export function KindIcon({
  kind,
  className,
}: {
  kind: ApprovalKind | "soru" | "gorev";
  className?: string;
}) {
  const Icon = kind === "soru" || kind === "gorev" ? null : approvalKindIcon[kind];
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg",
        kind === "sinir" || kind === "kritik"
          ? "bg-status-waiting/15 text-[color-mix(in_oklch,var(--status-waiting)_65%,var(--foreground))]"
          : "bg-muted text-muted-foreground",
        className,
      )}
      aria-hidden
    >
      {Icon ? <Icon className="size-4" /> : <span className="text-sm font-semibold">?</span>}
    </span>
  );
}
