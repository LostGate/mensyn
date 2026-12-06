"use client";
// Son adım: koordinatörle kısa sohbet (/sohbet?kip=onboarding). Koordinatör eksikleri sorar, sonra
// profili yazar. Ulaşılamazsa profil cevaplardan yerelde yazılır (fallbackProfile); akış takılmaz.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Check, CircleAlert, Loader2 } from "lucide-react";
import {
  onboardingPath,
  wsAddress,
  type OnboardingChatMessage,
  type OnboardingServerMessage,
} from "@workspace/shared";
import {
  answersSummary,
  ensureProfileHeading,
  fallbackProfile,
  type Answers,
} from "@/lib/onboarding/flow";
import { StepHead } from "./panels";
import type { OnboardingStrings } from "./strings";
import { MensynMark } from "@/components/mensyn-mark";

const TURN_TIMEOUT_MS = 100_000;

export type ChatStatus = "waiting" | "answering" | "ready" | "offline";

function askCoordinator(
  port: number,
  payload: object,
): Promise<{ text: string; profile: string | null }> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsAddress(window.location, port, onboardingPath()));
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("timeout"));
    }, TURN_TIMEOUT_MS);
    const done = () => {
      clearTimeout(timer);
      ws.close();
    };
    ws.onopen = () => ws.send(JSON.stringify(payload));
    ws.onerror = () => {
      done();
      reject(new Error("ws error"));
    };
    ws.onclose = () => {
      clearTimeout(timer);
      reject(new Error("closed"));
    };
    ws.onmessage = (e) => {
      done();
      try {
        const m = JSON.parse(String(e.data)) as OnboardingServerMessage;
        if (m.t === "reply") resolve({ text: m.text, profile: m.profile });
        else reject(new Error(m.message));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
  });
}

export function ChatPanel({
  answers,
  existingProfile,
  port,
  s,
  onProfile,
}: {
  answers: Answers;
  existingProfile: string;
  port: number;
  s: OnboardingStrings;
  onProfile: (markdown: string) => void;
}) {
  const [history, setHistory] = useState<OnboardingChatMessage[]>([]);
  const [status, setStatus] = useState<ChatStatus>("waiting");
  const [profile, setProfile] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const started = useRef(false);

  const finishWith = useCallback(
    (md: string) => {
      setProfile(md);
      onProfile(md);
      setStatus((st) => (st === "offline" ? st : "ready"));
    },
    [onProfile],
  );

  const turn = useCallback(
    async (next: OnboardingChatMessage[], finish = false) => {
      setStatus("waiting");
      try {
        const r = await askCoordinator(port, {
          t: "turn",
          lang: answers.lang,
          answers: answersSummary(answers),
          existingProfile,
          history: next,
          ...(finish ? { finish: true } : {}),
        });
        const withReply = r.text ? [...next, { role: "assistant" as const, text: r.text }] : next;
        setHistory(withReply);
        if (r.profile) finishWith(ensureProfileHeading(r.profile, answers));
        else setStatus("answering");
      } catch {
        setStatus("offline");
        finishWith(
          fallbackProfile(answers, existingProfile, new Date().toISOString().slice(0, 10)),
        );
      }
    },
    [answers, existingProfile, port, finishWith],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void turn([]);
  }, [turn]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
    if (status === "answering") input.current?.focus({ preventScroll: true });
  }, [history, status, profile]);

  const send = () => {
    const text = draft.trim();
    if (!text || status !== "answering") return;
    setDraft("");
    const next = [...history, { role: "user" as const, text }];
    setHistory(next);
    void turn(next);
  };

  const finishing = status === "waiting" && history.some((m) => m.role === "user");
  return (
    <div className="ob-panel ob-panel-chat">
      <StepHead kicker={s.sections.profile} title={s.chat.title} body={s.chat.body} />
      <div className="ob-chat ob-in" style={{ "--d": 3 } as React.CSSProperties} ref={log}>
        {history.map((m, i) => (
          <div key={i} className={`ob-msg is-${m.role}`}>
            {m.role === "assistant" && (
              <span className="ob-brand-mark is-sm" aria-hidden>
                <MensynMark px={16} />
              </span>
            )}
            <p>{m.text}</p>
          </div>
        ))}
        {status === "waiting" && (
          <div className="ob-msg is-assistant" aria-label={s.chat.thinking}>
            <span className="ob-brand-mark is-sm is-pulse" aria-hidden>
              <MensynMark px={16} animate />
            </span>
            <p className="ob-typing">
              {finishing ? (
                s.chat.writing
              ) : (
                <>
                  <i />
                  <i />
                  <i />
                </>
              )}
            </p>
          </div>
        )}
      </div>
      {profile ? (
        <p
          className={`ob-chat-status ob-in${status === "offline" ? " is-warn" : " is-ok"}`}
          role="status"
        >
          {status === "offline" ? (
            <CircleAlert size={14} strokeWidth={2} aria-hidden />
          ) : (
            <Check size={14} strokeWidth={2} aria-hidden />
          )}
          {status === "offline" ? s.chat.offline : s.chat.ready}
        </p>
      ) : (
        <>
          <div className="ob-chat-input">
            <textarea
              ref={input}
              rows={1}
              value={draft}
              placeholder={s.chat.placeholder}
              disabled={status !== "answering"}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  send();
                }
              }}
            />
            <button
              type="button"
              className="ob-send"
              aria-label={s.chat.send}
              disabled={!draft.trim() || status !== "answering"}
              onClick={send}
            >
              {status === "waiting" ? (
                <Loader2 size={15} className="ob-spin" />
              ) : (
                <ArrowUp size={16} strokeWidth={2} />
              )}
            </button>
          </div>
          <button
            type="button"
            className="ob-link ob-chat-skip"
            disabled={status === "waiting"}
            onClick={() => void turn(history, true)}
          >
            {s.chat.skip}
          </button>
        </>
      )}
    </div>
  );
}
