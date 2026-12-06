"use client";
// Programlar adımı: seçimlere göre gereken programlar, kurulu mu (sürümüyle) gerçekten algılanır.
// Eksikse "Kur" (kullanıcının tıklamasıyla winget; ilerleme ve hata yerinde), ya da "Şimdilik geç".
import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import {
  Box,
  Check,
  CircleAlert,
  Cpu,
  Film,
  Globe,
  Info,
  Loader2,
  Network,
  RotateCw,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import { paddingCropping } from "@/lib/motion";
import type { FlowAction, FlowState } from "@/lib/onboarding/flow";
import {
  programInfo,
  programsForGoals,
  type InstallJob,
  type ProgramId,
  type ProgramStatus,
} from "@/lib/onboarding/programs";
import { StepHead } from "./panels";
import type { OnboardingStrings } from "./strings";

const ICONS: Record<ProgramId, LucideIcon> = {
  python: Terminal,
  ffmpeg: Film,
  blender: Box,
  kicad: Cpu,
  edge: Globe,
  tailscale: Network,
};

const POLL_MS = 500;

export interface ProgramsState {
  statuses: Partial<Record<ProgramId, ProgramStatus>>;
  jobs: Partial<Record<ProgramId, InstallJob>>;
  dryRun: boolean;
  checking: boolean;
  recheck: () => void;
  install: (id: ProgramId) => void;
}

/** Program durumları: adım açılınca (ya da amaçlar değişince) bir kez algılanır; kurulum yoklanır. */
export function usePrograms(goals: readonly string[], active: boolean): ProgramsState {
  const [statuses, setStatuses] = useState<Partial<Record<ProgramId, ProgramStatus>>>({});
  const [jobs, setJobs] = useState<Partial<Record<ProgramId, InstallJob>>>({});
  const [dryRun, setDryRun] = useState(false);
  const [checking, setChecking] = useState(false);
  const key = programsForGoals(goals)
    .map((p) => p.id)
    .join(",");
  const checked = useRef<string | null>(null);
  const timers = useRef<Map<ProgramId, ReturnType<typeof setTimeout>>>(new Map());

  const detect = useCallback(async (ids: string) => {
    setChecking(true);
    try {
      const res = await fetch(`/api/onboarding/programs?ids=${ids}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const v = (await res.json()) as { programs: ProgramStatus[]; dryRun: boolean };
      setStatuses((old) => ({ ...old, ...Object.fromEntries(v.programs.map((p) => [p.id, p])) }));
      setDryRun(v.dryRun);
    } catch {
      setStatuses((old) => ({
        ...old,
        ...Object.fromEntries(
          ids.split(",").map((id) => [id, { id, state: "unknown", version: null }]),
        ),
      }));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!active || checked.current === key) return;
    checked.current = key;
    void detect(key);
  }, [active, detect, key]);

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  const poll = useCallback((id: ProgramId) => {
    const tick = async () => {
      try {
        const res = await fetch(`/api/onboarding/programs?job=${id}`, { cache: "no-store" });
        const v = (await res.json()) as { job: InstallJob | null };
        if (v.job) {
          const job = v.job;
          setJobs((old) => ({ ...old, [id]: job }));
          if (job.state === "running") {
            timers.current.set(
              id,
              setTimeout(() => void tick(), POLL_MS),
            );
            return;
          }
          if (job.status) {
            const status = job.status;
            setStatuses((old) => ({ ...old, [id]: status }));
          }
        }
      } catch {
        timers.current.set(
          id,
          setTimeout(() => void tick(), POLL_MS * 2),
        );
      }
    };
    void tick();
  }, []);

  const install = useCallback(
    (id: ProgramId) => {
      setJobs((old) => ({
        ...old,
        [id]: { id, state: "running", percent: 0, message: "", dryRun },
      }));
      void fetch("/api/onboarding/programs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      })
        .then(() => poll(id))
        .catch(() =>
          setJobs((old) => ({
            ...old,
            [id]: { id, state: "error", percent: null, message: "", dryRun },
          })),
        );
    },
    [dryRun, poll],
  );

  return { statuses, jobs, dryRun, checking, recheck: () => void detect(key), install };
}

function Row({
  id,
  optional,
  status,
  job,
  choice,
  s,
  checking,
  onInstall,
  onSkip,
  onUndo,
  index,
}: {
  id: ProgramId;
  optional: boolean;
  status: ProgramStatus | undefined;
  job: InstallJob | undefined;
  choice: "installed" | "skipped" | undefined;
  s: OnboardingStrings;
  checking: boolean;
  onInstall: () => void;
  onSkip: () => void;
  onUndo: () => void;
  index: number;
}) {
  const info = programInfo(id);
  const Icon = ICONS[id];
  const t = s.tools;
  const installed = status?.state === "installed" || job?.state === "done";
  const running = job?.state === "running";
  const failed = job?.state === "error";
  const builtIn = info.winget === null;
  const version = status?.version ?? job?.status?.version ?? null;
  const pending = !status && checking;

  let right: React.ReactNode;
  if (pending)
    right = (
      <span className="ob-tool-state is-muted">
        <Loader2 size={13} className="ob-spin" aria-hidden />
        {t.checking}
      </span>
    );
  else if (installed)
    right = (
      <span className="ob-tool-state is-ok">
        <Check size={13} strokeWidth={2} aria-hidden />
        {job?.state === "done" ? t.done : t.installed}
        {version && <code>{version}</code>}
      </span>
    );
  else if (running)
    right = (
      <span
        className="ob-tool-progress"
        role="progressbar"
        aria-valuenow={job.percent ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span className="ob-tool-progress-label">
          {(job.percent ?? 0) < 64 ? t.downloading : t.installing}
          <b>{job.percent ?? 0}%</b>
        </span>
        <span className="ob-bar">
          <i style={{ clipPath: paddingCropping(job.percent ?? 0) }} />
        </span>
      </span>
    );
  else if (choice === "skipped")
    right = (
      <span className="ob-tool-actions">
        <span className="ob-tool-state is-muted">{t.skipped}</span>
        <button type="button" className="ob-link" onClick={onUndo}>
          {t.undo}
        </button>
      </span>
    );
  else if (builtIn)
    right = (
      <span className="ob-tool-state is-muted">
        {status?.state === "missing" ? t.missing : t.builtIn}
      </span>
    );
  else
    right = (
      <span className="ob-tool-actions">
        <button type="button" className="ob-link" onClick={onSkip}>
          {t.skip}
        </button>
        <button type="button" className="ob-btn ob-btn-sm ob-btn-outline" onClick={onInstall}>
          {failed ? <RotateCw size={13} strokeWidth={2} aria-hidden /> : null}
          {failed ? t.retry : t.install}
        </button>
      </span>
    );

  const failText = failed
    ? job.message === "winget-missing"
      ? t.wingetMissing
      : `${t.failed}${job.message ? ` · ${job.message.replace(/^dry-run:\s*/, "")}` : ""}`
    : null;

  return (
    <li
      className={`ob-tool ob-in${installed ? " is-ok" : ""}${failed ? " is-error" : ""}`}
      style={{ "--d": 3 + index * 0.6 } as React.CSSProperties}
    >
      <span className="ob-tool-icon" aria-hidden>
        <Icon size={18} strokeWidth={2} />
      </span>
      <span className="ob-tool-text">
        <span className="ob-tool-name">
          {info.name}
          {optional && <em>{t.optional}</em>}
        </span>
        <span className="ob-tool-hint">{t.items[id]}</span>
        {failText && (
          <span className="ob-tool-error" role="alert">
            <CircleAlert size={12} strokeWidth={2} aria-hidden />
            {failText}
          </span>
        )}
        {!installed &&
          !running &&
          !failed &&
          status?.state === "missing" &&
          choice !== "skipped" &&
          !builtIn && <span className="ob-tool-missing">{t.missing}</span>}
      </span>
      {right}
    </li>
  );
}

export function ToolsPanel({
  state,
  s,
  dispatch,
  programs,
}: {
  state: FlowState;
  s: OnboardingStrings;
  dispatch: Dispatch<FlowAction>;
  programs: ProgramsState;
}) {
  const list = programsForGoals(state.answers.usageGoals);
  const { statuses, jobs } = programs;

  // Kurulu bulunan ya da kurulumu biten program profile "hazır" diye yazılır.
  useEffect(() => {
    for (const { id } of list) {
      const ready = statuses[id]?.state === "installed" || jobs[id]?.state === "done";
      if (ready && state.answers.tools[id] !== "installed")
        dispatch({ type: "tool", id, choice: "installed" });
    }
  }, [dispatch, jobs, list, state.answers.tools, statuses]);

  const required = list.filter((p) => !p.optional);
  const optional = list.filter((p) => p.optional);
  const ready = list.filter(
    ({ id }) => statuses[id]?.state === "installed" || jobs[id]?.state === "done",
  ).length;
  const row = (p: { id: ProgramId; optional: boolean }, i: number) => (
    <Row
      key={p.id}
      id={p.id}
      index={i}
      optional={p.optional}
      status={statuses[p.id]}
      job={jobs[p.id]}
      choice={state.answers.tools[p.id]}
      s={s}
      checking={programs.checking}
      onInstall={() => programs.install(p.id)}
      onSkip={() => dispatch({ type: "tool", id: p.id, choice: "skipped" })}
      onUndo={() => dispatch({ type: "tool", id: p.id, choice: null })}
    />
  );
  return (
    <div className="ob-panel">
      <StepHead kicker={s.sections.setup} title={s.tools.title} body={s.tools.body} />
      {programs.dryRun && (
        <p className="ob-note ob-in" style={{ "--d": 2.5 } as React.CSSProperties}>
          <Info size={14} strokeWidth={2} aria-hidden />
          {s.tools.dryRun}
        </p>
      )}
      <ul className="ob-tools">{required.map(row)}</ul>
      {optional.length > 0 && (
        <ul className="ob-tools is-optional">
          {optional.map((p, i) => row(p, required.length + i))}
        </ul>
      )}
      <div className="ob-tools-foot ob-in" style={{ "--d": 6 } as React.CSSProperties}>
        <span>{ready === list.length ? s.tools.allSet : s.tools.summary(ready, list.length)}</span>
        <button
          type="button"
          className="ob-link"
          onClick={programs.recheck}
          disabled={programs.checking}
        >
          <RotateCw
            size={12}
            strokeWidth={2}
            aria-hidden
            className={programs.checking ? "ob-spin" : ""}
          />
          {s.tools.recheck}
        </button>
      </div>
      <p className="ob-footnote ob-in" style={{ "--d": 6.5 } as React.CSSProperties}>
        {s.tools.footnote}
      </p>
    </div>
  );
}
