"use client";
// Telefonda ekip terminali: üstte üye çipleri (onay bekleyen sarı noktalı), ortada tek terminal
// (yalnız bu bağlanır), altta dokunmatik tuş çubuğu (Evet / Hayır / oklar / Enter / klavye).
import { useLiveRoleLabels } from "@/components/first-setup";
import { ModelLabel } from "@/components/model-label";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Keyboard } from "lucide-react";
import type { MemberActivity } from "@/lib/workshop/status";
import { mobileTerminalAddress, KEYS } from "@/lib/mobile-terminal";
import { terminalBadge } from "@/lib/terminal-badge";
import { statusColor } from "./status-color";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import type { PaneState } from "./terminal-pane";

const TerminalPane = dynamic(() => import("./terminal-pane").then((m) => m.TerminalPane), {
  ssr: false,
});

const ACTIVITY_MS = 3000;
const STALE_MS = 30_000;

export function MobileTerminal({
  roles: serverRoles,
  role: role,
  port,
}: {
  roles: { id: string; label: string }[];
  role: string;
  port: number;
}) {
  const roles = useLiveRoleLabels(serverRoles);
  const [state, setState] = useState<PaneState>("baglaniyor");
  const [members, setMembers] = useState<Record<string, MemberActivity | undefined>>({});
  const [focus, setFocus] = useState(0);
  const send = useRef<(d: string) => void>(() => {});
  const restart = useRef<() => void>(() => {});

  // Çiplerdeki "onay bekliyor" noktası ve başlık rozeti için ekip etkinliği (terminal bağlamaz).
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/queue", { cache: "no-store" });
        if (!res.ok) return;
        const { team } = (await res.json()) as {
          team: { updated: string; members: Record<string, MemberActivity> } | null;
        };
        const fresh = team !== null && Date.now() - Date.parse(team.updated) < STALE_MS;
        if (alive) setMembers(fresh ? team!.members : {});
      } catch {
        // sonraki yoklamada
      }
    };
    void load();
    const timer = setInterval(load, ACTIVITY_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const selected = roles.find((r) => r.id === role);
  const badge = terminalBadge(state, members[role]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-mobil-terminal={role}>
      <nav
        aria-label={teamExtraText.teamTerminals}
        className="flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {roles.map((r) => {
          const pending = members[r.id]?.action?.kind;
          const approval = pending === "onay" || pending === "cevap";
          const active = r.id === role;
          return (
            <Link
              key={r.id}
              href={mobileTerminalAddress(r.id)}
              replace
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap [-webkit-tap-highlight-color:transparent]",
                active
                  ? "bg-foreground text-background border-foreground"
                  : "text-muted-foreground bg-background",
              )}
            >
              {approval && (
                <i
                  className="bg-terminal-onay size-2 shrink-0 rounded-full"
                  aria-label={
                    pending === "cevap"
                      ? teamExtraText.answerWaitingSmall
                      : teamExtraText.approvalWaitingSmall
                  }
                />
              )}
              {r.label}
            </Link>
          );
        })}
      </nav>

      <section className="bg-terminal-bg mx-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] [background-image:var(--terminal-ust-isik)]">
        <header className="text-terminal-soft flex shrink-0 items-center gap-2 px-4 pt-3 pb-1.5 text-[12px]">
          <span className="text-terminal-fg font-medium whitespace-nowrap">
            {selected?.label ?? role}
          </span>
          <ModelLabel rol={role} className="text-terminal-muted" />
          <span
            data-rozet={badge.kind}
            className="ml-auto truncate rounded-full bg-white/[0.05] px-2.5 py-[3px] text-[11px] font-medium"
            style={{ color: statusColor(badge.kind) }}
          >
            {badge.text}
          </span>
          <button
            type="button"
            className="text-terminal-muted min-h-8 rounded px-2 text-[11px]"
            onClick={() => {
              if (confirm(teamExtraText.newConversationMobile(selected?.label ?? role)))
                restart.current();
            }}
          >
            {teamExtraText.yeni}
          </button>
        </header>
        <div className="min-h-0 flex-1">
          <TerminalPane
            key={role}
            role={role}
            port={port}
            buyuk
            focusSignal={focus}
            onState={setState}
            onRestartRef={(fn) => {
              restart.current = fn;
            }}
            onSendRef={(fn) => {
              send.current = fn;
            }}
          />
        </div>
      </section>

      <div className="flex shrink-0 gap-1.5 overflow-x-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {KEYS.map((t) => (
          <button
            key={t.ad}
            type="button"
            aria-label={t.etiket}
            // Dokununca klavye kapanmasın / odak kaymasın.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => send.current(t.veri)}
            className={cn(
              "h-11 min-w-12 shrink-0 rounded-xl border px-3.5 text-[14px] font-medium select-none [-webkit-tap-highlight-color:transparent] active:opacity-70",
              t.emphasis === "evet" && "bg-foreground text-background border-foreground",
              t.emphasis === "hayir" && "text-foreground",
              !t.emphasis && "text-muted-foreground",
            )}
          >
            {t.ad}
          </button>
        ))}
        <button
          type="button"
          aria-label={teamExtraText.openKeyboard}
          onClick={() => setFocus((n) => n + 1)}
          className="text-muted-foreground ml-auto flex h-11 min-w-12 shrink-0 items-center justify-center rounded-xl border px-3 [-webkit-tap-highlight-color:transparent]"
        >
          <Keyboard className="size-5" />
        </button>
      </div>
    </div>
  );
}
