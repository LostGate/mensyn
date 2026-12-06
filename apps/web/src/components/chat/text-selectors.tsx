"use client";

// Yazı kutusunun altındaki ve içindeki seçiciler (Claude Code düzeni): `+` menüsü (dosya ekle, komutlar,
// dosya an), model seçici ve izin kipi seçici. Seçimler oturumun gerçek ayarıdır (SohbetAyarlari).
import { AtSign, ChevronDown, Paperclip, Plus, SquareSlash } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_MODES, type ChatSettings, type ChatMode } from "@workspace/shared";
import { modelDisplayName } from "@/lib/team-models";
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

const selectedModel = (settings: ChatSettings) =>
  settings.models.find(
    (x) => x.value === settings.model || (x.resolved && x.resolved === settings.model),
  );

/** "claude-haiku-5-5" → "Haiku 5.5" (tarih eki atılır); kalıba uymayan kimlikte null. */
export function nameFromId(identity: string): string | null {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{6,})?$/.exec(identity);
  if (!m) return null;
  return `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
}

/** SDK'nın "Default (recommended)" satırı Türkçe yazılır; diğer adlar olduğu gibi. */
const DEFAULT = /^default/i;
const modelLineName = (name: string) => (DEFAULT.test(name) ? t.modelDefault : name);

/**
 * Düğmede görünen ad: adı belli bir satır seçiliyse o ad ("Haiku 5.5"); "Varsayılan" satırında gerçek
 * modelin adı ("Opus 5.5"), o da bilinmiyorsa satırın adı.
 */
export function selectedModelName(settings: ChatSettings | undefined, backup: string): string {
  if (!settings) return backup;
  const m = selectedModel(settings);
  if (m && !DEFAULT.test(m.name)) return m.name;
  const identity = m?.resolved ?? settings.model;
  if (identity.startsWith("claude-")) return nameFromId(identity) ?? modelDisplayName(identity) ?? backup;
  return m ? modelLineName(m.name) : (modelDisplayName(settings.model) ?? backup);
}

export function ModelSelector({
  ayarlar: settings,
  fallbackName,
  onSelect,
}: {
  ayarlar: ChatSettings | undefined;
  /** Ayarlar gelene dek gösterilen ad. */
  fallbackName: string;
  onSelect: (model: string) => void;
}) {
  const { acik: open, setOpen, anchor, kapat: close } = useDropdown();
  const name = selectedModelName(settings, fallbackName);
  const models = settings?.models ?? [];
  const selectedValue = settings ? selectedModel(settings)?.value : undefined;
  // Liste gelmediyse (eski sunucu, oturum açılıyor) yalnız etiket: seçilemeyen menü gösterilmez.
  if (models.length === 0) {
    return (
      <span data-model-etiketi={name} className={cn(footerButton, "pointer-events-none")}>
        {name}
      </span>
    );
  }
  return (
    <>
      <button
        ref={anchor}
        type="button"
        data-model-secici
        data-model-etiketi={name}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.selectModel}: ${name}`}
        title={t.modelHint}
        onClick={() => setOpen((v) => !v)}
        className={footerButton}
      >
        <span className="text-foreground-soft">{name}</span>
        <ChevronDown className="size-3.5 opacity-70" aria-hidden />
      </button>
      <DropdownMenu
        acik={open}
        kapat={close}
        anchor={anchor}
        alignment="sag"
        baslik={t.selectModel}
        etiket={t.selectModel}
        ogeler={models.map((m) => ({
          id: m.value,
          etiket: modelLineName(m.name),
          aciklama: m.description,
          selected: m.value === selectedValue,
        }))}
        onSelect={onSelect}
      />
    </>
  );
}

export function ModeSelector({
  ayarlar: settings,
  onSelect,
}: {
  ayarlar: ChatSettings | undefined;
  onSelect: (mode: ChatMode) => void;
}) {
  const { acik: open, setOpen, anchor, kapat: close } = useDropdown();
  if (!settings) return null;
  const mode = settings.mode;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        data-kip-secici={mode}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.kip}: ${t.modes[mode].ad}`}
        title={t.modeHint}
        onClick={() => setOpen((v) => !v)}
        className={footerButton}
      >
        <span className="text-foreground-soft">{t.modes[mode].ad}</span>
        <ChevronDown className="size-3.5 opacity-70" aria-hidden />
      </button>
      <DropdownMenu
        acik={open}
        kapat={close}
        anchor={anchor}
        alignment="sag"
        baslik={t.kip}
        etiket={t.kip}
        ogeler={CHAT_MODES.map((k) => ({
          id: k,
          etiket: t.modes[k].ad,
          aciklama: t.modes[k].aciklama,
          selected: k === mode,
        }))}
        onSelect={(id) => onSelect(id as ChatMode)}
      />
    </>
  );
}
