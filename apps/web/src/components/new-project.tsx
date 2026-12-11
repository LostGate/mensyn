"use client";

// Kenar çubuğundaki [+]: ad ve vurgu rengiyle yeni proje. Klasörü varsayılan olarak Workspace açar;
// "Var olan klasör" seçilirse Windows klasör seçicisi açılır (git deposu değilse sistem hazırlar).
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { ACCENT_COLORS, accentClass } from "./status";
import { Button } from "./ui/button";

export function NewProjectButton() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [source, setSource] = useState<"yeni" | "var">("yeni");
  const [selecting, setSelecting] = useState(false);
  /** Klasör seçici bu bilgisayarda yoksa (Windows dışı) yol elle yazılır. */
  const [manual, setManual] = useState(false);
  const [color, setColor] = useState("amber");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    dialog.current?.close();
    setError(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          repoPath: source === "var" ? path : undefined,
          accentColor: color,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { slug?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? texts.newProject.hata);
      close();
      setName("");
      setPath("");
      setSource("yeni");
      router.push(`/?proje=${body.slug}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : texts.newProject.hata);
    } finally {
      setBusy(false);
    }
  };

  const selectFolder = async () => {
    setSelecting(true);
    setError(null);
    try {
      const r = await fetch("/api/projects/folder", { method: "POST" });
      if (r.status === 501) return setManual(true);
      const b = (await r.json().catch(() => ({}))) as { path?: string | null };
      if (b.path) setPath(b.path);
    } catch {
      setManual(true);
    } finally {
      setSelecting(false);
    }
  };

  const t = texts.newProject;
  const ready = !!name.trim() && (source === "yeni" || !!path.trim());

  const input =
    "rounded-input bg-input placeholder:text-subtle-foreground focus-visible:border-border-strong h-10 w-full border px-3.5 text-[14px] outline-none";

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="text-subtle-foreground hover:text-foreground hover:bg-sidebar-hover transition-soft inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors"
        aria-label={texts.upper.newProject}
        title={texts.upper.newProject}
      >
        <Plus className="size-3.5" />
      </button>
      <dialog
        ref={dialog}
        className="rounded-2xl bg-card text-card-foreground shadow-pop m-auto w-[min(440px,calc(100vw-32px))] border p-0 backdrop:bg-black/40"
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
      >
        <form
          className="flex flex-col gap-4 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2 className="font-serif text-[24px] leading-8 font-normal">
            {texts.newProject.baslik}
          </h2>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground text-[13px]">{texts.newProject.ad}</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={texts.newProject.namePlaceholder}
              className={input}
            />
          </label>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground text-[13px]">{t.whereTo}</span>
            <div
              className="bg-muted grid grid-cols-2 rounded-lg p-0.5"
              role="radiogroup"
              aria-label={t.whereTo}
            >
              {(["yeni", "var"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={source === k}
                  onClick={() => setSource(k)}
                  className={cn(
                    "basilir h-8 rounded-md text-[13px] font-medium transition-colors",
                    source === k
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {k === "yeni" ? t.newFolder : t.existing}
                </button>
              ))}
            </div>
            <p className="text-muted-foreground text-[13px] leading-5">
              {source === "yeni" ? t.newFolderNote : t.existingNote}
            </p>
            {source === "var" &&
              (manual ? (
                <input
                  required
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder={t.folderPlaceholder}
                  className={input}
                />
              ) : (
                <div className="flex items-center gap-2">
                  {path && (
                    <span
                      className="rounded-input bg-input min-w-0 flex-1 truncate border px-3.5 py-2 text-[13px] leading-5"
                      title={path}
                      data-secilen-klasor
                    >
                      {path}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void selectFolder()}
                    disabled={selecting}
                    className={cn("shrink-0", !path && "self-start")}
                  >
                    {selecting ? t.selecting : path ? t.changeFolder : t.selectFolder}
                  </Button>
                </div>
              ))}
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground text-[13px]">{texts.newProject.renk}</span>
            <div className="flex gap-2">
              {ACCENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={c}
                  aria-pressed={color === c}
                  className={cn(
                    "transition-soft size-7 rounded-full ring-offset-2 ring-offset-card transition-shadow",
                    accentClass(c),
                    color === c && "ring-foreground/60 ring-2",
                  )}
                />
              ))}
            </div>
          </div>
          {error && <p className="text-status-error text-sm">{error}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              {texts.newProject.giveUp}
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !ready}>
              {busy ? t.adding : t.add}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
