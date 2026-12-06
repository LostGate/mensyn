"use client";

// Mesaj işlemleri (Claude Code düzeni): kullanıcı balonunun altında kopyala ve düzenle, cevabın altında
// kopyala ve yeniden üret. Düzenleme balonu yerinde yazı alanına çevirir; gönderince konuşma o mesajdan
// öncesine sarılır.
import { Pencil, RotateCw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ChatItem } from "@workspace/shared";
import { clockTime } from "@/lib/format";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { MessageAttachments } from "./attachments";
import { CopyButton } from "./copy-button";

const t = lazy(() => texts.sohbet);

const operationButton =
  "text-muted-foreground hover:bg-muted hover:text-foreground basilir inline-flex size-7 items-center justify-center rounded-lg disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground";

/** Üstüne gelince ya da içinde odak varken beliren işlem satırı; `hep`: her zaman görünür. */
const operationLine = (always: boolean) =>
  cn(
    "flex h-7 items-center gap-1 font-sans transition-opacity duration-(--sure-orta) ease-(--s-egri)",
    always
      ? "opacity-100"
      : "opacity-0 group-hover/mesaj:opacity-100 group-focus-within/mesaj:opacity-100",
  );

function Editor({
  first,
  onCancel,
  onSend,
}: {
  first: string;
  onCancel: () => void;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState(first);
  const field = useRef<HTMLTextAreaElement>(null);
  const autoResize = () => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  };
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    autoResize();
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const sendable = text.trim().length > 0;
  return (
    <div
      data-mesaj-duzenle
      className="bg-bubble border-border-input focus-within:border-border-strong flex w-full flex-col gap-2 rounded-xl border p-3 font-sans transition-colors duration-(--sure-hizli) ease-out"
    >
      <textarea
        ref={field}
        value={text}
        rows={1}
        aria-label={t.duzenle}
        onChange={(e) => {
          setText(e.target.value);
          autoResize();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (sendable) onSend(text.trim());
          }
        }}
        className="text-foreground w-full resize-none bg-transparent px-1 text-[15px] leading-6 outline-none"
      />
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground min-w-0 flex-1 truncate px-1 text-[12px] leading-4">
          {t.editNote}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="hover:bg-muted text-foreground-soft basilir h-8 shrink-0 rounded-lg px-3 text-[13px] font-medium"
        >
          {t.iptal}
        </button>
        <button
          type="button"
          disabled={!sendable}
          onClick={() => onSend(text.trim())}
          className="bg-foreground text-background basilir h-8 shrink-0 rounded-lg px-3 text-[13px] font-medium hover:opacity-85 disabled:opacity-40 disabled:hover:opacity-40"
        >
          {t.gonder}
        </button>
      </div>
    </div>
  );
}

export function UserMessage({
  oge: item,
  editable,
  onEdit,
}: {
  oge: Extract<ChatItem, { kind: "kullanici" }>;
  /** Mesaj güncel oturumda: düzenlenip yeniden gönderilebilir. */
  editable: boolean;
  onEdit: (id: string, text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className="flex flex-col items-end gap-2">
        <MessageAttachments items={item.attachments ?? []} />
        <Editor
          first={item.text}
          onCancel={() => setEditing(false)}
          onSend={(text) => {
            setEditing(false);
            onEdit(item.id, text);
          }}
        />
      </div>
    );
  }
  return (
    <div className="group/mesaj flex flex-col items-end gap-1">
      <MessageAttachments items={item.attachments ?? []} />
      {item.text && (
        <div
          data-kullanici-balonu
          className="bg-bubble text-foreground w-fit max-w-[85%] rounded-xl px-4 py-3 font-sans text-[15px] leading-6 break-words whitespace-pre-wrap"
        >
          {item.text}
        </div>
      )}
      <div data-mesaj-islemleri className={operationLine(false)}>
        <span className="text-subtle-foreground px-1 text-[12px] tabular-nums">
          {item.voice ? `${t.arrivedByVoice} · ` : ""}
          {clockTime(item.at)}
        </span>
        {item.text && <CopyButton text={item.text} />}
        {editable && item.text && (
          <button
            type="button"
            data-duzenle
            onClick={() => setEditing(true)}
            aria-label={t.duzenle}
            title={t.duzenle}
            className={operationButton}
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Biten cevabın altı: kopyala, (son cevapta) yeniden üret, saat. */
export function AnswerOperations({
  metin: text,
  zaman: time,
  son: last,
  onRegenerate,
}: {
  metin: string;
  zaman: string;
  /** Konuşmanın son cevabı: satır hep görünür. */
  son: boolean;
  /** Verilmezse düğme çıkmaz (eski oturumdaki cevap ya da son cevap değil). */
  onRegenerate?: () => void;
}) {
  return (
    <div data-mesaj-islemleri className={cn("-ml-1.5", operationLine(last))}>
      <CopyButton text={text} />
      {onRegenerate && (
        <button
          type="button"
          data-yeniden-uret
          onClick={onRegenerate}
          aria-label={t.regenerate}
          title={t.regenerate}
          className={operationButton}
        >
          <RotateCw className="size-3.5" />
        </button>
      )}
      <span className="text-subtle-foreground px-2 text-[12px] tabular-nums">
        {clockTime(time)}
      </span>
    </div>
  );
}
