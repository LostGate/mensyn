"use client";

// Soru: metin, bağlam, tek tıkla seçenekler ve serbest cevap (PLAN 8, ekran 5).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { texts } from "@/lib/strings";
import { KindIcon, ProjectChip, ToneBadge } from "./status";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Textarea } from "./ui/textarea";

export interface QuestionCardProps {
  id: string;
  question: string;
  options: string[];
  urgent: boolean;
  taskId: string;
  taskTitle: string;
  projectName: string;
  projectColor: string;
  when: string;
}

export function QuestionCard(props: QuestionCardProps) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const send = async (value: string) => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/questions/${props.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answer: value.trim() }),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.refresh();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <Card className="border-foreground/20 p-4">
      <div className="flex items-center gap-2.5">
        <KindIcon kind="soru" />
        <span className="text-[13px] font-medium">{texts.sections.sorular}</span>
        <span className="text-subtle-foreground text-xs">·</span>
        <ProjectChip name={props.projectName} color={props.projectColor} />
        <span className="ml-auto flex items-center gap-2">
          {props.urgent && <ToneBadge tone="waiting">{texts.soru.urgent}</ToneBadge>}
          <span className="text-subtle-foreground text-xs tabular-nums">{props.when}</span>
        </span>
      </div>
      <Link
        href={`/gorev/${props.taskId}`}
        className="text-muted-foreground hover:text-foreground mt-3 block truncate text-xs"
      >
        {props.taskTitle}
      </Link>
      <p className="mt-1.5 text-[16px] leading-relaxed whitespace-pre-line">{props.question}</p>
      {props.options.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5">
          {props.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={busy}
              onClick={() => void send(o)}
              className="hover:bg-muted transition-soft w-full rounded-xl border px-3.5 py-2 text-left text-sm transition-colors disabled:opacity-50"
            >
              {o}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-end gap-2">
        <Textarea
          rows={1}
          value={answer}
          disabled={busy}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(answer);
            }
          }}
          placeholder={texts.soru.answerPlaceholder}
          className="min-h-9 py-2 text-sm"
        />
        <Button
          variant="primary"
          onClick={() => void send(answer)}
          disabled={busy || !answer.trim()}
        >
          {texts.soru.gonder}
        </Button>
      </div>
      {error && <p className="text-status-error mt-2 text-xs">{texts.soru.hata}</p>}
    </Card>
  );
}
