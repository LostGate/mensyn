"use client";

// "Yeni sürüm hazır · Güncelle": main çalışan sürümden yeniyse kenar çubuğunda görünür. Basınca
// koordinatör yeni arayüzü eski sürüm çalışırken derler, sonra servisleri değiştirir (terminaller ve
// süren işler kesilmez); derleme hata verirse eski sürüm çalışmaya devam eder. Sayfa yeni sürüme
// SurumYenileyici ile geçer.
import { useCallback, useEffect, useId, useState } from "react";
import { ArrowUpCircle, Loader2, RotateCcw } from "lucide-react";
import type { VersionSummary } from "@workspace/shared";
import { noteView } from "@/lib/update-notes";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { CoreWarning } from "./core-warning";

const CHECK_MS = 8_000;

interface Reply {
  summary: VersionSummary | null;
  record: { status: string; message: string } | null;
}

export function UpdateButton({ compact = false }: { compact?: boolean }) {
  const t = texts.surum;
  const [data, setData] = useState<Reply | null>(null);
  const [sent, setSent] = useState(false);
  const panelId = useId();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/update", { cache: "no-store" });
      if (res.ok) setData((await res.json()) as Reply);
    } catch {
      // sunucu yeniden başlıyor olabilir
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), CHECK_MS);
    return () => clearInterval(id);
  }, [load]);

  const summary = data?.summary;
  // Basıldıktan sonra koordinatör isteği alana kadar (≤5 sn) "hazir" görünmesin.
  useEffect(() => {
    if (summary && summary.status !== "hazir" && summary.status !== "basarisiz") setSent(false);
  }, [summary]);
  // Çekirdek değişmişse (kullanıcı kurulumu) güncelleme sürmüyorken önce bu uyarı görünür.
  const core = summary?.install?.core;
  if (
    core?.state === "modified" &&
    summary?.status !== "uygulaniyor" &&
    summary?.status !== "istendi"
  )
    return <CoreWarning compact={compact} restoring={core.restoring} />;
  if (!summary || summary.status === "guncel") return null;

  const update = async () => {
    setSent(true);
    try {
      await fetch("/api/update", { method: "POST" });
    } catch {
      setSent(false);
    }
  };

  const status = sent && summary.status !== "uygulaniyor" ? "istendi" : summary.status;
  const inProgress = status === "istendi" || status === "uygulaniyor";
  const error = status === "basarisiz";
  const hint = error
    ? `${data?.record?.message ?? ""} ${t.oldRunning}`.trim()
    : status === "istendi" && summary.waiting
      ? `${t.bekliyor}: ${summary.waiting}`
      : summary.release
        ? t.ipucuSurum
        : t.ipucu;
  const label =
    status === "uygulaniyor"
      ? t.updating
      : status === "istendi"
        ? summary.waiting
          ? t.bekliyor
          : t.updating
        : error
          ? t.failed
          : summary.release?.target
            ? t.hazirSurum(summary.release.target.replace(/^v/, ""))
            : t.hazir;
  const action = error ? t.repeat : t.update;
  const Icon = inProgress ? Loader2 : error ? RotateCcw : ArrowUpCircle;
  // Telefonda (compact) üzerine gelme yok; liste yalnız kenar çubuğunda.
  const list = compact ? null : noteView(summary.notes, summary.withoutNotes);

  const button = (
    <button
      type="button"
      onClick={inProgress ? undefined : () => void update()}
      disabled={inProgress}
      data-guncelle={status}
      title={list ? undefined : hint}
      aria-describedby={list ? panelId : undefined}
      aria-label={inProgress ? label : `${label} · ${action}`}
      className={cn(
        "basilir transition-soft group flex h-9 w-full items-center gap-2.5 rounded-lg border px-2.5 text-left text-[13px] transition-colors",
        "collapsed:w-9 collapsed:justify-center collapsed:px-0",
        inProgress ? "bg-sidebar cursor-default" : "bg-card hover:bg-sidebar-hover",
        compact && "h-8 w-auto px-2",
      )}
    >
      <Icon
        className={cn(
          "size-[18px] shrink-0",
          inProgress && "text-muted-foreground animate-spin",
          error && "text-status-error",
          !inProgress && !error && "text-status-running",
        )}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className={cn("collapsed:hidden min-w-0 flex-1 truncate", compact && "sr-only")}>
        <span className={cn(inProgress ? "text-muted-foreground" : "text-foreground")}>
          {label}
        </span>
        {!inProgress && (
          <>
            <span className="text-subtle-foreground"> · </span>
            <span className="text-foreground font-medium">{action}</span>
          </>
        )}
      </span>
    </button>
  );
  if (!list) return button;

  // Üzerine gelince ya da odaklanınca yukarıda açılan liste: güncellenince gelecek değişiklikler.
  const open =
    "group-hover/guncelle:visible group-hover/guncelle:translate-y-0 group-hover/guncelle:opacity-100 group-hover/guncelle:delay-150 group-focus-within/guncelle:visible group-focus-within/guncelle:translate-y-0 group-focus-within/guncelle:opacity-100";
  return (
    <div className="group/guncelle relative">
      <div
        id={panelId}
        role="tooltip"
        data-guncelle-notlari
        className={cn(
          "bg-popover border-popover-border shadow-pop pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 flex w-full min-w-64 flex-col rounded-xl border p-[5px] text-[13px]",
          "invisible translate-y-1 opacity-0 transition-[opacity,transform,visibility] duration-(--sure-hizli) ease-out motion-reduce:translate-y-0",
          open,
        )}
      >
        <div className="text-muted-foreground flex h-7 items-center px-2.5">{t.incoming}</div>
        {list.maddeler.length > 0 && (
          <ul className="flex flex-col pb-0.5">
            {list.maddeler.map((m) => (
              <li key={m} className="flex gap-2.5 px-2.5 py-1 leading-5">
                <span className="bg-status-running mt-2 size-1 shrink-0 rounded-full" aria-hidden />
                <span className="text-foreground min-w-0">{m}</span>
              </li>
            ))}
          </ul>
        )}
        {list.kalan > 0 && (
          <div className="text-muted-foreground px-2.5 py-1 leading-5">
            {list.maddeler.length ? t.dahaFazla(list.kalan) : t.innerChange(list.kalan)}
          </div>
        )}
        <div className="bg-popover-border mx-1 my-[5px] h-px" />
        <p className="text-muted-foreground px-2.5 pt-0.5 pb-1.5 text-[12px] leading-[17px]">
          {hint}
        </p>
      </div>
      {button}
    </div>
  );
}
