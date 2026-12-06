// Beyin dosyasının geçmişi: sağ panelde güne göre gruplu sürüm listesi (mesaj, kısa hash, kişi, saat);
// seçilen sürüm ortada bugünkü hâliyle fark olarak açılır, "Bu sürüme dön" iki adımlı onayla geri alır.
"use client";

import { Archive, GitCommitHorizontal, RotateCcw, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { HistoryEntry, HistoryKind } from "@workspace/shared/brain-files";
import { DiffView } from "@/components/chat/diff-display";
import { BrainMarkdown, type LinkResolver } from "./brain-markdown";
import { Button } from "@/components/ui/button";
import { lineDifference } from "@/lib/diff";
import { clockTime, dateTime } from "@/lib/format";
import { local } from "@/lib/language";
import { brainText } from "@/lib/strings-brain";
import { cn } from "@/lib/utils";
import { groupByDay } from "./brain-shared";

export function HistoryPanel({
  entries,
  kind,
  selected,
  onSelect,
  onClose,
}: {
  entries: HistoryEntry[] | null;
  kind: HistoryKind;
  selected: string | null;
  onSelect: (rev: string) => void;
  onClose: () => void;
}) {
  const t = brainText;
  const groups = useMemo(
    () => (entries ? groupByDay(entries, { today: t.today, yesterday: t.yesterday }, local()) : []),
    [entries, t.today, t.yesterday],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-beyin-gecmis>
      <div className="border-border-soft flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <h2 className="text-foreground min-w-0 flex-1 truncate text-[15px] font-semibold">
          {t.historyTitle}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label={t.closeHistory}
          title={t.closeHistory}
        >
          <X strokeWidth={1.75} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
        {kind === "backup" && (
          <p className="text-muted-foreground flex gap-2 px-2 pb-2 text-[12px] leading-[18px]">
            <Archive className="mt-0 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
            {t.historyBackupNote}
          </p>
        )}
        {entries === null ? (
          <div className="flex flex-col gap-2 px-2 pt-1" aria-busy>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="bg-muted h-12 animate-pulse rounded-lg" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="text-muted-foreground px-2 py-6 text-center text-[13px]">
            {t.historyEmpty}
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.label} className="mb-2">
              <h3 className="text-subtle-foreground flex h-7 items-center gap-2 px-2 text-[12px] font-medium">
                <GitCommitHorizontal className="size-3.5" strokeWidth={1.75} aria-hidden />
                {g.label}
              </h3>
              <ul className="flex flex-col gap-1">
                {g.items.map((e) => {
                  const isFirst = e === entries[0];
                  const active = selected === e.rev;
                  return (
                    <li key={e.rev}>
                      <button
                        type="button"
                        onClick={() => onSelect(e.rev)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2",
                          active
                            ? "bg-sidebar-active"
                            : "hover:bg-sidebar-hover active:bg-sidebar-active",
                        )}
                      >
                        <span className="flex min-w-0 items-start gap-2">
                          <span className="text-foreground line-clamp-2 min-w-0 flex-1 text-[13px] leading-5 font-medium">
                            {e.message || t.backupEntry}
                          </span>
                          {isFirst && kind === "git" && (
                            <span className="border-border-soft text-muted-foreground mt-0 shrink-0 rounded-full border px-2 text-[12px] leading-[18px]">
                              {t.current}
                            </span>
                          )}
                        </span>
                        <span className="text-subtle-foreground flex min-w-0 items-center gap-2 text-[12px] leading-[18px]">
                          {kind === "git" && (
                            <span className="font-mono text-[12px]">{e.short}</span>
                          )}
                          {kind === "git" && e.author && <span aria-hidden>·</span>}
                          {e.author && <span className="truncate">{e.author}</span>}
                          <span aria-hidden>·</span>
                          <span className="shrink-0 tabular-nums">{clockTime(e.date)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

/** Seçilen sürüm: bugünkü hâliyle fark ya da o sürümün okunur hâli; geri al iki adımlı. */
export function VersionView({
  entry,
  oldText,
  prevText,
  kind,
  current,
  busy,
  onRestore,
  onClose,
  resolve,
  onOpen,
}: {
  entry: HistoryEntry;
  oldText: string | null;
  /** Bir önceki kayıttaki içerik (ilk kayıtta ""); yüklenirken null. */
  prevText: string | null;
  kind: HistoryKind;
  current: string;
  busy: boolean;
  onRestore: () => void;
  onClose: () => void;
  resolve: LinkResolver;
  onOpen: (id: string) => void;
}) {
  const t = brainText;
  // Git'te varsayılan "bu kayıtta değişen" (GitHub commit görünümü); yedekte "o günden bu yana".
  const views =
    kind === "git" ? (["commit", "since", "text"] as const) : (["since", "text"] as const);
  const [view, setView] = useState<"commit" | "since" | "text">(views[0]);
  const label = { commit: t.thisSave, since: t.compareCurrent, text: t.read };
  const [confirming, setConfirming] = useState(false);
  const same =
    oldText !== null && oldText.replace(/\r\n/g, "\n") === current.replace(/\r\n/g, "\n");
  const base = view === "commit" ? prevText : oldText;
  const target = view === "commit" ? oldText : current;
  const n = base === null || target === null ? null : lineDifference(base, target);
  const norm = (x: string) => x.replace(/\r\n/g, "\n");
  const noChange = base !== null && target !== null && norm(base) === norm(target);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-[12px]">{t.versionOf(dateTime(entry.date))}</p>
          <h2 className="text-foreground mt-1 text-[16px] leading-6 font-semibold [overflow-wrap:anywhere]">
            {entry.message || t.backupEntry}
          </h2>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label={t.cancel}
          title={t.cancel}
        >
          <X strokeWidth={1.75} />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="bg-muted inline-flex h-8 rounded-lg p-1">
          {views.map((v) => (
            <button
              key={v}
              role="tab"
              type="button"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "h-6 rounded-md px-3 text-[13px] transition-colors duration-150",
                view === v
                  ? "bg-card text-foreground font-medium shadow-[0_0_0_1px_var(--border-soft)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label[v]}
            </button>
          ))}
        </div>
        {n && !noChange && view !== "text" && (
          <span className="text-[12px] tabular-nums">
            <span className="text-diff-add">{t.added(n.add)}</span>{" "}
            <span className="text-diff-del">{t.removed(n.del)}</span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {confirming ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirming(false)}
                disabled={busy}
              >
                {t.cancel}
              </Button>
              <Button variant="primary" size="sm" onClick={onRestore} disabled={busy}>
                <RotateCcw strokeWidth={1.75} aria-hidden />
                {busy ? t.saving : t.restoreConfirm}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirming(true)}
              disabled={same || oldText === null}
            >
              <RotateCcw strokeWidth={1.75} aria-hidden />
              {t.restore}
            </Button>
          )}
        </div>
      </div>
      {confirming && (
        <p className="text-muted-foreground -mt-2 text-right text-[12px]">{t.restoreHint}</p>
      )}

      {oldText === null || (view !== "text" && (base === null || target === null)) ? (
        <div className="bg-muted h-40 animate-pulse rounded-lg" aria-busy />
      ) : view !== "text" ? (
        noChange ? (
          <p className="text-muted-foreground border-border-soft rounded-lg border px-4 py-6 text-center text-[13px]">
            {view === "commit" ? t.noChangeInSave : t.noDiff}
          </p>
        ) : (
          <DiffView eski={base!} yeni={target!} tam />
        )
      ) : (
        <BrainMarkdown text={oldText} resolve={resolve} onOpen={onOpen} />
      )}
    </div>
  );
}
