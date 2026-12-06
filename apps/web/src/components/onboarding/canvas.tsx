"use client";
// Sağ sütun: "Senin Workspace'in". Her cevap anında burada yerini alır; o an sorulan bölüm öne
// çıkar. Kullanıcı ne verdiğini ve ekibin onu nasıl göreceğini aynı anda görür.
import { Check, Minus } from "lucide-react";
import { PREF_KEYS, ROLES, type FlowState, type StepId } from "@/lib/onboarding/flow";
import {
  programInfo,
  programsForGoals,
  type ProgramId,
  type ProgramStatus,
} from "@/lib/onboarding/programs";
import type { OnboardingStrings } from "./strings";
import { MensynMark } from "@/components/mensyn-mark";

/** Ekip baş harflerinin renkleri: uygulamanın proje vurgu paleti (yeni renk yok). */
export const AGENT_TONES = [
  "var(--accent-blue)",
  "var(--accent-green)",
  "var(--accent-purple)",
  "var(--accent-amber)",
  "var(--accent-teal)",
  "var(--accent-pink)",
] as const;

type Block = "you" | "goals" | "taste" | "about" | "programs" | "team";

const FOCUS: Partial<Record<StepId, Block>> = {
  name: "you",
  goals: "goals",
  prefs: "taste",
  about: "about",
  tools: "programs",
  team: "team",
};

function Section({
  id,
  title,
  focus,
  filled,
  children,
}: {
  id: Block;
  title: string;
  focus: Block | undefined;
  filled: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={`ob-cv-sec${focus === id ? " is-focus" : ""}${filled ? " is-filled" : ""}`}>
      <h3 className="ob-cv-h">{title}</h3>
      {children}
    </section>
  );
}

export function Canvas({
  state,
  s,
  programs,
}: {
  state: FlowState;
  s: OnboardingStrings;
  programs: Partial<Record<ProgramId, ProgramStatus>>;
}) {
  const a = state.answers;
  const focus = FOCUS[state.step];
  const name = a.ownerName.trim();
  const address = a.addressAs.trim();
  const prefLabels = PREF_KEYS.flatMap((k) =>
    (a.prefs[k] as string[]).map((v) => {
      const opts = s.prefs.questions[k].options as Record<string, [string, string]>;
      return opts[v]?.[0] ?? v;
    }),
  );
  const notes = [a.goalsNote, ...PREF_KEYS.map((k) => a.prefNotes[k])].filter((t) => t.trim());
  const wanted = programsForGoals(a.usageGoals);
  return (
    <aside className="ob-canvas" aria-label={s.canvas.label}>
      <div className="ob-cv-window">
        <div className="ob-cv-bar">
          <span className="ob-brand-mark is-sm" aria-hidden>
            <MensynMark px={16} />
          </span>
          {s.canvas.label}
        </div>
        <div className="ob-cv-body">
          <Section id="you" title={s.canvas.you} focus={focus} filled={!!name}>
            <div className="ob-cv-you">
              <span className="ob-cv-avatar" aria-hidden>
                {(name || "?").slice(0, 1).toLocaleUpperCase()}
              </span>
              <div className="ob-cv-you-text">
                <strong>{name || <span className="ob-cv-ph">{s.name.placeholder}</span>}</strong>
                {address && address !== name && <span>“{address}”</span>}
              </div>
            </div>
          </Section>

          <Section id="goals" title={s.canvas.goals} focus={focus} filled={a.usageGoals.length > 0}>
            {a.usageGoals.length || a.goalsNote.trim() ? (
              <div className="ob-cv-chips">
                {a.usageGoals.map((g) => (
                  <span key={g} className="ob-cv-chip">
                    {s.goals.items[g][0]}
                  </span>
                ))}
              </div>
            ) : (
              <p className="ob-cv-ph">{s.canvas.empty}</p>
            )}
          </Section>

          <Section id="taste" title={s.canvas.taste} focus={focus} filled={prefLabels.length > 0}>
            {prefLabels.length ? (
              <div className="ob-cv-chips">
                {prefLabels.map((l) => (
                  <span key={l} className="ob-cv-chip is-soft">
                    {l}
                  </span>
                ))}
              </div>
            ) : (
              <p className="ob-cv-ph">{s.canvas.empty}</p>
            )}
          </Section>

          {(a.about.trim() || notes.length > 0 || focus === "about") && (
            <Section id="about" title={s.canvas.about} focus={focus} filled={!!a.about.trim()}>
              {a.about.trim() || notes.length ? (
                <p className="ob-cv-quote">
                  {[a.about.trim(), ...notes].filter(Boolean).join(" · ")}
                </p>
              ) : (
                <p className="ob-cv-ph">{s.canvas.empty}</p>
              )}
            </Section>
          )}

          <Section
            id="programs"
            title={s.canvas.programs}
            focus={focus}
            filled={Object.keys(programs).length > 0}
          >
            <ul className="ob-cv-programs">
              {wanted.map(({ id }) => {
                const st = programs[id];
                const choice = a.tools[id];
                const ready = st?.state === "installed" || choice === "installed";
                return (
                  <li
                    key={id}
                    className={ready ? "is-ready" : choice === "skipped" ? "is-skipped" : ""}
                  >
                    <span className="ob-cv-tick" aria-hidden>
                      {ready ? (
                        <Check size={10} strokeWidth={3} />
                      ) : choice === "skipped" ? (
                        <Minus size={10} strokeWidth={3} />
                      ) : null}
                    </span>
                    {programInfo(id).name}
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section id="team" title={s.canvas.team} focus={focus} filled>
            <div className="ob-cv-team">
              {ROLES.map((r, i) => (
                <span key={r} className="ob-cv-agent">
                  <i style={{ background: AGENT_TONES[i] }} aria-hidden>
                    {(a.teamNames[r].trim() || "?").slice(0, 1).toLocaleUpperCase()}
                  </i>
                  {a.teamNames[r].trim() || s.team.agent(i + 1)}
                </span>
              ))}
            </div>
          </Section>
        </div>
      </div>
    </aside>
  );
}
