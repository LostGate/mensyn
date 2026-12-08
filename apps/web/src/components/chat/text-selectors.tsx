"use client";

// Yazı kutusunun altındaki ve içindeki seçiciler (Claude Code düzeni): `+` menüsü (dosya ekle, komutlar,
// dosya an) ve "Derin düşün" anahtarı. Model ve izin kipi seçilmez (koordinatör Opus 5.5'te sabit).
import { AtSign, Brain, Paperclip, Plus, SquareSlash } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSettings } from "@workspace/shared";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { DropdownMenu } from "./dropdown-menu";

const t = lazy(() => texts.sohbet);

/** Alt satırdaki düz yazı düğmesi: çerçevesiz, üstüne gelince hafif zemin. */
const footerButton =
  "basilir text-muted-foreground hover:text-foreground hover:bg-muted aria-expanded:bg-muted aria-expanded:text-foreground inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[13px] leading-5 font-medium disabled:hover:bg-transparent disabled:hover:text-muted-foreground";

function useDropdown() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return { acik: open, setOpen, anchor, kapat: close };
}

/** `+`: dosya ya da fotoğraf ekle, komut menüsünü aç, dosya an. */
export function AttachmentMenu({
  onFiles,
  onCommand,
  onFileMention,
  fileSelectRef,
}: {
  onFiles: (f: File[]) => void;
  /** Yazı kutusuna `/` yazar (komut menüsü açılır). */
  onCommand: () => void;
  /** Yazı kutusuna `@` yazar (dosya menüsü açılır). */
  onFileMention: () => void;
  /** Kısayol (Ctrl+U) dosya seçiciyi buradan açar. */
  fileSelectRef: React.RefObject<(() => void) | null>;
}) {
  const { acik: open, setOpen, anchor, kapat: close } = useDropdown();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    fileSelectRef.current = () => input.current?.click();
    return () => {
      fileSelectRef.current = null;
    };
  }, [fileSelectRef]);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <button
        ref={anchor}
        type="button"
        data-ek-menusu
        aria-label={t.attachmentMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t.attachmentMenu}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="basilir text-foreground-soft hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground inline-flex size-8 shrink-0 items-center justify-center rounded-lg"
      >
        <Plus className="size-[18px]" />
      </button>
      <DropdownMenu
        acik={open}
        kapat={close}
        anchor={anchor}
        etiket={t.attachmentMenu}
        ogeler={[
          {
            id: "dosya",
            etiket: t.addFile,
            icon: <Paperclip className="size-4" />,
            shortcut: "Ctrl+U",
          },
          {
            id: "komut",
            etiket: t.komutlar,
            icon: <SquareSlash className="size-4" />,
            shortcut: "/",
          },
          { id: "an", etiket: t.fileMoment, icon: <AtSign className="size-4" />, shortcut: "@" },
        ]}
        onSelect={(id) => {
          if (id === "dosya") input.current?.click();
          else if (id === "komut") onCommand();
          else onFileMention();
        }}
      />
    </>
  );
}

/**
 * "Derin düşün": koordinatör turları açıkken high, kapalıyken medium effort ile çalışır (yazılı ve
 * sesli). Seçim sunucuda saklanır; ayarlar gelene dek düğme kapalı görünür ve basılamaz.
 */
export function DeepThinkToggle({
  ayarlar: settings,
  onChange,
}: {
  ayarlar: ChatSettings | undefined;
  onChange: (deepThink: boolean) => void;
}) {
  const on = settings?.deepThink === true;
  return (
    <button
      type="button"
      data-derin-dusun={on ? "acik" : "kapali"}
      aria-pressed={on}
      title={on ? t.deepThinkOn : t.deepThinkOff}
      disabled={!settings}
      onClick={() => onChange(!on)}
      className={cn(footerButton, on && "bg-muted text-foreground hover:bg-muted")}
    >
      <Brain
        className={cn("size-4", on ? "text-foreground" : "opacity-80")}
        strokeWidth={1.5}
        aria-hidden
      />
      <span className={on ? "text-foreground" : "text-foreground-soft"}>{t.deepThink}</span>
    </button>
  );
}
