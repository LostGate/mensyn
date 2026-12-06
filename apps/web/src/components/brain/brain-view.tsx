// Beyin sayfası (2026-12-05): solda arama + kategori ağacı, ortada dosyanın okunur hâli; "Düzenle" yerinde
// düzenleme açar (geniş ekranda yan yana önizleme, dar ekranda Yaz | Önizleme). Kaydet yedek alır ve
// commit'ler; dosya açıkken dışarıda değişirse (ekip, Ayarlar > Profil) okuma modunda sessizce yenilenir,
// düzenleme modunda uyarı şeridi çıkar ve üzerine yazmak ancak açık seçimle olur. Telefonda liste ve
// dosya ayrı ekran; seçili dosya adreste (?dosya=), geri tuşu çalışır.
"use client";

import {
  ArrowLeft,
  Archive,
  Eye,
  FileText,
  GitCommitHorizontal,
  History,
  Pencil,
  TriangleAlert,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  BrainFile,
  BrainFileEntry,
  HistoryEntry,
  SearchHit,
} from "@workspace/shared/brain-files";
import { DiffView } from "@/components/chat/diff-display";
import { Button } from "@/components/ui/button";
import { relativeTime } from "@/lib/format";
import { brainText } from "@/lib/strings-brain";
import { cn } from "@/lib/utils";
import { BrainMarkdown } from "./brain-markdown";
import { HistoryPanel, VersionView } from "./brain-history";
import { brainApi, makeResolver } from "./brain-shared";
import { BrainTree } from "./brain-tree";

type FileState = { id: string | null; file: BrainFile | null; status: "ok" | "notfound" | "error" };
type External = { id: string; markdown: string; version: string };
type Toast = { text: string; tone: "ok" | "warn" } | null;

const POLL_MS = 4000;

function errorText(data: unknown): string {
  const code = (data as { error?: string } | null)?.error;
  const e = brainText.errors as Record<string, string>;
  return (code && e[code]) || e.network!;
}

function Segmented({
  value,
  onChange,
  items,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  items: { id: string; label: string; icon?: React.ReactNode }[];
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn("bg-muted inline-flex h-8 shrink-0 rounded-lg p-1", className)}
    >
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          type="button"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={cn(
            "inline-flex h-6 items-center gap-2 rounded-md px-3 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 [&_svg]:size-3.5",
            value === it.id
              ? "bg-card text-foreground font-medium shadow-[0_0_0_1px_var(--border-soft)]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {it.icon}
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function BrainView({
  initialFiles,
  initialFile,
}: {
  initialFiles: BrainFileEntry[];
  initialFile: BrainFile | null;
}) {
  const t = brainText;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedId = params.get("dosya");

  const [files, setFiles] = useState(initialFiles);
  // Açık dosya: adresteki kimlikle eşleşmiyorsa yükleniyor demektir (durum türetilir, efekt yalnız getirir).
  const [fs, setFs] = useState<FileState>({
    id: selectedId,
    file: initialFile,
    status: initialFile ? "ok" : "notfound",
  });
  const [tick, setTick] = useState(0);
  const file = selectedId && fs.id === selectedId ? fs.file : null;
  const load: "home" | "loading" | FileState["status"] = !selectedId
    ? "home"
    : fs.id !== selectedId
      ? "loading"
      : fs.status;
  const putFile = useCallback((f: BrainFile) => setFs({ id: f.id, file: f, status: "ok" }), []);
  // Düzenleme, dış değişiklik, seçili sürüm ve geçmiş dosya kimliğine bağlı: başka dosyaya geçince kendiliğinden düşer.
  const [editing, setEditing] = useState<string | null>(null);
  const mode: "read" | "edit" = file && editing === file.id ? "edit" : "read";
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [editTab, setEditTab] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [externalS, setExternal] = useState<External | null>(null);
  const external = externalS && file && externalS.id === file.id ? externalS : null;
  const [showTheirs, setShowTheirs] = useState(false);
  const [pendingNav, setPendingNav] = useState<string | null | undefined>(undefined);
  const [toast, setToast] = useState<Toast>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyS, setHistoryS] = useState<{ id: string; entries: HistoryEntry[] } | null>(null);
  const history = historyS && file && historyS.id === file.id ? historyS.entries : null;
  const [revS, setRevS] = useState<{ id: string; rev: string } | null>(null);
  const rev = revS && file && revS.id === file.id ? revS.rev : null;
  const setRev = (r: string | null) => setRevS(r && file ? { id: file.id, rev: r } : null);
  const [revText, setRevText] = useState<string | null>(null);
  // Seçilen kaydın bir öncekindeki içerik ("bu kayıtta ne değişti"); ilk kayıtta boş metin.
  const [prevText, setPrevText] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ term: string; hits: SearchHit[] } | null>(null);
  const term = query.trim();
  const hits = term ? (results?.hits ?? null) : null;
  const searching = !!term && results?.term !== term;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);

  const dirty = mode === "edit" && file !== null && draft !== file.markdown;
  const entry = files.find((f) => f.id === (file?.id ?? selectedId));
  const resolve = useMemo(() => makeResolver(files, file?.id ?? null), [files, file?.id]);

  const flash = useCallback((text: string, tone: "ok" | "warn" = "ok") => {
    setToast({ text, tone });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), toast.tone === "warn" ? 8000 : 2800);
    return () => clearTimeout(h);
  }, [toast]);

  const refreshTree = useCallback(async () => {
    const r = await brainApi.tree();
    if (r.ok) setFiles(r.data.files);
  }, []);

  const loadHistory = useCallback(async (id: string) => {
    const r = await brainApi.history(id);
    setHistoryS({ id, entries: r.ok ? r.data.entries : [] });
  }, []);

  // Adresteki dosyayı getir (ilk boyamada sunucudan geldi; yine de bir kez tazelenir, aynıysa dokunulmaz).
  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    void brainApi.file(selectedId).then((r) => {
      if (!alive) return;
      setFs((cur) => {
        if (r.ok) {
          if (cur.id === selectedId && cur.file?.version === r.data.version) return cur;
          return { id: selectedId, file: r.data, status: "ok" };
        }
        return { id: selectedId, file: null, status: r.status === 404 ? "notfound" : "error" };
      });
    });
    return () => {
      alive = false;
    };
  }, [selectedId, tick]);

  // Başka dosyaya geçince başa kaydır.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [file?.id]);

  // Geçmiş paneli açıkken dosya değişince geçmişi tazele.
  const fileId = file?.id ?? null;
  useEffect(() => {
    if (!historyOpen || !fileId) return;
    let alive = true;
    void brainApi.history(fileId).then((r) => {
      if (alive) setHistoryS({ id: fileId, entries: r.ok ? r.data.entries : [] });
    });
    return () => {
      alive = false;
    };
  }, [historyOpen, fileId]);

  // Dış değişiklik: açık dosyanın sürümünü yokla (sekme görünürken) ve pencereye dönünce.
  const latest = useRef({ file, mode, saving, external });
  useEffect(() => {
    latest.current = { file, mode, saving, external };
  });
  useEffect(() => {
    if (!file) return;
    const id = file.id;
    let alive = true;
    const check = async () => {
      if (document.visibilityState !== "visible" || latest.current.saving) return;
      const r = await brainApi.file(id);
      const cur = latest.current;
      if (!alive || !r.ok || !cur.file || cur.file.id !== id || cur.saving) return;
      if (r.data.version === cur.file.version) return;
      if (cur.mode === "edit") {
        if (cur.external?.version !== r.data.version)
          setExternal({ id, markdown: r.data.markdown, version: r.data.version });
        return;
      }
      putFile(r.data);
      flash(t.externalReloaded);
      void refreshTree();
    };
    const h = setInterval(check, POLL_MS);
    window.addEventListener("focus", check);
    return () => {
      alive = false;
      clearInterval(h);
      window.removeEventListener("focus", check);
    };
  }, [file?.id, flash, putFile, refreshTree, t.externalReloaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Arama: yazmayı 180 ms bekler, önceki isteği iptal eder.
  useEffect(() => {
    if (!term) return;
    const ac = new AbortController();
    const h = setTimeout(() => {
      void brainApi.search(term, ac.signal).then((r) => {
        if (!ac.signal.aborted) setResults({ term, hits: r.ok ? r.data.hits : [] });
      });
    }, 180);
    return () => {
      clearTimeout(h);
      ac.abort();
    };
  }, [term]);

  // Kaydedilmemiş taslakla sayfadan çıkma uyarısı.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  const go = useCallback(
    (id: string | null) => {
      const href = id ? `${pathname}?dosya=${encodeURIComponent(id)}` : pathname;
      router.push(href, { scroll: false });
    },
    [pathname, router],
  );

  const open = useCallback(
    (id: string | null) => {
      if (id === selectedId && mode === "read") return;
      if (dirty) {
        setPendingNav(id);
        return;
      }
      setEditing(null);
      go(id);
    },
    [dirty, go, mode, selectedId],
  );

  const startEdit = () => {
    if (!file?.editable) return;
    setDraft(file.markdown);
    setNote("");
    setSaveError(null);
    setExternal(null);
    setShowTheirs(false);
    setRev(null);
    setEditing(file.id);
    setEditTab("write");
    requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
  };

  const cancelEdit = useCallback(() => {
    if (dirty) {
      setPendingNav(selectedId);
      return;
    }
    setEditing(null);
    setExternal(null);
    setSaveError(null);
  }, [dirty, selectedId]);

  const discard = () => {
    const target = pendingNav;
    setPendingNav(undefined);
    setEditing(null);
    setExternal(null);
    setSaveError(null);
    if (target !== undefined && target !== selectedId) go(target);
  };

  const save = useCallback(
    async (force = false) => {
      if (!file || saving) return;
      const version = force && external ? external.version : file.version;
      setSaving(true);
      setSaveError(null);
      const r = await brainApi.save(file.id, draft, version, note);
      setSaving(false);
      if (!r.ok) {
        const d = r.data as {
          error?: string;
          current?: { markdown: string; version: string };
        } | null;
        if (r.status === 409 && d?.current) {
          setExternal({ id: file.id, ...d.current });
          return;
        }
        setSaveError(errorText(d));
        return;
      }
      putFile({ ...file, markdown: r.data.markdown, version: r.data.version, mtime: Date.now() });
      setEditing(null);
      setExternal(null);
      if (r.data.warning) flash(t.commitWarning(r.data.warning), "warn");
      else flash(r.data.commit ? t.savedCommit(r.data.commit) : t.saved);
      void refreshTree();
      if (historyOpen) void loadHistory(file.id);
    },
    [draft, external, file, flash, historyOpen, loadHistory, note, putFile, refreshTree, saving, t],
  );

  // Kısayollar: Ctrl+S kaydet, Esc vazgeç (düzenlemede).
  useEffect(() => {
    if (mode !== "edit") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save(false);
      } else if (e.key === "Escape" && pendingNav === undefined) {
        e.preventDefault();
        cancelEdit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, save, cancelEdit, pendingNav]);

  const selectRev = async (r: string) => {
    if (!file) return;
    setRev(r);
    setRevText(null);
    setPrevText(null);
    const i = history?.findIndex((h) => h.rev === r) ?? -1;
    const older = i >= 0 ? history?.[i + 1] : undefined;
    const [res, prev] = await Promise.all([
      brainApi.at(file.id, r),
      older ? brainApi.at(file.id, older.rev) : Promise.resolve(null),
    ]);
    setRevText(res.ok ? res.data.markdown : "");
    setPrevText(prev && prev.ok ? prev.data.markdown : "");
    body.current?.scrollTo({ top: 0 });
  };

  const restore = async () => {
    if (!file || !rev) return;
    setRestoring(true);
    const r = await brainApi.revert(file.id, rev, file.version);
    setRestoring(false);
    if (!r.ok) {
      const d = r.data as { current?: { markdown: string; version: string } } | null;
      if (r.status === 409 && d?.current) {
        putFile({ ...file, markdown: d.current.markdown, version: d.current.version });
        flash(t.externalReloaded, "warn");
      } else flash(errorText(r.data), "warn");
      return;
    }
    putFile({ ...file, markdown: r.data.markdown, version: r.data.version, mtime: Date.now() });
    setRev(null);
    setRevText(null);
    flash(r.data.commit ? `${t.restored} · ${r.data.commit}` : t.restored);
    void loadHistory(file.id);
    void refreshTree();
  };

  const repoNote = (() => {
    if (!file) return null;
    if (file.history === "backup") return { icon: Archive, text: t.repoBackup };
    const parts = file.id.split("/");
    const isProfile =
      file.category === "identity" && /owner-profile|profil/i.test(parts.at(-1) ?? "");
    const base = file.category === "projects" ? t.repoProject(parts[1] ?? "") : t.repoBrain;
    return { icon: GitCommitHorizontal, text: isProfile ? `${t.profileNote} ${base}` : base };
  })();

  const crumbs = entry
    ? [t.categories[entry.category], ...(entry.folder ? entry.folder.split("/") : []), entry.name]
    : [];
  const recent = useMemo(() => [...files].sort((a, b) => b.mtime - a.mtime).slice(0, 12), [files]);
  const lineCount = file
    ? file.markdown.split("\n").length - (file.markdown.endsWith("\n") ? 1 : 0)
    : 0;
  const revEntry = rev ? history?.find((h) => h.rev === rev) : undefined;

  /* ── Parçalar ────────────────────────────────────────────────────────────────────────── */

  const home = (
    <div className="mx-auto w-full max-w-[720px] px-8 pt-10 pb-16 mobil:px-4 mobil:pt-4">
      <h1 className="text-foreground font-serif text-[28px] leading-9 font-medium tracking-[-0.01em] mobil:hidden">
        {t.title}
      </h1>
      <p className="text-muted-foreground mt-2 text-[15px] leading-[22px] mobil:mt-0">
        {t.description}
      </p>
      <h2 className="text-foreground mt-8 mb-2 text-[13px] font-semibold">{t.recent}</h2>
      {recent.length === 0 ? (
        <p className="text-muted-foreground py-6 text-[13px]">{t.homeEmpty}</p>
      ) : (
        <ul className="border-border-soft divide-border-soft divide-y overflow-hidden rounded-[var(--radius-card)] border">
          {recent.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => open(f.id)}
                className="hover:bg-muted/60 active:bg-muted flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 mobil:py-3"
              >
                <FileText
                  className="text-subtle-foreground size-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="text-foreground block truncate text-[15px] leading-5 font-medium">
                    {f.title}
                  </span>
                  <span className="text-muted-foreground block truncate text-[12px] leading-[18px]">
                    {t.categories[f.category]}
                    {f.folder ? ` / ${f.folder}` : ""}
                  </span>
                </span>
                <span
                  className="text-subtle-foreground shrink-0 text-[12px] tabular-nums"
                  suppressHydrationWarning
                >
                  {relativeTime(new Date(f.mtime).toISOString())}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const stateBox = (title: string, retry?: boolean) => (
    <div className="mx-auto flex max-w-[720px] flex-col items-center px-8 py-20 text-center">
      <p className="text-foreground text-[15px] font-medium">{title}</p>
      {retry && selectedId && (
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => {
            setFs((cur) => ({ ...cur, id: null }));
            setTick((n) => n + 1);
          }}
        >
          {t.retry}
        </Button>
      )}
    </div>
  );

  const discardBar = pendingNav !== undefined && (
    <div
      role="alertdialog"
      aria-label={t.discardTitle}
      className="border-status-waiting/40 bg-card mx-auto mb-4 flex w-full max-w-[720px] flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-[13px]"
    >
      <TriangleAlert
        className="text-status-waiting size-4 shrink-0"
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="text-foreground min-w-0 flex-1 font-medium">{t.discardTitle}</span>
      <Button variant="ghost" size="sm" onClick={() => setPendingNav(undefined)} autoFocus>
        {t.keepEditing}
      </Button>
      <Button variant="danger" size="sm" onClick={discard}>
        {t.discardConfirm}
      </Button>
    </div>
  );

  const externalBar = external && mode === "edit" && (
    <div
      className="border-status-waiting/40 bg-card mb-4 flex flex-col gap-2 rounded-xl border px-4 py-3 text-[13px]"
      role="status"
    >
      <div className="flex items-start gap-3">
        <TriangleAlert
          className="text-status-waiting mt-1 size-4 shrink-0"
          strokeWidth={1.75}
          aria-hidden
        />
        <p className="text-foreground min-w-0 flex-1 leading-5">{t.externalChangeEditing}</p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setShowTheirs((v) => !v)}>
          {showTheirs ? t.hideTheirs : t.showTheirs}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (!file) return;
            putFile({ ...file, markdown: external.markdown, version: external.version });
            setDraft(external.markdown);
            setExternal(null);
            setShowTheirs(false);
          }}
        >
          {t.loadTheirs}
        </Button>
        <Button variant="outline" size="sm" onClick={() => void save(true)} disabled={saving}>
          {t.saveAnyway}
        </Button>
      </div>
      {showTheirs && <DiffView eski={draft} yeni={external.markdown} />}
    </div>
  );

  const editor = file && (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-[1400px] shrink-0 flex-col px-6 pt-4 mobil:px-3 mobil:pt-3">
        {discardBar}
        {externalBar}
        {saveError && (
          <p role="alert" className="text-status-error mb-3 text-[13px]">
            {saveError}
          </p>
        )}
        <div className="flex items-center gap-2 pb-3">
          <Segmented
            className="@min-[1040px]:hidden"
            value={editTab}
            onChange={(v) => setEditTab(v as "write" | "preview")}
            items={[
              { id: "write", label: t.write, icon: <Pencil strokeWidth={1.75} aria-hidden /> },
              { id: "preview", label: t.preview, icon: <Eye strokeWidth={1.75} aria-hidden /> },
            ]}
          />
          <label className="ml-auto flex min-w-0 flex-1 items-center justify-end @min-[1040px]:ml-0 @min-[1040px]:justify-start">
            <span className="sr-only">{t.noteLabel}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              placeholder={t.notePlaceholder}
              className="border-border-input bg-input placeholder:text-muted-foreground focus:border-border-strong focus:ring-ring/25 h-8 w-full max-w-[420px] min-w-0 rounded-lg border px-3 text-[13px] outline-none focus:ring-2 mobil:h-10 mobil:text-[16px]"
            />
          </label>
          <span className="text-subtle-foreground hidden shrink-0 text-[12px] masaustu:inline">
            {t.shortcuts}
          </span>
        </div>
      </div>
      <div className="mx-auto grid min-h-0 w-full max-w-[1400px] flex-1 grid-cols-1 gap-4 px-6 pb-4 @min-[1040px]:grid-cols-2 mobil:px-3 mobil:pb-3">
        <textarea
          ref={textarea}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          aria-label={t.write}
          data-beyin-editor
          className={cn(
            "border-border-input bg-input focus:border-border-strong focus:ring-ring/20 min-h-0 w-full resize-none rounded-[var(--radius-card)] border px-4 py-3 font-(family-name:--font-geist-mono) text-[13px] font-normal leading-[1.65] outline-none focus:ring-2 mobil:text-[16px]",
            editTab === "preview" && "@max-[1039px]:hidden",
          )}
        />
        <div
          className={cn(
            "border-border-soft min-h-0 overflow-y-auto rounded-[var(--radius-card)] border px-6 py-5 mobil:px-4",
            editTab === "write" && "@max-[1039px]:hidden",
          )}
          aria-label={t.preview}
        >
          <BrainMarkdown text={draft} resolve={resolve} onOpen={() => {}} />
        </div>
      </div>
    </div>
  );

  const reader = file && (
    <div className="mx-auto w-full max-w-[720px] px-8 pt-6 pb-20 mobil:px-4 mobil:pt-3">
      {discardBar}
      {rev && revEntry ? (
        <VersionView
          entry={revEntry}
          oldText={revText}
          prevText={prevText}
          kind={file.history}
          current={file.markdown}
          busy={restoring}
          onRestore={() => void restore()}
          onClose={() => setRev(null)}
          resolve={resolve}
          onOpen={open}
        />
      ) : (
        <>
          {repoNote && (
            <p className="text-subtle-foreground mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[18px]">
              <repoNote.icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>{repoNote.text}</span>
              <span aria-hidden>·</span>
              <span className="tabular-nums">{t.lines(lineCount)}</span>
              <span aria-hidden>·</span>
              <span suppressHydrationWarning>
                {t.changedAgo(relativeTime(new Date(file.mtime).toISOString()))}
              </span>
            </p>
          )}
          {!file.editable ? (
            <p className="text-muted-foreground text-[15px]">{t.tooLarge}</p>
          ) : file.markdown.trim() ? (
            <BrainMarkdown
              text={file.markdown}
              resolve={resolve}
              onOpen={open}
              title={entry?.title}
            />
          ) : (
            <p className="text-muted-foreground text-[15px]">{t.empty}</p>
          )}
        </>
      )}
    </div>
  );

  const headerActions = file && (
    <div className="flex shrink-0 items-center gap-2">
      {mode === "edit" ? (
        <>
          <Button variant="ghost" size="sm" onClick={cancelEdit} disabled={saving}>
            {t.cancel}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void save(false)}
            disabled={saving || !dirty}
            data-beyin-kaydet
          >
            {saving ? t.saving : t.save}
          </Button>
        </>
      ) : (
        <>
          <Segmented
            className="mobil:hidden"
            value="read"
            onChange={(v) => v === "edit" && startEdit()}
            items={[
              { id: "read", label: t.read, icon: <Eye strokeWidth={1.75} aria-hidden /> },
              { id: "edit", label: t.edit, icon: <Pencil strokeWidth={1.75} aria-hidden /> },
            ]}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="masaustu:hidden size-11"
            onClick={startEdit}
            disabled={!file.editable}
            aria-label={t.edit}
            title={t.edit}
          >
            <Pencil strokeWidth={1.75} />
          </Button>
          <Button
            variant={historyOpen ? "secondary" : "ghost"}
            size="icon-sm"
            className="mobil:size-11"
            onClick={() => {
              setHistoryOpen((v) => !v);
              setRev(null);
            }}
            aria-label={t.history}
            aria-pressed={historyOpen}
            data-beyin-gecmis-dugme
            title={t.history}
          >
            <History strokeWidth={1.75} />
          </Button>
        </>
      )}
    </div>
  );

  const showFile = !!selectedId;

  return (
    <div className="relative flex min-h-0 flex-1" data-beyin>
      {/* Sol: arama + ağaç. Telefonda dosya açıkken gizli. */}
      <aside
        className={cn(
          "border-border-soft bg-background flex w-[288px] shrink-0 flex-col border-r mobil:w-full mobil:border-r-0",
          showFile && "mobil:hidden",
        )}
      >
        <BrainTree
          files={files}
          activeId={selectedId}
          onOpen={open}
          query={query}
          setQuery={setQuery}
          hits={hits}
          searching={searching}
          recent={recent.slice(0, 5)}
        />
        {/* Telefonda liste ekranının altında son değişenler. */}
      </aside>

      {/* Orta: dosya. Telefonda liste ekranındayken gizli. */}
      <section className={cn("flex min-w-0 flex-1 flex-col", !showFile && "mobil:hidden")}>
        {showFile && (
          <header className="border-border-soft flex h-12 shrink-0 items-center gap-2 border-b pr-3 pl-6 mobil:h-14 mobil:pl-1">
            <button
              type="button"
              onClick={() => open(null)}
              aria-label={t.back}
              className="text-foreground hover:bg-muted masaustu:hidden flex size-11 shrink-0 items-center justify-center rounded-lg"
            >
              <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden />
            </button>
            <nav
              aria-label="breadcrumb"
              className="flex min-w-0 flex-1 items-center gap-2 text-[13px]"
            >
              {crumbs.map((c, i) => {
                const last = i === crumbs.length - 1;
                return (
                  <span
                    key={i}
                    className={cn("flex min-w-0 items-center gap-2", !last && "mobil:hidden")}
                  >
                    {i > 0 && (
                      <span aria-hidden className="text-subtle-foreground mobil:hidden">
                        /
                      </span>
                    )}
                    <span
                      className={cn(
                        "truncate",
                        last
                          ? "text-foreground font-medium mobil:text-[15px]"
                          : "text-muted-foreground max-w-[160px]",
                      )}
                      aria-current={last ? "page" : undefined}
                    >
                      {c}
                    </span>
                  </span>
                );
              })}
              {dirty && (
                <span
                  className="bg-status-waiting size-1.5 shrink-0 rounded-full"
                  aria-hidden
                  title={t.discardTitle}
                />
              )}
            </nav>
            {headerActions}
          </header>
        )}
        <div className="flex min-h-0 flex-1">
          <div
            ref={body}
            className={cn("min-w-0 flex-1", mode === "edit" ? "flex flex-col" : "overflow-y-auto")}
          >
            {!showFile ? (
              home
            ) : load === "loading" ? (
              <div className="mx-auto flex max-w-[720px] flex-col gap-3 px-8 pt-8" aria-busy>
                <div className="bg-muted h-8 w-2/3 animate-pulse rounded-lg" />
                <div className="bg-muted h-4 w-full animate-pulse rounded" />
                <div className="bg-muted h-4 w-5/6 animate-pulse rounded" />
              </div>
            ) : load === "notfound" ? (
              stateBox(t.notFound)
            ) : load === "error" ? (
              stateBox(t.loadFailed, true)
            ) : mode === "edit" ? (
              editor
            ) : (
              reader
            )}
          </div>
          {/* Sağ: geçmiş. Telefonda tam ekran katman. */}
          {showFile && historyOpen && file && mode === "read" && (
            <aside className="border-border-soft bg-background flex w-[340px] shrink-0 flex-col border-l mobil:absolute mobil:inset-0 mobil:z-20 mobil:w-full mobil:border-l-0">
              <HistoryPanel
                entries={history}
                kind={file.history}
                selected={rev}
                onSelect={(r) => {
                  void selectRev(r);
                  // Telefonda sürüm seçilince panel kapanır, fark tam ekran görünür.
                  if (window.matchMedia("(max-width: 767px)").matches) setHistoryOpen(false);
                }}
                onClose={() => {
                  setHistoryOpen(false);
                  setRev(null);
                }}
              />
            </aside>
          )}
        </div>
      </section>

      {toast && (
        <div
          role="status"
          className={cn(
            "bg-primary text-primary-foreground pointer-events-none absolute bottom-5 left-1/2 z-30 max-w-[min(560px,calc(100%-32px))] -translate-x-1/2 rounded-lg px-4 py-2 text-[13px] leading-5 shadow-[0_4px_16px_rgba(0,0,0,0.12)] animate-in fade-in slide-in-from-bottom-1 duration-200",
            toast.tone === "warn" && "bg-card text-foreground border-status-waiting/50 border",
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
