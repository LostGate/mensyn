// Beyin sayfasının sol paneli: üstte arama (Ctrl+K), altında kategori ağacı (klasörler iç içe, açık/kapalı
// durumu tarayıcıda saklanır). Arama yazılınca ağacın yerini sonuçlar alır: başlık, yol ve vurgulu parça.
"use client";

import { ChevronRight, FileText, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BrainCategory, BrainFileEntry, SearchHit } from "@workspace/shared/brain-files";
import { brainText } from "@/lib/strings-brain";
import { cn } from "@/lib/utils";
import { CATEGORY_ORDER, shortTitles } from "./brain-shared";

type Node = { folders: Map<string, Node>; files: BrainFileEntry[]; count: number };

function buildTree(files: BrainFileEntry[]): Map<BrainCategory, Node> {
  const out = new Map<BrainCategory, Node>();
  const empty = (): Node => ({ folders: new Map(), files: [], count: 0 });
  for (const f of files) {
    let node: Node = out.get(f.category) ?? empty();
    out.set(f.category, node);
    node.count++;
    for (const part of f.folder ? f.folder.split("/") : []) {
      const next: Node = node.folders.get(part) ?? empty();
      node.folders.set(part, next);
      next.count++;
      node = next;
    }
    node.files.push(f);
  }
  return out;
}

const STORE = "beyin-agac-acik";

function loadOpen(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null") as unknown;
    if (Array.isArray(v)) return new Set(v.filter((x): x is string => typeof x === "string"));
  } catch {
    // bozuk kayıt: varsayılan
  }
  return new Set(["identity", "recent"]);
}

/** Seçili dosyanın kategori ve klasör anahtarları (ağaçta açık olmalı). */
export function openKeysFor(f: BrainFileEntry | undefined): string[] {
  if (!f) return [];
  const keys: string[] = [f.category];
  let k: string = f.category;
  for (const part of f.folder ? f.folder.split("/") : []) keys.push((k = `${k}/${part}`));
  return keys;
}

const rowBase =
  "flex w-full min-w-0 items-center gap-2 rounded-lg text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

function FileRow({
  f,
  label,
  depth,
  active,
  onOpen,
}: {
  f: BrainFileEntry;
  label?: string;
  depth: number;
  active: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <button
      type="button"
      data-dosya={f.id}
      title={
        label && label !== f.title
          ? `${f.title}
${f.id}`
          : f.id
      }
      aria-current={active ? "page" : undefined}
      onClick={() => onOpen(f.id)}
      style={{ paddingLeft: `${8 + depth * 16}px` }}
      className={cn(
        rowBase,
        "h-8 pr-2 text-[13px] mobil:h-11 mobil:text-[15px]",
        active
          ? "bg-sidebar-active text-foreground font-medium"
          : "text-foreground-soft hover:bg-sidebar-hover hover:text-foreground active:bg-sidebar-active",
      )}
    >
      <FileText
        className={cn("size-4 shrink-0", active ? "text-foreground" : "text-subtle-foreground")}
        strokeWidth={1.5}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate">{label ?? f.title}</span>
    </button>
  );
}

function GroupRow({
  label,
  count,
  depth,
  open,
  strong,
  onToggle,
}: {
  label: string;
  count: number;
  depth: number;
  open: boolean;
  strong?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      style={{ paddingLeft: `${4 + depth * 16}px` }}
      className={cn(
        rowBase,
        "group h-8 pr-2 mobil:h-11",
        strong
          ? "text-foreground text-[13px] font-medium mobil:text-[15px]"
          : "text-foreground-soft text-[13px] mobil:text-[15px]",
        "hover:bg-sidebar-hover active:bg-sidebar-active",
      )}
    >
      <ChevronRight
        className={cn(
          "text-subtle-foreground size-3.5 shrink-0 transition-transform duration-150",
          open && "rotate-90",
        )}
        strokeWidth={2}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-subtle-foreground shrink-0 text-[12px] tabular-nums">{count}</span>
    </button>
  );
}

function Folder({
  node,
  path,
  depth,
  open,
  toggle,
  activeId,
  onOpen,
}: {
  node: Node;
  path: string;
  depth: number;
  open: Set<string>;
  toggle: (k: string) => void;
  activeId: string | null;
  onOpen: (id: string) => void;
}) {
  const folders = [...node.folders].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  const labels = shortTitles(node.files);
  const files = [...node.files].sort((a, b) =>
    labels.get(a.id)!.localeCompare(labels.get(b.id)!, "tr"),
  );
  return (
    <div className="relative">
      {/* İç içe seviyeler ince dikey kılavuz çizgisiyle (Linear/Obsidian kalıbı). */}
      {depth > 0 && (
        <span
          aria-hidden
          className="bg-border-soft absolute top-0 bottom-0 w-px"
          style={{ left: `${11 + (depth - 1) * 16}px` }}
        />
      )}
      {folders.map(([name, sub]) => {
        const k = `${path}/${name}`;
        const isOpen = open.has(k);
        return (
          <div key={k}>
            <GroupRow
              label={name}
              count={sub.count}
              depth={depth}
              open={isOpen}
              onToggle={() => toggle(k)}
            />
            {isOpen && (
              <Folder
                node={sub}
                path={k}
                depth={depth + 1}
                open={open}
                toggle={toggle}
                activeId={activeId}
                onOpen={onOpen}
              />
            )}
          </div>
        );
      })}
      {files.map((f) => (
        <FileRow
          key={f.id}
          f={f}
          label={labels.get(f.id)}
          depth={depth}
          active={f.id === activeId}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

/** Parçadaki eşleşmeleri vurgular. */
function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  marks.forEach(([a, b], i) => {
    if (a < at) return;
    out.push(text.slice(at, a));
    out.push(
      <mark key={i} className="bg-status-waiting/20 text-foreground rounded px-0">
        {text.slice(a, b)}
      </mark>,
    );
    at = b;
  });
  out.push(text.slice(at));
  return <>{out}</>;
}

export function BrainTree({
  files,
  activeId,
  onOpen,
  query,
  setQuery,
  hits,
  searching,
  recent,
}: {
  files: BrainFileEntry[];
  activeId: string | null;
  onOpen: (id: string) => void;
  query: string;
  setQuery: (q: string) => void;
  hits: SearchHit[] | null;
  searching: boolean;
  /** Telefonda listenin başında son değişenler (masaüstünde ana ekranda). */
  recent: BrainFileEntry[];
}) {
  const t = brainText;
  const tree = useMemo(() => buildTree(files), [files]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(["identity"]));
  const loaded = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const active = files.find((f) => f.id === activeId);

  // Saklanan açık klasörler + seçili dosyanın yolu.
  useEffect(() => {
    setOpen((cur) => {
      const next = new Set(loaded.current ? cur : loadOpen());
      loaded.current = true;
      for (const k of openKeysFor(active)) next.add(k);
      return next;
    });
  }, [active]);

  const toggle = (k: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      try {
        localStorage.setItem(STORE, JSON.stringify([...next]));
      } catch {
        // depolama kapalı: yalnız bu oturum
      }
      return next;
    });

  // Ctrl+K / ⌘K aramaya odaklanır.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pt-3 pb-2">
        <label className="border-border-input bg-input focus-within:border-border-strong focus-within:ring-ring/25 relative flex h-9 items-center gap-2 rounded-[var(--radius-input)] border px-3 transition-[border-color,box-shadow] duration-150 focus-within:ring-2 mobil:h-11">
          <Search
            className="text-subtle-foreground size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="sr-only">{t.search}</span>
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
              if (e.key === "Enter" && hits?.[0]) onOpen(hits[0].id);
            }}
            placeholder={t.search}
            className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-[13px] outline-none [&::-webkit-search-cancel-button]:hidden mobil:text-[16px]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
              aria-label={t.clearSearch}
              className="text-subtle-foreground hover:text-foreground hover:bg-muted -mr-1 flex size-6 items-center justify-center rounded-md"
            >
              <X className="size-3.5" strokeWidth={2} aria-hidden />
            </button>
          ) : (
            <kbd className="text-subtle-foreground border-border-soft hidden h-5 items-center rounded border px-2 font-sans text-[12px] masaustu:inline-flex">
              Ctrl K
            </kbd>
          )}
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4" data-beyin-agac>
        {query.trim() ? (
          <div aria-live="polite">
            <div className="text-muted-foreground flex h-7 items-center px-2 text-[12px]">
              {searching && !hits ? t.loading : hits ? t.resultCount(hits.length) : ""}
            </div>
            {hits && hits.length === 0 && (
              <div className="px-2 py-6 text-center">
                <p className="text-foreground text-[13px] font-medium">{t.noResults}</p>
                <p className="text-muted-foreground mt-1 text-[12px]">{t.noResultsHint}</p>
              </div>
            )}
            <ul className={cn("flex flex-col gap-1 transition-opacity", searching && "opacity-60")}>
              {hits?.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(h.id)}
                    aria-current={h.id === activeId ? "page" : undefined}
                    className={cn(
                      rowBase,
                      "flex-col items-stretch gap-1 px-2 py-2",
                      h.id === activeId
                        ? "bg-sidebar-active"
                        : "hover:bg-sidebar-hover active:bg-sidebar-active",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="text-foreground min-w-0 flex-1 truncate text-[13px] font-medium">
                        {h.title}
                      </span>
                      {h.inName && (
                        <span className="text-subtle-foreground shrink-0 text-[12px]">
                          {t.inName}
                        </span>
                      )}
                    </span>
                    <span className="text-subtle-foreground truncate text-[12px]">
                      {t.categories[h.category]}
                      {h.folder ? ` / ${h.folder}` : ""}
                    </span>
                    {h.snippet && (
                      <span className="text-muted-foreground line-clamp-2 text-[12px] leading-[18px]">
                        <Marked text={h.snippet} marks={h.marks} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <nav aria-label={t.allFiles} className="flex flex-col gap-1">
            {recent.length > 0 && (
              <div className="masaustu:hidden mb-2">
                <GroupRow
                  label={t.recent}
                  count={recent.length}
                  depth={0}
                  strong
                  open={open.has("recent")}
                  onToggle={() => toggle("recent")}
                />
                {open.has("recent") &&
                  recent.map((f) => (
                    <FileRow
                      key={f.id}
                      f={f}
                      depth={1}
                      active={f.id === activeId}
                      onOpen={onOpen}
                    />
                  ))}
              </div>
            )}
            {CATEGORY_ORDER.filter((c) => tree.has(c)).map((c) => {
              const node = tree.get(c)!;
              const isOpen = open.has(c);
              return (
                <div key={c}>
                  <GroupRow
                    label={t.categories[c]}
                    count={node.count}
                    depth={0}
                    strong
                    open={isOpen}
                    onToggle={() => toggle(c)}
                  />
                  {isOpen && (
                    <Folder
                      node={node}
                      path={c}
                      depth={1}
                      open={open}
                      toggle={toggle}
                      activeId={activeId}
                      onOpen={onOpen}
                    />
                  )}
                </div>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
