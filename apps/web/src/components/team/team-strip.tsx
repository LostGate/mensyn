"use client";

// Telefonda ekip şeridi (2026-11-16): sohbetin üstünde tek satır; altı küçük yüz, durum renginde
// halka, kullanıcıyı bekleyenin üstünde nokta. Yüze dokununca alttan açılan sayfada iş başlığı, son
// adım ve bekliyorsa karttaki cevap düğmeleri; tam terminal ayrı sayfada (/ekip/terminal/<rol>).
import { ModelLabel } from "@/components/model-label";
import { ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useMeetingEvent } from "@/components/pending-stream";
import { AgentFace } from "@/components/face/agent-face";
import { STATUS, faceStatus } from "@/components/face/face-state";
import { pendingOfRole, type TeamPending } from "@/lib/team-pending";
import { terminalBadge } from "@/lib/terminal-badge";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { statusColor, waitingForUser } from "./status-color";
import { PendingWindow, visiblePending, CardPending, useCardAnswer } from "./card-pending";
import { useTeamActivity } from "./use-team-activity";
import type { MemberActivity } from "@/lib/workshop/status";
import { useLiveRoleLabels } from "@/components/first-setup";

interface LaneRole {
  id: string;
  label: string;
}

/** Telefonda terminal bağlantısı yok: açık terminal "bağlı" sayılır, rozet etkinlikten gelir. */
function badgeOf(u: MemberActivity | undefined) {
  return terminalBadge(u?.open ? "acik" : "kapali", u);
}

export function TeamStrip({
  roles: serverRoles,
  bekleyenler: pending,
}: {
  roles: LaneRole[];
  bekleyenler: TeamPending[];
}) {
  const roles = useLiveRoleLabels(serverRoles);
  const { members: members } = useTeamActivity(roles);
  const team = useMeetingEvent({ count: 0, items: [], team: pending }).team ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const [win, setWindow] = useState<TeamPending | null>(null);
  const role = roles.find((r) => r.id === selected);
  return (
    <>
      <nav
        aria-label={teamExtraText.ekip}
        data-ekip-seridi
        className="hidden shrink-0 gap-1 overflow-x-auto overscroll-x-contain border-b px-3 py-2 [scrollbar-width:none] mobil:flex [&::-webkit-scrollbar]:hidden"
      >
        {roles.map((r, i) => {
          const u = members[r.id];
          const badge = badgeOf(u);
          const waiting =
            !!visiblePending(pendingOfRole(team, r.id), badge.kind) || waitingForUser(badge.kind);
          const color = statusColor(badge.kind);
          return (
            <button
              key={r.id}
              type="button"
              data-serit-uye={r.id}
              data-serit-durum={badge.kind}
              aria-label={`${r.label}: ${waiting ? "sizi bekliyor" : badge.text}`}
              onClick={() => setSelected(r.id)}
              className="basilir flex min-w-14 flex-1 flex-col items-center gap-1 rounded-xl py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span className="relative">
                <span
                  className="block size-10 overflow-hidden rounded-full bg-terminal-bg ring-2 ring-offset-0"
                  style={
                    {
                      "--tw-ring-color":
                        badge.kind === "bosta" || badge.kind === "kapali" ? "transparent" : color,
                    } as React.CSSProperties
                  }
                >
                  <AgentFace durum={faceStatus(badge.kind, false)} sira={i} className="size-10" />
                </span>
                {waiting && (
                  <span
                    className="bg-status-waiting ring-background absolute -top-0.5 -right-0.5 size-3 rounded-full ring-2"
                    aria-hidden
                  />
                )}
              </span>
              <span className="max-w-full truncate text-[11px] leading-none font-medium text-foreground-soft">
                {r.label}
              </span>
            </button>
          );
        })}
      </nav>
      {role && (
        <MemberPage
          role={role}
          sira={roles.indexOf(role)}
          member={members[role.id]}
          pending={pendingOfRole(team, role.id)}
          onClose={() => setSelected(null)}
          onReply={(b) => setWindow(b)}
        />
      )}
      <PendingWindow
        b={win && team.some((b) => b.anahtar === win.anahtar) ? win : null}
        onClose={() => setWindow(null)}
      />
    </>
  );
}

/** Alttan açılan sayfa: bir çalışanın şimdiki hâli; kart diliyle (koyu terminal zemini). */
function MemberPage({
  role: role,
  sira: order,
  member,
  pending: rawPending,
  onClose,
  onReply,
}: {
  role: LaneRole;
  sira: number;
  member: MemberActivity | undefined;
  pending: TeamPending | undefined;
  onClose: () => void;
  onReply: (b: TeamPending) => void;
}) {
  const badge = badgeOf(member);
  const pending = visiblePending(rawPending, badge.kind);
  const waiting = !!pending || waitingForUser(badge.kind);
  const answer = useCardAnswer(waiting ? pending : undefined);
  const last = member?.steps?.at(-1);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <>
      <div className="animate-ortu fixed inset-0 z-40 bg-black/40" aria-hidden onClick={onClose} />
      <div
        role="dialog"
        aria-label={role.label}
        data-uye-sayfasi={role.id}
        className="animate-alt-sayfa fixed inset-x-0 bottom-0 z-50 flex flex-col gap-4 rounded-t-2xl bg-terminal-bg px-[max(1rem,env(safe-area-inset-left))] pt-2 pb-[calc(env(safe-area-inset-bottom)+1rem)] text-terminal-fg"
      >
        <span className="mx-auto h-1 w-10 rounded-full bg-white/20" aria-hidden />
        <div className="flex items-center gap-3">
          <AgentFace
            durum={faceStatus(badge.kind, false)}
            sira={order}
            className="size-12 shrink-0"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-[16px] font-semibold">{role.label}</span>
            <ModelLabel rol={role.id} className="text-terminal-muted" />
            <span className="text-[13px] font-medium" style={{ color: statusColor(badge.kind) }}>
              {badge.label || STATUS[badge.kind === "kapali" ? "bosta" : badge.kind].etiket}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={teamExtraText.kapat}
            className="basilir inline-flex size-11 items-center justify-center rounded-full text-terminal-soft hover:bg-white/[0.08]"
          >
            <X className="size-5" />
          </button>
        </div>
        {member?.task && (
          <p className="text-[14px] leading-snug text-terminal-soft [overflow-wrap:anywhere]">
            {member.task.title}
          </p>
        )}
        {waiting ? (
          <div className="flex justify-center">
            <CardPending
              text={
                badge.kind === "onay" ? teamExtraText.approvalWaiting : teamExtraText.cevapBekliyor
              }
              cevap={answer}
              onReply={() => pending && onReply(pending)}
            />
          </div>
        ) : (
          last && (
            <p
              data-son-adim
              className={cn(
                "truncate rounded-lg bg-white/[0.05] px-3 py-2 font-mono text-[13px] text-terminal-soft",
              )}
            >
              {last.tool ? `${last.tool}  ${last.text}` : last.text}
            </p>
          )
        )}
        <Link
          href={`/ekip/terminal/${role.id}`}
          className="basilir flex h-11 items-center justify-between rounded-xl bg-white/[0.06] px-4 text-[14px] font-medium hover:bg-white/[0.1]"
        >
          {teamExtraText.openTerminal}
          <ChevronRight className="size-4 text-terminal-muted" aria-hidden />
        </Link>
      </div>
    </>
  );
}
