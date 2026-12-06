"use client";

// Yazı kutusunun üstünde açılan öneri listesi: `/` yazınca komutlar, `@` yazınca dosyalar. Odak yazı
// kutusunda kalır; ok tuşları, Enter/Tab ve Esc yazı kutusunun tuş işleyicisinden yönetilir.
import { File, Folder } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ChatFile, ChatCommand } from "@workspace/shared";
import { splitPath } from "@/lib/text-trigger";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.sohbet);

export type Suggestion = { tur: "komut"; komut: ChatCommand } | { tur: "dosya"; dosya: ChatFile };

export const suggestionValue = (o: Suggestion) => (o.tur === "komut" ? o.komut.name : o.dosya.path);

export function SuggestionMenu({
  tur: type,
  oneriler: suggestions,
  etkin: active,
  loading,
  onActive,
  onSelect,
}: {
  tur: "komut" | "dosya";
  oneriler: Suggestion[];
  etkin: number;
  /** Dosya araması sürüyor (liste henüz gelmedi). */
  loading: boolean;
  onActive: (i: number) => void;
  onSelect: (o: Suggestion) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // Klavyeyle gezinirken vurgulu satır görünür kalır.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[data-etkin]")?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      data-oneri-menusu={type}
      // Tıklama yazı kutusunun odağını almasın.
      onMouseDown={(e) => e.preventDefault()}
      className="bg-popover border-popover-border shadow-pop s-menu-gir absolute inset-x-0 bottom-[calc(100%+8px)] z-30 flex flex-col overflow-hidden rounded-xl border font-sans"
    >
      <div className="text-foreground/70 px-3 pt-2 pb-1 text-[12px] leading-4 font-medium">
        {type === "komut" ? t.komutlar : t.fileList}
      </div>
      <div
        ref={list}
        role="listbox"
        aria-label={type === "komut" ? t.komutlar : t.fileList}
        className="flex max-h-64 flex-col overflow-x-hidden overflow-y-auto p-1 pt-0"
      >
        {suggestions.length === 0 ? (
          <div className="text-foreground/70 px-2 py-2 text-[13px] leading-5">
            {loading ? t.searching : type === "komut" ? t.noCommand : t.noFile}
          </div>
        ) : (
          suggestions.map((o, i) => {
            const part = o.tur === "dosya" ? splitPath(o.dosya.path) : null;
            return (
              <button
                key={suggestionValue(o)}
                type="button"
                role="option"
                aria-selected={i === active}
                data-etkin={i === active || undefined}
                tabIndex={-1}
                onPointerMove={() => i !== active && onActive(i)}
                onClick={() => onSelect(o)}
                className={cn(
                  "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[14px] leading-5",
                  "data-[etkin]:bg-popover-hover transition-colors duration-(--sure-hizli) ease-out",
                )}
              >
                {o.tur === "komut" ? (
                  <>
                    <span className="text-foreground shrink-0 font-medium">/{o.komut.name}</span>
                    {o.komut.hint && (
                      <span className="text-foreground/70 shrink-0 text-[13px]">
                        {o.komut.hint}
                      </span>
                    )}
                    <span className="text-foreground/70 min-w-0 flex-1 truncate text-[13px]">
                      {o.komut.description}
                    </span>
                  </>
                ) : (
                  <>
                    {o.dosya.folder ? (
                      <Folder className="text-foreground/70 size-4 shrink-0" aria-hidden />
                    ) : (
                      <File className="text-foreground/70 size-4 shrink-0" aria-hidden />
                    )}
                    <span className="text-foreground shrink-0 font-medium">{part!.ad}</span>
                    {/* Uzun yolda baş kısım kesilir: dosyaya yakın klasörler görünür kalır. */}
                    <span
                      dir="rtl"
                      className="text-foreground/70 min-w-0 flex-1 truncate text-left text-[13px]"
                    >
                      <bdi>{part!.klasor}</bdi>
                    </span>
                  </>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
