"use client";
// Soru panelleri: ad, amaçlar (çoklu), zevk (tekli/çoklu), kendini anlat, ekip adları, ilk görev.
// Her seçim listesinin sonunda "Kendi cümlemle anlatayım": yerinde açılan serbest metin.
import { useEffect, useId, useRef, useState, type Dispatch } from "react";
import {
  BookOpen,
  Briefcase,
  Check,
  Clapperboard,
  Code2,
  Cpu,
  FileText,
  Microscope,
  Palette,
  PenLine,
  Shuffle,
  type LucideIcon,
} from "lucide-react";
import {
  ABOUT_MAX,
  GOAL_IDS,
  NAME_MAX,
  PREF_KEYS,
  PREF_QUESTIONS,
  ROLES,
  TEAM_PRESETS,
  firstTaskIds,
  hasDuplicateNames,
  presetNames,
  type FlowAction,
  type FlowState,
  type GoalId,
  type TeamNames,
} from "@/lib/onboarding/flow";
import { AGENT_TONES } from "./canvas";
import type { OnboardingStrings } from "./strings";

type PanelProps = { state: FlowState; s: OnboardingStrings; dispatch: Dispatch<FlowAction> };

const GOAL_ICONS: Record<GoalId, LucideIcon> = {
  software: Code2,
  hardware: Cpu,
  research: Microscope,
  design: Palette,
  video: Clapperboard,
  writing: FileText,
  learning: BookOpen,
  business: Briefcase,
};

const delay = (d: number) => ({ "--d": d }) as React.CSSProperties;

export function StepHead({
  kicker,
  title,
  body,
}: {
  kicker?: string;
  title: string;
  body?: string;
}) {
  return (
    <header className="ob-head">
      {kicker && (
        <p className="ob-eyebrow ob-in" style={delay(0)}>
          {kicker}
        </p>
      )}
      <h1 className="ob-title ob-in" style={delay(1)}>
        {title}
      </h1>
      {body && (
        <p className="ob-body ob-in" style={delay(2)}>
          {body}
        </p>
      )}
    </header>
  );
}

/** Seçenek kartı: tekli (radyo) ya da çoklu (onay kutusu); seçilince köşede tik rozeti. */
function Option({
  selected,
  multi,
  title,
  hint,
  icon: Icon,
  index,
  onToggle,
}: {
  selected: boolean;
  multi: boolean;
  title: string;
  hint?: string;
  icon?: LucideIcon;
  index: number;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={selected}
      className={`ob-opt ob-in${selected ? " is-on" : ""}`}
      style={delay(3 + index * 0.6)}
      onClick={onToggle}
    >
      {Icon && (
        <span className="ob-opt-icon" aria-hidden>
          <Icon size={18} strokeWidth={2} />
        </span>
      )}
      <span className="ob-opt-text">
        <span className="ob-opt-title">{title}</span>
        {hint && <span className="ob-opt-hint">{hint}</span>}
      </span>
      <span className={`ob-opt-mark${multi ? " is-box" : ""}`} aria-hidden>
        <Check size={11} strokeWidth={3} />
      </span>
    </button>
  );
}

/** "Kendi cümlemle anlatayım": kesik çerçeveli seçenek; tıklanınca yerinde metin alanına açılır. */
function OwnWords({
  s,
  value,
  index,
  onChange,
}: {
  s: OnboardingStrings;
  value: string;
  index: number;
  onChange: (text: string) => void;
}) {
  const [open, setOpen] = useState(value.trim().length > 0);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) area.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <div
      className={`ob-own ob-in${open ? " is-open" : ""}${value.trim() ? " is-on" : ""}`}
      style={delay(3 + index * 0.6)}
    >
      <button
        type="button"
        className="ob-own-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="ob-opt-icon" aria-hidden>
          <PenLine size={17} strokeWidth={2} />
        </span>
        <span className="ob-opt-text">
          <span className="ob-opt-title">{s.own.option}</span>
          <span className="ob-opt-hint">{s.own.optionHint}</span>
        </span>
      </button>
      <div className="ob-own-body" id={id}>
        <div>
          <textarea
            ref={area}
            rows={3}
            value={value}
            tabIndex={open ? 0 : -1}
            placeholder={s.own.placeholder}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}

export function NamePanel({ state, s, dispatch }: PanelProps) {
  const { ownerName, addressAs } = state.answers;
  const first = ownerName.trim().split(/\s+/)[0] ?? "";
  const options = first ? s.name.options(first) : [];
  // Kurulumdaki ad: yazarken açıklama değişmesin diye ilk değer tutulur.
  const [setupName] = useState(() => (state.nameFromSetup ? ownerName.trim() : ""));
  // Seçilen hitap seçeneğinin sırası; ad değişince aynı sıradaki seçenek yeni adla yazılır.
  const [pick, setPick] = useState<number | "custom">(() => {
    if (!addressAs) return 0;
    const i = options.indexOf(addressAs);
    return i >= 0 ? i : "custom";
  });
  const custom = pick === "custom";
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (pick === "custom") return;
    const next = first ? (s.name.options(first)[pick] ?? first) : "";
    if (next !== addressAs) dispatch({ type: "address", addressAs: next });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, pick, s]);

  return (
    <div className="ob-panel">
      <StepHead
        kicker={s.sections.you}
        title={setupName ? s.name.knownTitle : s.name.title}
        body={setupName ? s.name.knownBody(setupName) : s.name.body}
      />
      <input
        ref={input}
        className="ob-input ob-input-lg ob-in"
        style={delay(3)}
        value={ownerName}
        placeholder={s.name.placeholder}
        autoComplete="given-name"
        aria-label={s.name.placeholder}
        maxLength={60}
        onChange={(e) => dispatch({ type: "name", ownerName: e.target.value })}
      />
      <div className={`ob-reveal${first ? " is-open" : ""}`}>
        <div>
          <p className="ob-label">{s.name.addressTitle}</p>
          <div className="ob-chips" role="radiogroup" aria-label={s.name.addressTitle}>
            {options.map((o, i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={pick === i}
                className={`ob-chip${pick === i ? " is-on" : ""}`}
                onClick={() => setPick(i)}
              >
                {o}
              </button>
            ))}
            <button
              type="button"
              role="radio"
              aria-checked={custom}
              className={`ob-chip is-dashed${custom ? " is-on" : ""}`}
              onClick={() => {
                setPick("custom");
                dispatch({ type: "address", addressAs: "" });
              }}
            >
              {s.name.custom}
            </button>
          </div>
          {custom && (
            <input
              className="ob-input"
              autoFocus
              value={addressAs}
              placeholder={s.name.customPlaceholder}
              maxLength={60}
              onChange={(e) => dispatch({ type: "address", addressAs: e.target.value })}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function GoalsPanel({ state, s, dispatch }: PanelProps) {
  const { usageGoals, goalsNote } = state.answers;
  return (
    <div className="ob-panel">
      <StepHead kicker={s.sections.you} title={s.goals.title} body={s.goals.body} />
      <div className="ob-grid" role="group" aria-label={s.goals.title}>
        {GOAL_IDS.map((g, i) => (
          <Option
            key={g}
            multi
            index={i}
            selected={usageGoals.includes(g)}
            icon={GOAL_ICONS[g]}
            title={s.goals.items[g][0]}
            hint={s.goals.items[g][1]}
            onToggle={() => dispatch({ type: "toggle-goal", goal: g })}
          />
        ))}
      </div>
      <OwnWords
        s={s}
        value={goalsNote}
        index={GOAL_IDS.length}
        onChange={(text) => dispatch({ type: "goals-note", text })}
      />
    </div>
  );
}

export function PrefsPanel({ state, s, dispatch }: PanelProps) {
  const key = PREF_KEYS[state.prefIndex]!;
  const q = PREF_QUESTIONS[key];
  const qs = s.prefs.questions[key];
  const chosen = state.answers.prefs[key] as string[];
  const opts = qs.options as Record<string, [string, string]>;
  return (
    <div className="ob-panel">
      <StepHead
        kicker={`${s.rail.prefs} · ${s.prefs.of(state.prefIndex + 1, PREF_KEYS.length)}`}
        title={qs.title}
        body={q.multi ? s.prefs.multiHint : s.prefs.singleHint}
      />
      <div className="ob-list" role={q.multi ? "group" : "radiogroup"} aria-label={qs.title}>
        {q.options.map((v, i) => (
          <Option
            key={v}
            multi={q.multi}
            index={i}
            selected={chosen.includes(v)}
            title={opts[v]![0]}
            hint={opts[v]![1]}
            onToggle={() => dispatch({ type: "pref", key, value: v })}
          />
        ))}
        <OwnWords
          s={s}
          value={state.answers.prefNotes[key]}
          index={q.options.length}
          onChange={(text) => dispatch({ type: "pref-note", key, text })}
        />
      </div>
    </div>
  );
}

export function AboutPanel({ state, s, dispatch }: PanelProps) {
  const text = state.answers.about;
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => area.current?.focus({ preventScroll: true }), []);
  const addPrompt = (p: string) => {
    const base = text.trimEnd();
    dispatch({ type: "about", text: `${base}${base ? "\n" : ""}${p}: ` });
    area.current?.focus();
  };
  return (
    <div className="ob-panel">
      <StepHead kicker={s.sections.you} title={s.about.title} body={s.about.body} />
      <div className="ob-about ob-in" style={delay(3)}>
        <textarea
          ref={area}
          rows={8}
          value={text}
          placeholder={s.about.placeholder}
          maxLength={ABOUT_MAX}
          onChange={(e) => dispatch({ type: "about", text: e.target.value })}
        />
        <div className="ob-about-foot">
          <div className="ob-chips is-sm">
            {s.about.prompts.map((p) => (
              <button
                key={p}
                type="button"
                className="ob-chip is-dashed"
                onClick={() => addPrompt(p)}
              >
                + {p}
              </button>
            ))}
          </div>
          <span className="ob-count">{s.about.count(text.length, ABOUT_MAX)}</span>
        </div>
      </div>
    </div>
  );
}

const PRESET_KEYS = Object.keys(TEAM_PRESETS) as (keyof typeof TEAM_PRESETS)[];

function shuffled(): TeamNames {
  const pool = [...new Set(Object.values(TEAM_PRESETS).flat())];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return Object.fromEntries(ROLES.map((r, i) => [r, pool[i]!])) as TeamNames;
}

export function TeamPanel({ state, s, dispatch }: PanelProps) {
  const names = state.answers.teamNames;
  const dup = hasDuplicateNames(names);
  const preset = PRESET_KEYS.find((k) => ROLES.every((r, i) => names[r] === TEAM_PRESETS[k]![i]));
  return (
    <div className="ob-panel">
      <StepHead kicker={s.sections.setup} title={s.team.title} body={s.team.body} />
      <div className="ob-chips ob-in" style={delay(3)} role="radiogroup" aria-label={s.team.title}>
        {PRESET_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={preset === k}
            className={`ob-chip${preset === k ? " is-on" : ""}`}
            onClick={() => dispatch({ type: "team-preset", names: presetNames(k) })}
          >
            {s.team.presets[k as keyof typeof s.team.presets]}
          </button>
        ))}
        <button
          type="button"
          className="ob-chip is-dashed"
          onClick={() => dispatch({ type: "team-preset", names: shuffled() })}
        >
          <Shuffle size={13} strokeWidth={2} aria-hidden />
          {s.team.shuffle}
        </button>
      </div>
      <div className="ob-team-grid">
        {ROLES.map((r, i) => (
          <label key={r} className="ob-team-card ob-in" style={delay(4 + i * 0.5)}>
            <i style={{ background: AGENT_TONES[i] }} aria-hidden>
              {(names[r].trim() || "?").slice(0, 1).toLocaleUpperCase()}
            </i>
            <span className="ob-team-meta">{s.team.agent(i + 1)}</span>
            <input
              value={names[r]}
              maxLength={NAME_MAX}
              aria-label={s.team.agent(i + 1)}
              onChange={(e) => dispatch({ type: "team-name", role: r, name: e.target.value })}
            />
          </label>
        ))}
      </div>
      <p className={`ob-error${dup ? " is-on" : ""}`} role="alert">
        {dup ? s.team.duplicate : ""}
      </p>
    </div>
  );
}

export function FirstTaskPanel({ state, s, dispatch }: PanelProps) {
  const ids = firstTaskIds(state.answers.usageGoals);
  const items = s.firstTask.items as Record<string, [string, string]>;
  const current = state.answers.firstTask;
  const picked = ids.find((id) => items[id]![1] === current) ?? null;
  const [own, setOwn] = useState(() => current.trim().length > 0 && picked === null);
  return (
    <div className="ob-panel">
      <StepHead kicker={s.sections.start} title={s.firstTask.title} body={s.firstTask.body} />
      <div className="ob-list" role="radiogroup" aria-label={s.firstTask.title}>
        {ids.map((id, i) => (
          <Option
            key={id}
            multi={false}
            index={i}
            selected={picked === id && !own}
            title={items[id]![0]}
            hint={items[id]![1]}
            onToggle={() => {
              setOwn(false);
              dispatch({ type: "first-task", text: picked === id ? "" : items[id]![1] });
            }}
          />
        ))}
        <div
          className={`ob-own ob-in${own ? " is-open is-on" : ""}`}
          style={delay(3 + ids.length * 0.6)}
        >
          <button
            type="button"
            className="ob-own-toggle"
            aria-expanded={own}
            onClick={() => {
              setOwn((o) => !o);
              dispatch({ type: "first-task", text: "" });
            }}
          >
            <span className="ob-opt-icon" aria-hidden>
              <PenLine size={17} strokeWidth={2} />
            </span>
            <span className="ob-opt-text">
              <span className="ob-opt-title">{s.firstTask.own}</span>
            </span>
          </button>
          <div className="ob-own-body">
            <div>
              <textarea
                rows={3}
                value={own ? current : ""}
                tabIndex={own ? 0 : -1}
                placeholder={s.firstTask.ownPlaceholder}
                onChange={(e) => dispatch({ type: "first-task", text: e.target.value })}
              />
            </div>
          </div>
        </div>
      </div>
      <button
        type="button"
        className="ob-link ob-in"
        style={delay(6)}
        onClick={() => {
          setOwn(false);
          dispatch({ type: "first-task", text: "" });
        }}
      >
        {s.firstTask.none}
      </button>
    </div>
  );
}
