"use client";

// Toplantı > Güncellemeler (2026-11-19): Anthropic'ten gelen yenilikler ve Workspace'e önerileri.
// Koordinatör günde bir kez kaynaklara bakar (anthropic-guncellemeler.ts); yenilik yoksa kayıt eklemez.
// Hiçbir şey kendiliğinden değişmez: öneriyi kullanıcı "Uygulayalım mı?" ile onaylarsa genel koordinatöre
// iş isteği gider ve kart "İstendi" kalır (api/toplanti/guncelleme-iste). İşi koordinatör yürütür.
import {
  UPDATE_SOURCE_LABEL,
  type UpdateFile,
  type UpdateRequests,
  type UpdateRecord,
  type UpdateSource,
} from "@workspace/shared";
import { ArrowUpRight, Check, Send, Sparkles } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { dateText } from "@/components/meeting/daily-summary";
import { relativeTime } from "@/lib/format";
import { updateTexts as t } from "@/lib/strings";
import { cn } from "@/lib/utils";

/** `ters tırnak` içi kod olarak; gerisi düz metin. */
export function Line({ metin: text }: { metin: string }) {
  const pieces = text.split(/(`[^`]+`)/g);
  return (
    <>
      {pieces.map((p, i) =>
        p.length > 2 && p.startsWith("`") && p.endsWith("`") ? (
          <code
            key={i}
            className="text-code-inline bg-code-bg border-code-border rounded-[5px] border px-1 py-px font-(family-name:--font-geist-mono) text-[0.86em] break-words"
          >
            {p.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

/** Claude Code kaydının sürümleri: "2.1.327" ya da "2.1.320–2.1.325". */
export function versionLabel(items: string[]): string | null {
  const s = items
    .filter((o) => o.startsWith("claude-code:"))
    .map((o) => o.slice("claude-code:".length))
    .sort((x, y) => x.localeCompare(y, "en", { numeric: true }));
  if (!s.length) return null;
  return s.length === 1 ? s[0]! : `${s[0]}–${s.at(-1)}`;
}

type RequestStage = "bos" | "onay" | "gonderiliyor" | "hata";

/** Öneri başlığının yanındaki küçük düğme: önce Evet / Vazgeç, sonra "İstendi" (kalıcı). */
export function RequestSuggestion({
  istendi: requested,
  onRequest,
}: {
  istendi?: string;
  onRequest: () => Promise<string | null>;
}) {
  const [stage, setStage] = useState<RequestStage>("bos");
  if (requested)
    return (
      <span
        data-istendi
        title={t.requestedTime(relativeTime(requested))}
        className="text-muted-foreground inline-flex h-7 items-center gap-2 text-[12px] font-medium"
      >
        <Check className="text-brand size-3.5" aria-hidden />
        {t.istendi}
      </span>
    );
  if (stage === "bos" || stage === "hata")
    return (
      <span className="flex items-center gap-2">
        {stage === "hata" && (
          <span role="alert" className="text-status-error text-[12px]">
            {t.requestError}
          </span>
        )}
        <button
          type="button"
          onClick={() => setStage("onay")}
          className="bg-card text-foreground hover:border-border-strong hover:bg-muted focus-visible:ring-brand/40 inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium whitespace-nowrap transition-[background-color,border-color,transform] mobil:h-11 duration-(--sure-hizli) ease-(--ease-out) outline-none focus-visible:ring-2 active:scale-[0.97]"
        >
          <Send className="text-brand size-3.5" aria-hidden />
          {t.apply}
        </button>
      </span>
    );
  const send = async () => {
    setStage("gonderiliyor");
    const result = await onRequest();
    if (!result) setStage("hata");
  };
  return (
    <span
      role="group"
      aria-label={t.approvalQuestion}
      onKeyDown={(e) => {
        if (e.key === "Escape" && stage === "onay") setStage("bos");
      }}
      className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1"
    >
      <span className="text-muted-foreground text-[12px]">{t.approvalQuestion}</span>
      <span className="flex items-center gap-1">
        <button
          type="button"
          autoFocus
          disabled={stage === "gonderiliyor"}
          onClick={() => setStage("bos")}
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-brand/40 inline-flex h-7 items-center rounded-md px-3 text-[12px] font-medium transition-colors duration-(--sure-hizli) ease-(--ease-out) outline-none focus-visible:ring-2 active:scale-[0.97] disabled:opacity-40"
        >
          {t.giveUp}
        </button>
        <button
          type="button"
          disabled={stage === "gonderiliyor"}
          onClick={send}
          className="bg-brand-strong focus-visible:ring-brand/40 inline-flex h-7 items-center rounded-md px-3 text-[12px] font-medium text-white transition-[opacity,transform] duration-(--sure-hizli) ease-(--ease-out) outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.97] disabled:opacity-60"
        >
          {stage === "gonderiliyor" ? t.sending : t.yes}
        </button>
      </span>
    </span>
  );
}

export async function requestTheSuggestion(id: string): Promise<string | null> {
  try {
    const r = await fetch("/api/meeting/request-update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const j = (await r.json().catch(() => null)) as { requestedAt?: string } | null;
    return r.ok && j?.requestedAt ? j.requestedAt : null;
  } catch {
    return null;
  }
}

function RecordCard({
  k,
  istendi: requested,
  onRequest,
}: {
  k: UpdateRecord;
  istendi?: string;
  onRequest: () => Promise<string | null>;
}) {
  const version = versionLabel(k.ogeler);
  return (
    <article
      data-guncelleme={k.id}
      className="bg-card flex flex-col gap-3 rounded-2xl border p-4 font-sans mobil:p-3"
    >
      <header className="flex flex-col gap-1">
        <div className="text-muted-foreground flex items-center gap-2 text-[12px] leading-4">
          <span>{UPDATE_SOURCE_LABEL[k.kaynak]}</span>
          {version && (
            <>
              <span aria-hidden>·</span>
              <span className="tabular-nums">{version}</span>
            </>
          )}
          <span className="ml-auto flex items-center gap-3">
            {[
              { etiket: t.kaynak, baglanti: k.baglanti },
              ...(k.ekKaynaklar ?? []).map((e) => ({
                etiket: UPDATE_SOURCE_LABEL[e.kaynak],
                baglanti: e.baglanti,
              })),
            ].map((b) => (
              <a
                key={b.baglanti}
                href={b.baglanti}
                target="_blank"
                rel="noreferrer noopener"
                className="hover:text-foreground focus-visible:ring-brand/40 inline-flex items-center gap-1 rounded-md whitespace-nowrap transition-colors duration-(--sure-hizli) ease-(--ease-out) outline-none focus-visible:ring-2"
              >
                {b.etiket}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </a>
            ))}
          </span>
        </div>
        <h3 className="text-foreground text-[15px] leading-6 font-medium text-pretty">
          <Line metin={k.baslik} />
        </h3>
        <p className="text-foreground-soft text-[14px] leading-[1.55] text-pretty">
          <Line metin={k.ozet} />
        </p>
      </header>
      {k.oneri ? (
        <section
          aria-label={t.suggestionTitle}
          className="bg-muted/60 flex flex-col gap-2 rounded-xl px-3 py-3"
        >
          <div className="-my-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h4 className="text-foreground flex items-center gap-2 text-[12px] leading-4 font-medium">
              <Sparkles className="text-brand size-3.5" aria-hidden />
              {t.suggestionTitle}
            </h4>
            <RequestSuggestion istendi={requested} onRequest={onRequest} />
          </div>
          <dl className="grid grid-cols-[72px_1fr] gap-x-3 gap-y-1 text-[13px] leading-5 mobil:grid-cols-1">
            <dt className="text-muted-foreground">{t.ozellik}</dt>
            <dd className="text-foreground text-pretty">
              <Line metin={k.oneri.ozellik} />
            </dd>
            <dt className="text-muted-foreground mobil:mt-1">{t.nerede}</dt>
            <dd className="text-foreground text-pretty">
              <Line metin={k.oneri.nerede} />
            </dd>
            <dt className="text-muted-foreground mobil:mt-1">{t.kazanc}</dt>
            <dd className="text-foreground text-pretty">
              <Line metin={k.oneri.kazanc} />
            </dd>
          </dl>
        </section>
      ) : (
        <p className="text-muted-foreground text-[13px] leading-5">{t.noSuggestion}</p>
      )}
    </article>
  );
}

type Filter = "hepsi" | UpdateSource;
const FILTERS: Filter[] = ["hepsi", "claude-code", "platform", "uygulamalar", "haberler"];

export function UpdatesTab({
  veri: data,
  requests = {},
}: {
  veri: UpdateFile;
  requests?: UpdateRequests;
}) {
  const [filter, setFilter] = useState<Filter>("hepsi");
  const [requested, setRequested] = useState<UpdateRequests>(requests);
  const request = (id: string) => async () => {
    const an = await requestTheSuggestion(id);
    if (an) setRequested((s) => ({ ...s, [id]: an }));
    return an;
  };
  const { kayitlar: records, durum: status } = data;
  const numbers = useMemo(() => {
    const s: Record<string, number> = { hepsi: records.length };
    for (const k of records) s[k.kaynak] = (s[k.kaynak] ?? 0) + 1;
    return s;
  }, [records]);
  const days = useMemo(() => {
    const g = new Map<string, UpdateRecord[]>();
    for (const k of records) {
      if (filter !== "hepsi" && k.kaynak !== filter) continue;
      g.set(k.tarih, [...(g.get(k.tarih) ?? []), k]);
    }
    return [...g.entries()];
  }, [records, filter]);
  const faulty = Object.keys(status.hatalar ?? {}) as UpdateSource[];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-5 pb-10 mobil:px-4 mobil:pt-4">
      <div className="flex flex-col gap-3">
        <p className="text-muted-foreground text-[13px] leading-5">
          {status.sonKontrol ? t.sonKontrol(relativeTime(status.sonKontrol)) : t.notCheckedYet}
          {faulty.length > 0 && (
            <span className="text-status-waiting">
              {" · "}
              {t.unreachable(faulty.map((h) => UPDATE_SOURCE_LABEL[h] ?? h).join(", "))}
            </span>
          )}
        </p>
        {records.length > 0 && (
          <div
            role="group"
            aria-label={t.filter}
            className="bg-muted flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg p-1"
          >
            {FILTERS.filter((f) => f === "hepsi" || numbers[f]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "focus-visible:ring-brand/40 inline-flex h-7 shrink-0 items-center gap-2 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-(--sure-hizli) ease-(--ease-out) outline-none focus-visible:ring-2 active:scale-[0.97]",
                  filter === f
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "hepsi" ? t.hepsi : UPDATE_SOURCE_LABEL[f]}
                <span className="text-muted-foreground tabular-nums">{numbers[f] ?? 0}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {records.length === 0 ? (
        <div className="flex items-center gap-3 rounded-2xl border border-dashed px-4 py-4">
          <span className="text-brand inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklch,var(--brand)_12%,transparent)]">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-[14px] font-medium">{t.emptyTitle}</span>
            <span className="text-muted-foreground text-[13px]">{t.emptyDescription}</span>
          </div>
        </div>
      ) : (
        days.map(([date, list]) => (
          <section key={date} className="flex flex-col gap-3" aria-label={dateText(date)}>
            <h2 className="text-muted-foreground text-[12px] leading-4 font-medium">
              {dateText(date)}
            </h2>
            {list.map((k) => (
              <RecordCard key={k.id} k={k} istendi={requested[k.id]} onRequest={request(k.id)} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}
