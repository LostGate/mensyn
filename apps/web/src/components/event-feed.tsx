// Teknik günlük (PLAN 8, ekran 3): ajanın eylemleri, zaman damgalı ve sade; katlı bölümde durur.
import {
  AlertTriangle,
  ArrowRightLeft,
  CircleDot,
  MessageSquare,
  ScrollText,
  Wrench,
} from "lucide-react";
import type { TaskEvent } from "@workspace/db";
import type { EventKind } from "@workspace/shared";
import { roleShortName } from "@/lib/strings";
import { local } from "@/lib/language";
import { cn } from "@/lib/utils";

const icon: Record<EventKind, typeof Wrench> = {
  durum: ArrowRightLeft,
  eylem: CircleDot,
  arac: Wrench,
  log: ScrollText,
  hata: AlertTriangle,
  not: MessageSquare,
};

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(local(), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function EventFeed({ events }: { events: TaskEvent[] }) {
  return (
    <ol className="flex flex-col divide-y">
      {events.map((e) => {
        const Icon = icon[e.kind];
        return (
          <li
            key={e.id}
            className={cn(
              "grid grid-cols-[4.5rem_1rem_1fr] items-start gap-3 py-2 text-[13px]",
              e.kind === "durum" && "font-medium",
            )}
          >
            <span className="text-subtle-foreground pt-px font-mono text-xs tabular-nums">
              {time(e.at)}
            </span>
            <Icon
              aria-hidden
              className={cn(
                "mt-0.5 size-3.5",
                e.kind === "hata"
                  ? "text-status-error"
                  : e.kind === "durum"
                    ? "text-status-running"
                    : "text-subtle-foreground",
              )}
            />
            <span
              title={e.message.length > 160 ? e.message.slice(0, 1000) : undefined}
              className={cn(
                "line-clamp-2 min-w-0 leading-snug break-words",
                e.kind === "hata" && "text-status-error",
                (e.kind === "arac" || e.kind === "log") && "text-muted-foreground",
              )}
            >
              {e.role && e.role !== "coordinator" && (
                <span className="text-subtle-foreground mr-1.5 text-xs font-medium">
                  {roleShortName[e.role]}
                </span>
              )}
              {e.message.length > 400 ? `${e.message.slice(0, 400)} …` : e.message}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
