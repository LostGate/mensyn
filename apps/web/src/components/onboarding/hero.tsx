"use client";
// Tam ekran parçalar: karşılama (logo halkası kurulur), tanıtım (gerçek arayüz parçalarıyla
// üç sahne) ve kutlama (ajanlar sırayla "hazır" olur).
import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, Check, CornerDownLeft, FileText, Sparkles } from "lucide-react";
import { MensynMark } from "@/components/mensyn-mark";
import { TEAM_PRESETS, TOUR_SCENES } from "@/lib/onboarding/flow";
import { AGENT_TONES } from "./canvas";
import type { OnboardingStrings } from "./strings";

/** Logo: Mensyn işareti; ilk görünüşte gövde kendini çizer, ajanlar sırayla belirir. */
export function LogoRing({ size = 120, animate = true }: { size?: number; animate?: boolean }) {
  return (
    <div className="ob-logo" style={{ width: size, height: size }} aria-hidden>
      <MensynMark intro={animate} className="size-full" />
    </div>
  );
}

export function WelcomePanel({ s, onStart }: { s: OnboardingStrings; onStart: () => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => btn.current?.focus({ preventScroll: true }), []);
  return (
    <div className="ob-welcome">
      <LogoRing size={112} />
      <p className="ob-eyebrow ob-in" style={{ "--d": 5 } as React.CSSProperties}>
        {s.welcome.eyebrow}
      </p>
      <h1 className="ob-display ob-in" style={{ "--d": 6 } as React.CSSProperties}>
        {s.welcome.title}
      </h1>
      <p className="ob-lead ob-in" style={{ "--d": 7 } as React.CSSProperties}>
        {s.welcome.body}
      </p>
      <div className="ob-welcome-cta ob-in" style={{ "--d": 8 } as React.CSSProperties}>
        <button
          ref={btn}
          type="button"
          className="ob-btn ob-btn-primary ob-btn-lg"
          onClick={onStart}
        >
          {s.welcome.start}
          <ArrowRight size={16} strokeWidth={2} aria-hidden />
        </button>
        <span className="ob-kbd-hint" aria-hidden>
          <CornerDownLeft size={12} strokeWidth={2} />
          {s.enterHint}
        </span>
      </div>
      <ul className="ob-meta ob-in" style={{ "--d": 9 } as React.CSSProperties}>
        {s.welcome.meta.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

const NAMES = TEAM_PRESETS.classic!;

const d = (n: number) => ({ "--d": n }) as React.CSSProperties;

function Avatar({ i }: { i: number }) {
  return <i style={{ background: AGENT_TONES[i] }}>{NAMES[i]![0]}</i>;
}

function SceneTeam({ s }: { s: OnboardingStrings }) {
  const sc = s.tour.scenes.team;
  return (
    <div className="ob-mock ob-mock-team">
      <div className="ob-mock-coord ob-pop" style={d(1)}>
        <span className="ob-brand-mark is-sm" aria-hidden>
          <MensynMark px={16} />
        </span>
        {sc.coordinator}
      </div>
      <svg className="ob-mock-lines" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden>
        {[50, 150, 250].map((x, i) => (
          <path key={x} d={`M150 0 C150 22 ${x} 18 ${x} 40`} pathLength={1} style={d(i + 2)} />
        ))}
      </svg>
      <div className="ob-mock-agents">
        {NAMES.map((n, i) => (
          <div
            key={n}
            className={`ob-mock-agent ob-pop${i === 5 ? " is-idle" : ""}`}
            style={d(i + 3)}
          >
            <Avatar i={i} />
            <span className="ob-mock-agent-text">
              <b>{n}</b>
              <small>{sc.statuses[i]}</small>
            </span>
            <em className="ob-mock-live" />
          </div>
        ))}
      </div>
      <ul className="ob-mock-feed">
        {sc.feed.map((f, k) => {
          const who = [1, 2, 0][k]!;
          return (
            <li key={f} className="ob-pop" style={d(k + 9)}>
              <Avatar i={who} />
              <span>
                <b>{NAMES[who]}</b> {f}
              </span>
              <time>{sc.ago([2, 5, 8][k]!)}</time>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SceneAsk({ s }: { s: OnboardingStrings }) {
  const sc = s.tour.scenes.ask;
  return (
    <div className="ob-mock ob-mock-ask">
      <div className="ob-mock-msg ob-pop" style={d(1)}>
        {sc.message}
      </div>
      <div className="ob-mock-reply ob-pop" style={d(2)}>
        <span className="ob-brand-mark is-sm" aria-hidden>
          <MensynMark px={16} />
        </span>
        <p>{sc.reply}</p>
      </div>
      <ul className="ob-mock-tasks">
        {sc.tasks.map((t, i) => (
          <li key={t} className="ob-pop" style={d(i + 4)}>
            <Avatar i={i} />
            <span className="ob-mock-task-name">{t}</span>
            <span className="ob-mock-who">
              {NAMES[i]} · {sc.status[i]}
            </span>
            <span className="ob-mock-bar">
              <b style={{ "--w": `${[72, 45, 8][i]}%` } as React.CSSProperties} />
            </span>
          </li>
        ))}
      </ul>
      <div className="ob-mock-split ob-pop" style={d(7)}>
        <Sparkles size={13} strokeWidth={2} aria-hidden />
        {sc.eta}
      </div>
    </div>
  );
}

function SceneApprove({ s }: { s: OnboardingStrings }) {
  const sc = s.tour.scenes.approve;
  return (
    <div className="ob-mock ob-mock-approve">
      <div className="ob-mock-split ob-pop" style={d(0)}>
        {sc.queue}
        <span className="ob-mock-count">2</span>
      </div>
      <div className="ob-mock-stack">
        <div className="ob-mock-card is-back ob-pop" style={d(1)} aria-hidden>
          <div className="ob-mock-card-head">
            <Avatar i={4} />
            <div>
              <strong>{sc.second}</strong>
              <span>{sc.secondBody}</span>
            </div>
          </div>
        </div>
        <div className="ob-mock-card ob-pop" style={d(2)}>
          <div className="ob-mock-card-head">
            <Avatar i={2} />
            <div>
              <strong>{sc.card}</strong>
              <span>
                <FileText size={11} strokeWidth={2} aria-hidden /> {sc.cardBody}
              </span>
            </div>
          </div>
          <div className="ob-mock-preview" aria-hidden>
            <span className="ob-mock-pv-hero" />
            <span className="ob-mock-pv-line" />
            <span className="ob-mock-pv-line is-short" />
            <span className="ob-mock-pv-row">
              <b />
              <b />
              <b />
            </span>
          </div>
          <div className="ob-mock-actions">
            <span className="ob-mock-btn is-ghost">{sc.revise}</span>
            <span className="ob-mock-btn is-primary">
              <Check size={12} strokeWidth={2} aria-hidden />
              {sc.approve}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TourPanel({
  s,
  index,
  onNext,
  onBack,
}: {
  s: OnboardingStrings;
  index: number;
  onNext: () => void;
  onBack: () => void;
}) {
  const id = TOUR_SCENES[index]!;
  const sc = s.tour.scenes[id] as { kicker: string; title: string; body: string };
  return (
    <div className="ob-tour">
      <div className="ob-tour-text">
        <p className="ob-eyebrow ob-in" style={{ "--d": 0 } as React.CSSProperties}>
          {sc.kicker}
        </p>
        <h1 className="ob-title ob-in" style={{ "--d": 1 } as React.CSSProperties}>
          {sc.title}
        </h1>
        <p className="ob-lead ob-in" style={{ "--d": 2 } as React.CSSProperties}>
          {sc.body}
        </p>
        <div className="ob-tour-nav ob-in" style={{ "--d": 3 } as React.CSSProperties}>
          <div className="ob-tour-dots" aria-hidden>
            {TOUR_SCENES.map((x, i) => (
              <i key={x} className={i === index ? "is-on" : i < index ? "is-past" : ""} />
            ))}
          </div>
          <button type="button" className="ob-btn ob-btn-ghost" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={2} aria-hidden />
            {s.back}
          </button>
          <button type="button" className="ob-btn ob-btn-primary" onClick={onNext}>
            {index === TOUR_SCENES.length - 1 ? s.next : s.tour.next}
            <ArrowRight size={15} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </div>
      <div className="ob-tour-art">
        {id === "team" && <SceneTeam s={s} />}
        {id === "ask" && <SceneAsk s={s} />}
        {id === "approve" && <SceneApprove s={s} />}
      </div>
    </div>
  );
}

export function DonePanel({
  s,
  address,
  names,
  hasTask,
  onOpen,
}: {
  s: OnboardingStrings;
  address: string;
  names: string[];
  hasTask: boolean;
  onOpen: () => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = setTimeout(() => btn.current?.focus({ preventScroll: true }), 900);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="ob-done">
      <LogoRing size={96} />
      <h1 className="ob-display ob-in" style={{ "--d": 4 } as React.CSSProperties}>
        {s.done.title(address)}
      </h1>
      <p className="ob-lead ob-in" style={{ "--d": 5 } as React.CSSProperties}>
        {hasTask ? `${s.done.body} ${s.done.bodyTask}` : s.done.body}
      </p>
      <ul className="ob-done-team">
        {names.map((n, i) => (
          <li key={i} className="ob-wake" style={{ "--d": i } as React.CSSProperties}>
            <i style={{ background: AGENT_TONES[i] }}>{n.slice(0, 1).toLocaleUpperCase()}</i>
            <span>{n}</span>
            <em>{s.done.ready}</em>
          </li>
        ))}
      </ul>
      <button
        ref={btn}
        type="button"
        className="ob-btn ob-btn-primary ob-btn-lg ob-in"
        style={{ "--d": 10 } as React.CSSProperties}
        onClick={onOpen}
      >
        {s.done.open}
        <ArrowRight size={16} strokeWidth={2} aria-hidden />
      </button>
    </div>
  );
}
