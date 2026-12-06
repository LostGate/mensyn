"use client";

// Ayarlar > Profil: owner-profile.md'nin tamamı düzenlenir (`/api/profile`). Kaydet açıkça basılır
// (Ctrl+S); sunucu doğrular ve eskisini yedekler. Arada dosya değişmişse (ekip ret ekledi) çakışma
// bildirilir, taslak kaybolmaz. Bölüm düğmeleri metinde o başlığa kaydırır.
import { AlertCircle, RotateCcw } from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RichInline } from "@/components/rich-text";
import { Button } from "@/components/ui/button";
import { settingsText } from "@/lib/strings-settings";
import { cn } from "@/lib/utils";
import { SaveIndicator, SectionHeader, Segmented, useSaveState } from "./controls";

interface Loaded {
  markdown: string;
  etag: string | null;
}

type Problem = { kind: "conflict" } | { kind: "error"; message: string } | null;

export interface ProfileDraft {
  dirty: boolean;
  save: () => Promise<boolean>;
}

async function fetchProfile(): Promise<Loaded> {
  const r = await fetch("/api/profile", { cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  const { markdown } = (await r.json()) as { markdown: string };
  return { markdown, etag: r.headers.get("etag") };
}

/** `## Başlık` satırları ve metindeki konumları. */
function headings(md: string): { title: string; offset: number }[] {
  const out: { title: string; offset: number }[] = [];
  let offset = 0;
  for (const line of md.split("\n")) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) out.push({ title: m[1]!, offset });
    offset += line.length + 1;
  }
  return out;
}

/** Textarea içinde bir konumun dikey yerini ölçer (satır kayması dahil): görünmez ayna öğe. */
function offsetTop(ta: HTMLTextAreaElement, offset: number): number {
  const cs = getComputedStyle(ta);
  const mirror = document.createElement("div");
  for (const k of [
    "fontFamily",
    "fontSize",
    "lineHeight",
    "letterSpacing",
    "paddingLeft",
    "paddingRight",
    "paddingTop",
    "borderLeftWidth",
    "borderRightWidth",
    "tabSize",
  ] as const) {
    mirror.style[k] = cs[k];
  }
  Object.assign(mirror.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    boxSizing: "border-box",
    width: `${ta.clientWidth}px`,
    top: "0",
    left: "-9999px",
  });
  mirror.textContent = ta.value.slice(0, offset);
  const marker = document.createElement("span");
  marker.textContent = "​";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const top = marker.offsetTop;
  mirror.remove();
  return top;
}

export function ProfileSection({
  onDraftChange,
}: {
  onDraftChange: (d: ProfileDraft | null) => void;
}) {
  const t = settingsText.profile;
  const s = settingsText.sections.profile;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [problem, setProblem] = useState<Problem>(null);
  const [saveState, track] = useSaveState();
  const ta = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const apply = useCallback((l: Loaded) => {
    setLoaded(l);
    setDraft(l.markdown);
    setProblem(null);
    setLoadError(false);
  }, []);

  const load = useCallback(() => {
    fetchProfile().then(apply, () => setLoadError(true));
  }, [apply]);

  useEffect(() => {
    let off = false;
    fetchProfile().then(
      (l) => !off && apply(l),
      () => !off && setLoadError(true),
    );
    return () => {
      off = true;
    };
  }, [apply]);

  const dirty = loaded !== null && draft !== loaded.markdown;

  const save = useCallback(async (): Promise<boolean> => {
    if (!loaded || draft === loaded.markdown) return true;
    setProblem(null);
    let failure: Problem = null;
    const ok = await track(
      (async () => {
        const r = await fetch("/api/profile", {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            ...(loaded.etag ? { "if-match": loaded.etag } : {}),
          },
          body: JSON.stringify({ markdown: draft }),
        });
        const body = (await r.json().catch(() => ({}))) as {
          markdown?: string;
          error?: string;
          code?: string;
        };
        if (!r.ok) {
          failure =
            r.status === 409
              ? { kind: "conflict" }
              : { kind: "error", message: body.error ?? settingsText.saveFailed };
          throw new Error(String(r.status));
        }
        const markdown = body.markdown ?? draft;
        setLoaded({ markdown, etag: r.headers.get("etag") });
        setDraft(markdown);
      })(),
    );
    if (!ok) setProblem(failure ?? { kind: "error", message: settingsText.saveFailed });
    return ok;
  }, [draft, loaded, track]);

  // Sayfa kapanırken kaydedilmemiş taslak sorulsun diye üst bileşen durumu bilir.
  useEffect(() => {
    onDraftChange({ dirty, save });
  }, [dirty, save, onDraftChange]);
  useEffect(() => () => onDraftChange(null), [onDraftChange]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  const sections = useMemo(() => headings(draft), [draft]);
  const lineCount = useMemo(
    () => draft.split("\n").length - (draft.endsWith("\n") ? 1 : 0),
    [draft],
  );

  const jump = (i: number) => {
    const h = sections[i];
    if (!h) return;
    if (mode === "preview") {
      previewRef.current
        ?.querySelector<HTMLElement>(`[data-heading="${i}"]`)
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const el = ta.current;
    if (!el) return;
    el.scrollTo({ top: Math.max(0, offsetTop(el, h.offset) - 12), behavior: "smooth" });
    el.focus({ preventScroll: true });
    el.setSelectionRange(h.offset, h.offset);
  };

  // Önizlemeden düzenlemeye dönünce imleç görünür yerde kalsın.
  useLayoutEffect(() => {
    if (mode === "edit") ta.current?.focus({ preventScroll: true });
  }, [mode]);

  return (
    <div className="flex h-full min-h-0 flex-col" data-settings-profile>
      <SectionHeader
        title={s.title}
        lead={s.lead}
        aside={
          loaded && (
            <div className="flex shrink-0 items-center gap-2">
              {saveState !== "idle" ? (
                <SaveIndicator state={saveState} />
              ) : (
                <span className="text-muted-foreground text-[13px] leading-5">
                  {dirty ? t.unsaved : t.upToDate}
                </span>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={!dirty}
                onClick={() => setDraft(loaded.markdown)}
              >
                {t.discard}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!dirty || saveState === "saving"}
                onClick={() => void save()}
              >
                {t.save}
              </Button>
            </div>
          )
        }
      />

      {loadError && (
        <div className="text-muted-foreground flex items-center gap-3 text-[14px]">
          {settingsText.loadFailed}
          <Button variant="outline" size="sm" onClick={load}>
            {settingsText.retry}
          </Button>
        </div>
      )}
      {!loaded && !loadError && (
        <div
          className="bg-muted h-[60vh] animate-pulse rounded-xl"
          aria-label={settingsText.loading}
        />
      )}

      {loaded && (
        <>
          {problem && (
            <div
              role="alert"
              className="border-status-error/40 bg-status-error/10 text-foreground mb-4 flex items-center gap-3 rounded-xl border px-4 py-3 text-[14px] leading-5"
            >
              <AlertCircle className="text-status-error size-4 shrink-0" aria-hidden />
              <span className="flex-1">
                {problem.kind === "conflict" ? t.conflict : problem.message}
              </span>
              {problem.kind === "conflict" && (
                <Button variant="outline" size="sm" onClick={load}>
                  <RotateCcw aria-hidden />
                  {t.reload}
                </Button>
              )}
            </div>
          )}

          <div className="mb-3 flex items-center gap-3">
            <Segmented
              label={t.editorLabel}
              value={mode}
              onChange={setMode}
              options={[
                { id: "edit", label: t.edit },
                { id: "preview", label: t.preview },
              ]}
            />
            <nav
              aria-label={t.sectionsLabel}
              className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_calc(100%-40px),transparent)] pr-8"
            >
              {sections.map((h, i) => (
                <button
                  key={`${h.title}-${i}`}
                  type="button"
                  onClick={() => jump(i)}
                  className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring h-7 shrink-0 rounded-md px-2 text-[13px] leading-5 whitespace-nowrap outline-none focus-visible:ring-2"
                >
                  {h.title}
                </button>
              ))}
            </nav>
          </div>

          <div className="bg-card border-border relative min-h-0 flex-1 overflow-hidden rounded-xl border">
            {mode === "edit" ? (
              <textarea
                ref={ta}
                aria-label={t.editorLabel}
                value={draft}
                spellCheck={false}
                onChange={(e) => setDraft(e.target.value)}
                className="text-foreground-soft block h-full w-full resize-none bg-transparent px-5 py-4 font-mono text-[13px] leading-5 font-normal outline-none"
              />
            ) : (
              <div ref={previewRef} className="h-full overflow-y-auto px-6 py-5">
                <MarkdownPreview text={draft} />
              </div>
            )}
          </div>
          <div className="text-muted-foreground mt-2 flex items-center justify-between px-1 text-[13px] leading-5">
            <span>{t.saveHint}</span>
            <span className="tabular-nums">{t.lines(lineCount)}</span>
          </div>
        </>
      )}
    </div>
  );
}

/** Profilde geçen Markdown: başlıklar, maddeler, numaralı maddeler, paragraflar. HTML üretmez. */
function MarkdownPreview({ text }: { text: string }) {
  let headingIndex = -1;
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`l-${blocks.length}`}
        className={cn("mb-3 flex flex-col gap-2 pl-5", list.ordered ? "list-decimal" : "list-disc")}
      >
        {list.items.map((it, i) => (
          <li key={i} className="marker:text-subtle-foreground pl-1">
            <RichInline text={it} />
          </li>
        ))}
      </Tag>,
    );
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const h = /^(#{1,3})\s+(.+)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
    const num = /^\s*\d+\.\s+(.+)$/.exec(line);
    if (h) {
      flush();
      const level = h[1]!.length;
      if (level === 2) headingIndex += 1;
      blocks.push(
        <Fragment key={`h-${blocks.length}`}>
          {level === 1 ? (
            <h2 className="mb-3 font-serif text-[24px] leading-8 font-medium">{h[2]}</h2>
          ) : (
            <h3
              data-heading={level === 2 ? headingIndex : undefined}
              className={cn(
                "mt-6 mb-2 scroll-mt-4 font-medium",
                level === 2 ? "text-[15px] leading-6" : "text-[14px] leading-5",
              )}
            >
              {h[2]}
            </h3>
          )}
        </Fragment>,
      );
    } else if (bullet || num) {
      const ordered = !!num;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? num)![1]!);
    } else if (!line.trim()) {
      flush();
    } else {
      flush();
      blocks.push(
        <p key={`p-${blocks.length}`} className="text-foreground-soft mb-3">
          <RichInline text={line} />
        </p>,
      );
    }
  }
  flush();
  return <div className="max-w-[72ch] text-[14px] leading-[22px]">{blocks}</div>;
}
