"use client";
// Özet: "Seni böyle anladık". Profil bölüm bölüm, her madde yerinde düzenlenir, silinir, eklenir.
// Bu oturumda eklenen maddeler "Yeni" rozetiyle işaretli. Kaydedince profil + kurulum yazılır.
import { useMemo, useState } from "react";
import { ArrowLeft, Check, Plus, X } from "lucide-react";
import {
  isNewLine,
  outlineProfile,
  profileFromOutline,
  splitDatePrefix,
  type ProfileOutline,
} from "@/lib/onboarding/flow";
import { StepHead } from "./panels";
import type { OnboardingStrings } from "./strings";

export function SummaryPanel({
  s,
  profile,
  saving,
  error,
  onFix,
  onSave,
  onBack,
}: {
  s: OnboardingStrings;
  profile: string;
  saving: boolean;
  error: "failed" | "conflict" | null;
  onFix: () => void;
  onSave: (markdown: string) => void;
  onBack: () => void;
}) {
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [outline, setOutline] = useState<ProfileOutline>(() => outlineProfile(profile));

  const edit = (si: number, li: number, text: string) =>
    setOutline((o) => ({
      ...o,
      sections: o.sections.map((sec, i) =>
        i !== si ? sec : { ...sec, lines: sec.lines.map((l, j) => (j !== li ? l : text)) },
      ),
    }));
  const remove = (si: number, li: number) =>
    setOutline((o) => ({
      ...o,
      sections: o.sections.map((sec, i) =>
        i !== si ? sec : { ...sec, lines: sec.lines.filter((_, j) => j !== li) },
      ),
    }));
  const add = (si: number) =>
    setOutline((o) => ({
      ...o,
      sections: o.sections.map((sec, i) =>
        i !== si ? sec : { ...sec, lines: [...sec.lines, `${today}: `] },
      ),
    }));

  return (
    <div className="ob-panel ob-panel-wide">
      <StepHead kicker={s.sections.profile} title={s.summary.title} body={s.summary.body} />
      <div className="ob-summary">
        {outline.sections.length === 0 && <p className="ob-cv-ph">{s.summary.empty}</p>}
        {outline.sections.map((sec, si) => (
          <section
            key={si}
            className="ob-sum-sec ob-in"
            style={{ "--d": 3 + si * 0.6 } as React.CSSProperties}
          >
            <h2>{sec.heading}</h2>
            <ul>
              {sec.lines.map((line, li) => {
                const [prefix, body] = splitDatePrefix(line);
                const fresh = isNewLine(line, today);
                return (
                  <li key={li} className={fresh ? "is-new" : ""}>
                    <textarea
                      rows={1}
                      value={body}
                      aria-label={sec.heading}
                      onChange={(e) => edit(si, li, prefix + e.target.value.replace(/\n/g, " "))}
                      onKeyDown={(e) => {
                        // Madde tek satırdır: Enter yeni satır açmaz.
                        if (e.key === "Enter") e.preventDefault();
                      }}
                    />
                    {fresh && <em>{s.summary.newBadge}</em>}
                    <button
                      type="button"
                      className="ob-icon-btn"
                      aria-label={s.summary.remove}
                      onClick={() => remove(si, li)}
                    >
                      <X size={13} strokeWidth={2} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="ob-link ob-sum-add" onClick={() => add(si)}>
              <Plus size={12} strokeWidth={2} aria-hidden />
              {s.summary.add}
            </button>
          </section>
        ))}
      </div>
      {error && (
        <p className="ob-error is-on" role="alert">
          {error === "conflict" ? s.summary.conflict : s.summary.saveError}
        </p>
      )}
      <footer className="ob-foot is-inline">
        <button type="button" className="ob-btn ob-btn-ghost" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={2} aria-hidden />
          {s.back}
        </button>
        <div className="ob-foot-right">
          <button type="button" className="ob-link" onClick={onFix}>
            {s.summary.fix}
          </button>
          <button
            type="button"
            className="ob-btn ob-btn-primary"
            disabled={saving}
            onClick={() => onSave(outline.sections.length ? profileFromOutline(outline) : profile)}
          >
            <Check size={15} strokeWidth={2} aria-hidden />
            {saving ? s.summary.saving : s.summary.finish}
          </button>
        </div>
      </footer>
    </div>
  );
}
