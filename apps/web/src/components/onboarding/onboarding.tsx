"use client";
// Karşılama akışı (ilk açılış). Karşılama ve kısa tanıtım tam ekran; sorular üç sütunlu düzende:
// solda bölüm rayı, ortada soru, sağda cevaplarla canlı dolan "senin Workspace'in" önizlemesi.
// Profil sohbeti → özet (düzeltilebilir) → ilk görev → kutlama. Metinler strings.ts.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CornerDownLeft } from "lucide-react";
import {
  ROLES,
  canAdvance,
  flowReducer,
  initialState,
  type FlowAction,
  type OnboardingLang,
} from "@/lib/onboarding/flow";
import {
  ProfileConflictError,
  patchSetup,
  saveProfile,
  type ProfileData,
  type SetupData,
} from "@/lib/onboarding/setup-api";
import { Canvas } from "./canvas";
import { ChatPanel } from "./chat-panel";
import { DonePanel, TourPanel, WelcomePanel } from "./hero";
import { AboutPanel, FirstTaskPanel, GoalsPanel, NamePanel, PrefsPanel, TeamPanel } from "./panels";
import { Rail } from "./rail";
import { SummaryPanel } from "./summary-panel";
import { ToolsPanel, usePrograms } from "./tools-panel";
import { ONBOARDING_STRINGS } from "./strings";
import "./onboarding.css";
import { MensynMark } from "@/components/mensyn-mark";

/** Çıkış kısa, giriş biraz uzun: kullanıcı tıklayınca eski adım hemen çekilir. */
const LEAVE_MS = 150;

export function Onboarding({
  setup,
  profile: existing,
  port,
  onClose,
}: {
  setup: SetupData;
  profile: ProfileData;
  port: number;
  /** `to`: kapanınca gidilecek adres (ilk görev taslağı için `/?yaz=`). */
  onClose: (opts: { reload: boolean; to?: string }) => void;
}) {
  const [state, dispatch] = useReducer(flowReducer, setup, (d) =>
    initialState({
      lang: d.language === "tr" ? "tr" : "en",
      ownerName: d.ownerName,
      addressAs: d.addressAs,
      teamNames: d.teamNames,
      usageGoals: d.usageGoals,
    }),
  );
  const s = ONBOARDING_STRINGS[state.answers.lang];
  const [leaving, setLeaving] = useState(false);
  const [profile, setProfile] = useState<string | null>(null);
  const [chatReady, setChatReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<"failed" | "conflict" | null>(null);
  /** Profil arada başka yerde değişti: üzerine yazılmaz, akış profilsiz biter. */
  const [skipProfile, setSkipProfile] = useState(false);
  const busy = useRef(false);
  const programs = usePrograms(
    state.answers.usageGoals,
    state.step === "tools" || state.step === "team",
  );

  const go = useCallback((action: FlowAction) => {
    if (busy.current) return;
    busy.current = true;
    setLeaving(true);
    setTimeout(() => {
      dispatch(action);
      setLeaving(false);
      busy.current = false;
    }, LEAVE_MS);
  }, []);

  const setLang = (lang: OnboardingLang) => dispatch({ type: "lang", lang });

  /** Özet onaylanınca profil ve kurulum yazılır; akış ilk göreve geçer. */
  const save = useCallback(
    async (markdown: string) => {
      if (saving) return;
      setSaving(true);
      setSaveError(null);
      const a = state.answers;
      // Kurulumda olmayan rol yazılmaz (sunucu 400 verir); ekip altıdan azsa yalnız var olanlar.
      const roles = ROLES.filter((r) => r in setup.teamNames);
      try {
        if (markdown.trim() && !skipProfile) await saveProfile(markdown, existing.etag);
        await patchSetup({
          ownerName: a.ownerName.trim(),
          addressAs: a.addressAs.trim(),
          language: a.lang,
          teamNames: Object.fromEntries(roles.map((r) => [r, a.teamNames[r].trim()])),
          usageGoals: a.usageGoals,
          onboardingDone: true,
        });
        go({ type: "next" });
      } catch (e) {
        if (e instanceof ProfileConflictError) {
          setSkipProfile(true);
          setSaveError("conflict");
        } else setSaveError("failed");
      } finally {
        setSaving(false);
      }
    },
    [existing.etag, go, saving, setup.teamNames, skipProfile, state.answers],
  );

  const skipAll = async () => {
    try {
      await patchSetup({ onboardingDone: true });
    } catch {
      // kaydedilemese de kapanır; bir sonraki açılışta yeniden çıkar
    }
    onClose({ reload: false });
  };

  const openWorkspace = () => {
    const task = state.answers.firstTask.trim();
    // İlk görev koordinatör kutusuna taslak olarak düşer (?yaz=); gönderme kullanıcıda.
    onClose({
      reload: document.documentElement.lang !== state.answers.lang,
      ...(task ? { to: `/?yaz=${encodeURIComponent(task)}` } : {}),
    });
  };

  const step = state.step;
  const ok = canAdvance(state) && (step !== "chat" || chatReady);
  const hero = step === "welcome" || step === "tour" || step === "done";
  const ownFooter = step === "summary";

  // Enter: ilerle (çok satırlı alanlar, düğmeler ve sohbet kendi davranışını korur).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing || e.shiftKey) return;
      const t = e.target as HTMLElement;
      if (t.tagName === "TEXTAREA" || t.tagName === "BUTTON" || t.isContentEditable) return;
      if (step === "done" || step === "summary") return;
      if (step === "chat" && !chatReady) return;
      e.preventDefault();
      if (ok) go({ type: "next" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, ok, step, chatReady]);

  const panelKey =
    step === "prefs"
      ? `prefs-${state.prefIndex}`
      : step === "tour"
        ? `tour-${state.tourIndex}`
        : step;
  const address = state.answers.addressAs.trim() || state.answers.ownerName.trim();

  return (
    <div
      className="ob-root"
      role="dialog"
      aria-modal="true"
      aria-label={s.welcome.title}
      lang={state.answers.lang}
      data-step={step}
    >
      <div className="ob-drag" aria-hidden />
      <header className="ob-top">
        <div className="ob-brand" aria-hidden>
          <span className="ob-brand-mark">
            <MensynMark px={24} />
          </span>
          Mensyn
        </div>
        <div className="ob-top-actions">
          <div className="ob-seg" role="radiogroup" aria-label={s.langLabel}>
            {(["en", "tr"] as const).map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={state.answers.lang === l}
                onClick={() => setLang(l)}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          {step !== "done" && step !== "first-task" && (
            <button type="button" className="ob-link" onClick={() => void skipAll()}>
              {s.skip}
            </button>
          )}
        </div>
      </header>

      {hero ? (
        <main className={`ob-hero${leaving ? " is-leaving" : ""}`}>
          <div className={`ob-hero-inner dir-${state.direction}`} key={panelKey}>
            {step === "welcome" && <WelcomePanel s={s} onStart={() => go({ type: "next" })} />}
            {step === "tour" && (
              <TourPanel
                s={s}
                index={state.tourIndex}
                onNext={() => go({ type: "next" })}
                onBack={() => go({ type: "back" })}
              />
            )}
            {step === "done" && (
              <DonePanel
                s={s}
                address={address}
                names={ROLES.map((r) => state.answers.teamNames[r])}
                hasTask={state.answers.firstTask.trim().length > 0}
                onOpen={openWorkspace}
              />
            )}
          </div>
        </main>
      ) : (
        <div className="ob-shell">
          <Rail state={state} s={s} onGoto={(st) => go({ type: "goto", step: st })} />
          <main className="ob-main">
            <div className={`ob-scroll${leaving ? " is-leaving" : ""}`}>
              <div className={`ob-step dir-${state.direction}`} key={panelKey}>
                {step === "name" && <NamePanel state={state} s={s} dispatch={dispatch} />}
                {step === "goals" && <GoalsPanel state={state} s={s} dispatch={dispatch} />}
                {step === "prefs" && <PrefsPanel state={state} s={s} dispatch={dispatch} />}
                {step === "about" && <AboutPanel state={state} s={s} dispatch={dispatch} />}
                {step === "tools" && (
                  <ToolsPanel state={state} s={s} dispatch={dispatch} programs={programs} />
                )}
                {step === "team" && <TeamPanel state={state} s={s} dispatch={dispatch} />}
                {step === "chat" && (
                  <ChatPanel
                    answers={state.answers}
                    existingProfile={existing.markdown}
                    port={port}
                    s={s}
                    onProfile={(md) => {
                      setProfile(md);
                      setChatReady(true);
                    }}
                  />
                )}
                {step === "summary" && (
                  <SummaryPanel
                    s={s}
                    profile={profile ?? existing.markdown}
                    saving={saving}
                    error={saveError}
                    onFix={() => go({ type: "goto", step: "goals" })}
                    onSave={(md) => void save(md)}
                    onBack={() => go({ type: "back" })}
                  />
                )}
                {step === "first-task" && (
                  <FirstTaskPanel state={state} s={s} dispatch={dispatch} />
                )}
              </div>
            </div>
            {!ownFooter && (
              <footer className="ob-foot">
                <button
                  type="button"
                  className="ob-btn ob-btn-ghost"
                  onClick={() => go({ type: "back" })}
                  disabled={step === "first-task"}
                >
                  <ArrowLeft size={15} strokeWidth={2} aria-hidden />
                  {s.back}
                </button>
                <div className="ob-foot-right">
                  <span className={`ob-kbd-hint${ok ? "" : " is-off"}`} aria-hidden>
                    <CornerDownLeft size={12} strokeWidth={2} />
                    {s.enterHint}
                  </span>
                  <button
                    type="button"
                    className="ob-btn ob-btn-primary"
                    disabled={!ok}
                    onClick={() => go({ type: "next" })}
                  >
                    {s.next}
                    <ArrowRight size={15} strokeWidth={2} aria-hidden />
                  </button>
                </div>
              </footer>
            )}
          </main>
          <Canvas state={state} s={s} programs={programs.statuses} />
        </div>
      )}
    </div>
  );
}
