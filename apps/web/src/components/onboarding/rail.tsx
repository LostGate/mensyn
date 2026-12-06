"use client";
// Sol ray: dört bölüm ve adımları. Geçilen adımlar tıklanıp geri dönülür; üstteki çubuk ilerlemeyle
// dolar (kırpma ile, düzen değişmez).
import { Check } from "lucide-react";
import { paddingCropping } from "@/lib/motion";
import {
  SECTIONS,
  STEPS,
  questionProgress,
  type FlowState,
  type StepId,
} from "@/lib/onboarding/flow";
import type { OnboardingStrings } from "./strings";

export function Rail({
  state,
  s,
  onGoto,
}: {
  state: FlowState;
  s: OnboardingStrings;
  onGoto: (step: StepId) => void;
}) {
  const current = STEPS.indexOf(state.step);
  const all = SECTIONS.flatMap((sec) => sec.steps as readonly StepId[]);
  const progress = questionProgress(state);
  return (
    <nav className="ob-rail" aria-label={s.stepOf(all.indexOf(state.step) + 1, all.length)}>
      <p className="ob-rail-count">{s.stepOf(all.indexOf(state.step) + 1, all.length)}</p>
      <div className="ob-rail-track" aria-hidden>
        <i style={{ clipPath: paddingCropping(Math.max(2, progress * 100)) }} />
      </div>
      <ol className="ob-rail-list">
        {SECTIONS.map((sec) => {
          const steps = sec.steps as readonly StepId[];
          const active = steps.includes(state.step);
          const doneSec = steps.every((st) => STEPS.indexOf(st) < current);
          return (
            <li
              key={sec.id}
              className={`ob-rail-sec${active ? " is-active" : ""}${doneSec ? " is-done" : ""}`}
            >
              <span className="ob-rail-dot" aria-hidden>
                {doneSec ? <Check size={10} strokeWidth={3} /> : null}
              </span>
              <span className="ob-rail-title">{s.sections[sec.id]}</span>
              {/* Tek adımlı bölümde adım adı başlığı tekrarlar: liste gösterilmez. */}
              {steps.length > 1 && (
                <ul className="ob-rail-steps">
                  {steps.map((st) => {
                    const i = STEPS.indexOf(st);
                    const here = st === state.step;
                    const passed = i < current;
                    return (
                      <li key={st}>
                        <button
                          type="button"
                          className={`ob-rail-step${here ? " is-here" : ""}${passed ? " is-passed" : ""}`}
                          aria-current={here ? "step" : undefined}
                          disabled={!passed}
                          onClick={() => onGoto(st)}
                        >
                          {s.rail[st]}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
