"use client";

// Ayarlar sayfasının yapı taşları: bölüm başlığı, kart içinde satır (etiket + açıklama solda, denetim
// sağda), anahtar, iki seçenekli düğme grubu, yazınca kaydedilen metin alanı ve klavye tuşu.
import { Check, Loader2, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { settingsText } from "@/lib/strings-settings";
import { cn } from "@/lib/utils";

export function SectionHeader({
  title,
  lead,
  aside,
}: {
  title: string;
  lead: string;
  aside?: ReactNode;
}) {
  return (
    <header className="border-border mb-8 flex items-end gap-4 border-b pb-6">
      <div className="min-w-0 flex-1">
        <h1 className="font-serif text-[24px] leading-8 font-medium tracking-normal">{title}</h1>
        <p className="text-muted-foreground mt-1 text-[14px] leading-5">{lead}</p>
      </div>
      {aside}
    </header>
  );
}

/** Kart grubu: isteğe bağlı başlık, içinde satırlar (aralarında içten çizgi). */
export function Group({
  title,
  note,
  children,
}: {
  title?: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-10 last:mb-0">
      {title && <h2 className="mb-3 text-[15px] leading-6 font-medium">{title}</h2>}
      <div className="bg-card border-border divide-border rounded-xl border [&>*+*]:border-t">
        {children}
      </div>
      {note && <p className="text-muted-foreground mt-2 px-1 text-[13px] leading-5">{note}</p>}
    </section>
  );
}

export function Row({
  label,
  hint,
  htmlFor,
  children,
  leading,
  stack = false,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
  leading?: ReactNode;
  /** Denetim alta iner (dar metin alanı yerine tam genişlik). */
  stack?: boolean;
}) {
  const Etiket = htmlFor ? "label" : "div";
  const etiket = (
    <Etiket htmlFor={htmlFor} className="flex min-w-0 flex-1 flex-col gap-0">
      <span className="text-foreground text-[14px] leading-5">{label}</span>
      {hint && <span className="text-muted-foreground text-[13px] leading-5">{hint}</span>}
    </Etiket>
  );
  if (stack) {
    // Denetim etiketin altında, etiketle aynı sol kenardan başlar (simge kutucuğu varsa onun yanından).
    return (
      <div className="flex min-h-14 flex-col gap-3 px-4 py-3" data-settings-row>
        <div className="flex items-center gap-4">
          {leading}
          {etiket}
        </div>
        {children && (
          <div className={cn("flex items-center gap-2", leading && "pl-12")}>{children}</div>
        )}
      </div>
    );
  }
  return (
    <div className="flex min-h-14 items-center gap-4 px-4 py-3" data-settings-row>
      {leading}
      {etiket}
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "focus-visible:ring-ring relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ease-(--ease-out) outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-(--card) disabled:opacity-40",
        checked ? "bg-ring" : "bg-border-strong",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-(--ease-out)",
          checked && "translate-x-4",
        )}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: T;
  options: { id: T; label: string; lang?: string }[];
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="bg-muted flex shrink-0 rounded-lg p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          lang={o.lang}
          disabled={disabled}
          onClick={() => o.id !== value && onChange(o.id)}
          className={cn(
            "focus-visible:ring-ring h-7 rounded-md px-3 text-[13px] leading-5 font-medium transition-colors outline-none focus-visible:ring-2",
            value === o.id
              ? "bg-popover text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Kaydetme durumunu kısa süre gösterir (sağ üstte ya da satır sonunda). */
export function SaveIndicator({ state }: { state: SaveState }) {
  const t = settingsText;
  if (state === "idle") return null;
  return (
    <span
      role="status"
      className={cn(
        "animate-fade-in inline-flex items-center gap-2 text-[13px] leading-5",
        state === "error" ? "text-status-error" : "text-muted-foreground",
      )}
    >
      {state === "saving" && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {state === "saved" && <Check className="size-3.5" aria-hidden />}
      {state === "saving" ? t.saving : state === "saved" ? t.saved : t.saveFailed}
    </span>
  );
}

/** "Kaydedildi" yazısı bir süre sonra kaybolur. */
export function useSaveState(): [SaveState, (p: Promise<unknown>) => Promise<boolean>] {
  const [state, setState] = useState<SaveState>("idle");
  const zaman = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (zaman.current && clearTimeout(zaman.current)), []);
  const track = async (p: Promise<unknown>) => {
    if (zaman.current) clearTimeout(zaman.current);
    setState("saving");
    try {
      await p;
      setState("saved");
      zaman.current = setTimeout(() => setState("idle"), 1600);
      return true;
    } catch {
      setState("error");
      return false;
    }
  };
  return [state, track];
}

export const inputClass =
  "bg-background border-border-strong placeholder:text-subtle-foreground hover:border-(--subtle-foreground) focus:border-ring focus:ring-ring/25 h-8 rounded-lg border px-3 text-[14px] leading-5 outline-none transition-[border-color,box-shadow] focus:ring-2 aria-invalid:border-status-error";

/**
 * Metin alanı: Enter ya da odak çıkınca kaydeder, Esc eski değere döner. Boşluk kontrolü
 * `required` ile; geçersizse kaydetmez, alanın altında kısa uyarı.
 */
export function TextField({
  value,
  onSave,
  label,
  placeholder,
  required,
  requiredMessage,
  maxLength = 60,
  width = "w-64",
  validate,
}: {
  value: string;
  onSave: (v: string) => Promise<unknown>;
  label: string;
  placeholder?: string;
  required?: boolean;
  requiredMessage?: string;
  maxLength?: number;
  width?: string;
  /** Ek kural: hata metni dönerse kaydetmez ve metni alanın altında gösterir. */
  validate?: (v: string) => string | null;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [state, track] = useSaveState();
  const odakta = useRef(false);

  // Dışarıdan değer değişirse (kayıt sonrası, başka cihaz) ve kullanıcı yazmıyorsa alan güncellenir.
  useEffect(() => {
    if (!odakta.current) setDraft(value);
  }, [value]);

  const commit = async () => {
    const v = draft.trim();
    if (required && !v) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (v === value) {
      setDraft(v);
      setProblem(null);
      return;
    }
    const error = validate?.(v) ?? null;
    setProblem(error);
    if (error) return;
    const ok = await track(onSave(v));
    if (!ok) setDraft(value);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <SaveIndicator state={state} />
        <input
          id={id}
          aria-label={label}
          aria-invalid={invalid || !!problem || undefined}
          value={draft}
          placeholder={placeholder}
          maxLength={maxLength}
          spellCheck={false}
          onFocus={() => (odakta.current = true)}
          onChange={(e) => {
            setDraft(e.target.value);
            if (invalid && e.target.value.trim()) setInvalid(false);
            if (problem) setProblem(null);
          }}
          onBlur={() => {
            odakta.current = false;
            void commit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(value);
              setInvalid(false);
              setProblem(null);
              odakta.current = false;
              requestAnimationFrame(() =>
                (document.getElementById(id) as HTMLInputElement | null)?.blur(),
              );
            }
          }}
          className={cn(inputClass, width)}
        />
      </div>
      {invalid && requiredMessage && (
        <span role="alert" className="text-status-error text-[13px] leading-5">
          {requiredMessage}
        </span>
      )}
      {!invalid && problem && (
        <span role="alert" className="text-status-error text-[13px] leading-5">
          {problem}
        </span>
      )}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="bg-muted border-border text-foreground-soft inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-2 font-sans text-[12px] leading-4 font-medium">
      {children}
    </kbd>
  );
}

export function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((k, i) => (
        <Kbd key={`${k}-${i}`}>{k}</Kbd>
      ))}
    </span>
  );
}

/** Satırın solundaki simge kutucuğu (satırın ne olduğunu bir bakışta söyler). */
export function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span
      aria-hidden
      className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg"
    >
      <Icon className="size-4" strokeWidth={1.75} />
    </span>
  );
}
