"use client";
// Çalışan penceresi (2026-12-07): karta tıklayınca kart kendisi "Arkada ne var" penceresi gibi ortada
// büyük bir pencereye dönüşür (karttan büyür, kapanınca karta döner). Solda çalışanın bağlamı ve
// bilgileri (bu dosya), sağda canlı terminal (TeamCard'ın kendi TerminalPane'i: yeniden bağlanmaz).
// Bilinmeyen değer uydurulmaz: verisi olmayan bölüm hiç çizilmez. Dal ve arkadaki işler yalnız
// pencere açıkken yoklanır.
import type { TaskCourse } from "@workspace/shared";
import type { TeamContextDump } from "@workspace/db";
import { ChevronDown, GitBranch, GitCommitHorizontal } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { CONTEXT_THRESHOLDS, contextRatio, shortToken } from "@/components/ui/context-bar";
import { useModel } from "@/components/model-label";
import { modelDisplayName } from "@/lib/team-models";
import type { MemberActivity } from "@/lib/workshop/status";
import { idleDuration, idleInfo, progress } from "@/lib/team-card";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import type { BackgroundData, BackgroundJob } from "@/lib/background";
import type { WorkerBranch } from "@/lib/worker-branch";
import { ringColor } from "./context-ring";
import { ContextView, lastMeasurementText } from "./context-view";
import { StepList } from "./worker-body";
import { WorkCounter, durationText } from "./work-counter";

const t = teamExtraText;
const BRANCH_MS = 10_000;
const BACKGROUND_MS = 3_000;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Karttan büyüme değişkenleri (saf; globals.css `.hap-buyu`): pencerenin merkezinden kartın
 * merkezine kayma ve kartın boyuna küçülme. "Arkada ne var" penceresinin haptan büyümesiyle aynı.
 */
export function growVars(card: Box | null, win: Box): Record<string, string> {
  if (!card || win.width <= 0 || win.height <= 0) return {};
  return {
    "--hap-x": `${Math.round(card.left + card.width / 2 - (win.left + win.width / 2))}px`,
    "--hap-y": `${Math.round(card.top + card.height / 2 - (win.top + win.height / 2))}px`,
    "--hap-sx": String(Math.max(0.05, +(card.width / win.width).toFixed(3))),
    "--hap-sy": String(Math.max(0.03, +(card.height / win.height).toFixed(3))),
  };
}

/** Pencere açılınca (boyamadan önce) büyüme değişkenlerini kartın yerine göre yazar. */
export function useGrowFrom(ref: RefObject<HTMLElement | null>, card: Box | null, open: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    // Ölçüm, canlandırmanın ilk karesindeki küçültmeden etkilenmesin.
    el.style.animation = "none";
    const r = el.getBoundingClientRect();
    el.style.animation = "";
    for (const [k, v] of Object.entries(growVars(card, r))) el.style.setProperty(k, v);
  }, [ref, card, open]);
}

/** Pencere açıkken `ms`'de bir JSON yoklar (sekme arkadayken yoklamaz). */
function usePoll<T>(url: string | null, ms: number): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancel = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(url, { cache: "no-store" });
        if (r.ok && !cancel) setData((await r.json()) as T);
      } catch {
        // sunucu yeniden başlıyor olabilir: son bilinen kalır
      }
    };
    void load();
    const id = window.setInterval(() => void load(), ms);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [url, ms]);
  return data;
}

/** Saniyede bir tazelenen "şimdi" (yalnız pencere açıkken). */
function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/** "3 dk önce"; bir dakikadan yeniyse "az önce" (saf). */
export function agoText(ms: number): string {
  return ms < 60_000 ? idleDuration(ms) : t.windowAgo(idleDuration(ms));
}

/** Son etkinlik anı (ms): son adım, son eylem, son teslim, turun başlangıcı; hiçbiri yoksa null. */
export function lastActivity(member: MemberActivity | undefined): number | null {
  const times = [
    member?.steps?.at(-1)?.time,
    member?.action?.time,
    member?.lastDelivery,
    member?.turnStartedAt,
  ]
    .map((z) => (z ? Date.parse(z) : NaN))
    .filter((n) => Number.isFinite(n));
  return times.length ? Math.max(...times) : null;
}

/** Bağlamın toplamı ve penceresi (canlı, yoksa son ölçüm); ölçüm yoksa null. */
export function contextFigures(
  token: number | null | undefined,
  dump: TeamContextDump | undefined,
): { total: number; window: number | null } | null {
  const total = dump?.live?.total ?? token ?? dump?.context?.total ?? null;
  if (total === null) return null;
  const window = dump?.live?.window || dump?.context?.window || null;
  return { total, window };
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col">
      <h3 className="flex h-8 items-center gap-2 px-3 pt-2 text-[12px] font-medium text-terminal-muted">
        {title}
        {aside && <span className="ml-auto font-normal tabular-nums">{aside}</span>}
      </h3>
      <div className="px-3 pb-2">{children}</div>
    </section>
  );
}

/** Büyük bağlam halkası: ortasında yüzde; pencere bilinmiyorsa 300K ölçeğinde (kart halkasıyla aynı). */
function ContextGauge({ total, window }: { total: number; window: number | null }) {
  const ratio = window ? Math.min(1, total / window) : contextRatio(total);
  const r = 15;
  const c = 2 * Math.PI * r;
  // Renk eşiği kart halkasıyla aynı (token); pencere biliniyorsa doluluğa göre.
  const color = window
    ? ringColor(ratio < 0.5 ? 0 : ratio < 0.8 ? CONTEXT_THRESHOLDS.orange : CONTEXT_THRESHOLDS.tam)
    : ringColor(total);
  return (
    <span className="relative grid size-10 shrink-0 place-items-center" aria-hidden>
      <svg viewBox="0 0 40 40" className="absolute inset-0 size-10 -rotate-90">
        <circle cx="20" cy="20" r={r} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth="3" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${(Math.max(ratio, 0.03) * c).toFixed(2)} ${c.toFixed(2)}`}
          className="transition-[stroke-dasharray,stroke] duration-(--sure-orta) ease-out"
        />
      </svg>
      <span className="text-[12px] leading-none font-medium tracking-[-0.02em] text-terminal-fg tabular-nums">
        {Math.round(ratio * 100)}
        <span className="font-normal text-terminal-muted">%</span>
      </span>
    </span>
  );
}

function ContextSection({
  role,
  token,
  dump,
  fake,
}: {
  role: string;
  token: number | null | undefined;
  dump: TeamContextDump | undefined;
  fake: boolean;
}) {
  const fig = contextFigures(token, dump);
  const measured = lastMeasurementText(dump?.context);
  return (
    <Section title={t.baglam} aside={measured}>
      {fig ? (
        <div data-pencere-baglam className="flex items-center gap-3 pb-3">
          <ContextGauge total={fig.total} window={fig.window} />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-[15px] leading-5 font-medium text-terminal-fg tabular-nums">
              {shortToken(fig.total)}
              {fig.window && (
                <span className="font-normal text-terminal-muted"> / {shortToken(fig.window)}</span>
              )}
            </span>
            <span className="text-[12px] leading-4 text-terminal-muted">
              {fig.window ? t.windowSize(shortToken(fig.window)) : t.liveShort}
            </span>
          </span>
        </div>
      ) : (
        <p className="pb-2 text-[13px] leading-5 text-terminal-muted">{t.contextNotMeasuredYet}</p>
      )}
      {fig && <ContextView rol={role} token={token} dump={dump} fake={fake} hideTotal />}
    </Section>
  );
}

function TaskSection({
  task,
  member,
  color,
  running,
}: {
  task: TaskCourse | undefined;
  member: MemberActivity | undefined;
  color: string;
  running: boolean;
}) {
  const p = progress(task, member);
  const idle = idleInfo(member, task);
  const title = running ? p.baslik : (p.baslik ?? idle.sonIs);
  if (!title && !p.simdi) return null;
  const numbered = p.toplam !== null && p.toplam > 0;
  const ratio = numbered ? (p.tamam ?? 0) / p.toplam! : null;
  return (
    <Section
      title={running ? t.windowCurrentTask : idle.acik ? t.windowOpenTask : t.windowLastTask}
      aside={numbered ? t.windowSteps(p.tamam ?? 0, p.toplam!) : undefined}
    >
      <div data-pencere-is className="flex flex-col gap-1 pb-1">
        {title && (
          <p className="line-clamp-3 text-[13px] leading-[19px] font-medium text-terminal-fg [overflow-wrap:anywhere]">
            {title}
          </p>
        )}
        <p className="flex min-w-0 items-center gap-2 text-[12px] leading-4 text-terminal-muted">
          {p.proje && <span className="truncate">{p.proje}</span>}
          {running && member?.turnStartedAt && (
            <>
              {p.proje && <span aria-hidden>·</span>}
              <WorkCounter bas={member.turnStartedAt} />
            </>
          )}
          {!running && idle.teslim && <span className="truncate">{idle.teslim}</span>}
          {/* Adım listesi varsa sayısı başlığın sağında: burada yalnız numara ve teslim durumu. */}
          {!running && !idle.teslim && idle.acik && (
            <span className="truncate">{numbered ? idle.acik.short : idle.acik.line}</span>
          )}
        </p>
        {ratio !== null && (
          <span className="mt-2 h-[3px] overflow-hidden rounded-full bg-white/[0.08]" aria-hidden>
            <span
              className="block h-full rounded-full transition-[width] duration-(--sure-orta) ease-out"
              style={{ width: `${Math.max(3, ratio * 100)}%`, background: color }}
            />
          </span>
        )}
        {running && p.simdi && !numbered && (
          <p className="mt-1 truncate text-[12px] leading-4 text-terminal-soft" title={p.simdi}>
            {p.simdi}
          </p>
        )}
      </div>
      {numbered && (
        <div className="pt-1">
          <StepList adimlar={p.adimlar} renk={color} />
        </div>
      )}
    </Section>
  );
}

function BranchSection({ branch, now }: { branch: WorkerBranch; now: number }) {
  const meta = [
    branch.commit ? agoText(now - branch.commit.time) : null,
    branch.ahead > 0 ? t.windowAhead(branch.ahead) : null,
    branch.dirty > 0 ? t.windowDirty(branch.dirty) : t.windowClean,
  ].filter(Boolean);
  return (
    <Section title={t.windowBranch} aside={branch.repo}>
      <div data-pencere-dal className="flex flex-col gap-2 pb-1 text-[12px] leading-4">
        <span className="flex min-w-0 items-center gap-2" title={branch.branch}>
          <GitBranch className="size-4 shrink-0 text-terminal-muted" strokeWidth={1.75} />
          <span className="truncate font-(family-name:--font-geist-mono) text-terminal-fg">
            {branch.branch}
          </span>
        </span>
        {branch.commit && (
          <span className="flex min-w-0 items-center gap-2" title={branch.commit.subject}>
            <GitCommitHorizontal
              className="size-4 shrink-0 text-terminal-muted"
              strokeWidth={1.75}
            />
            <span className="shrink-0 font-(family-name:--font-geist-mono) text-terminal-muted">
              {branch.commit.hash}
            </span>
            <span className="truncate text-terminal-soft">{branch.commit.subject}</span>
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-2 pl-6 text-terminal-muted tabular-nums">
          {branch.lines && (branch.lines.added > 0 || branch.lines.removed > 0) && (
            <span data-pencere-satir className="flex gap-1">
              <span className="text-terminal-bitti">+{branch.lines.added}</span>
              <span className="text-terminal-hata">−{branch.lines.removed}</span>
            </span>
          )}
          <span>{meta.join(" · ")}</span>
        </span>
      </div>
    </Section>
  );
}

function BackgroundSection({ jobs, now }: { jobs: BackgroundJob[]; now: number }) {
  return (
    <Section title={t.windowBackground} aside={jobs.length}>
      <ul data-pencere-arkada className="flex flex-col gap-0.5 pb-1">
        {jobs.map((g) => (
          <li key={g.anahtar} className="flex h-7 items-center gap-3 text-[13px]">
            <span
              className={cn(
                "size-2 shrink-0 rounded-full",
                g.durum === "calisiyor"
                  ? "bg-terminal-calisiyor motion-safe:animate-pulse"
                  : g.durum === "sirada"
                    ? "ring-1 ring-terminal-muted ring-inset"
                    : "bg-terminal-onay",
              )}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate text-terminal-soft" title={g.komut}>
              {g.ad}
            </span>
            <span className="shrink-0 text-[12px] text-terminal-muted tabular-nums">
              {g.durum === "sirada" || g.basladi === undefined
                ? t.windowQueued
                : durationText(now - g.basladi)}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Pencerenin verisi: dal ve arkadaki işler (yalnız açıkken yoklanır). */
function useWindowData(role: string, project: string | null) {
  const q = new URLSearchParams({ role, ...(project ? { project } : {}) });
  const branch = usePoll<{ dal: WorkerBranch | null }>(`/api/team/branch?${q}`, BRANCH_MS);
  const bg = usePoll<BackgroundData>("/api/background", BACKGROUND_MS);
  const jobs = (bg?.isler ?? []).filter((g) => g.sahip.rol === role);
  return { branch: branch?.dal ?? null, jobs };
}

export interface WorkerPanelProps {
  role: string;
  member: MemberActivity | undefined;
  token: number | null | undefined;
  dump: TeamContextDump | undefined;
  task: TaskCourse | undefined;
  /** Kartın durum rengi (adım noktası, ilerleme çubuğu). */
  color: string;
  running: boolean;
  fake: boolean;
}

/**
 * Sol panel. Genişte pencerenin sol sütunu; darda (1024 px altı) terminalin üstünde katlanır:
 * özet satırı hep görünür, "Ayrıntılar" paneli açar.
 */
export function WorkerPanel(p: WorkerPanelProps & { className?: string }) {
  const now = useNow();
  const project = progress(p.task, p.member).proje;
  const { branch, jobs } = useWindowData(p.role, project);
  const model = modelDisplayName(useModel(p.role));
  const last = lastActivity(p.member);
  const [open, setOpen] = useState(false);
  const fig = contextFigures(p.token, p.dump);
  const prog = progress(p.task, p.member);
  return (
    <>
      {/* Dar ekranda özet satırı: bağlam, iş, adım; Ayrıntılar paneli açar. */}
      <button
        type="button"
        data-pencere-ozet
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="col-start-1 row-start-2 hidden h-10 min-w-0 items-center gap-3 border-b border-white/[0.08] px-4 text-left text-[12px] text-terminal-muted transition-colors duration-(--sure-hizli) ease-out outline-none hover:bg-white/[0.04] focus-visible:bg-white/[0.06] max-[1023.98px]:flex"
      >
        {fig && (
          <span className="shrink-0 text-terminal-soft tabular-nums">
            {shortToken(fig.total)}
            {fig.window ? ` / ${shortToken(fig.window)}` : ""}
          </span>
        )}
        {prog.baslik && (
          <span className="min-w-0 flex-1 truncate text-terminal-fg">{prog.baslik}</span>
        )}
        {!prog.baslik && <span className="flex-1" />}
        {prog.toplam ? (
          <span className="shrink-0 tabular-nums">
            {t.windowSteps(prog.tamam ?? 0, prog.toplam)}
          </span>
        ) : null}
        <span className="flex shrink-0 items-center gap-1 text-terminal-soft">
          {open ? t.windowHideDetails : t.windowDetails}
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-(--sure-hizli) ease-out",
              open && "rotate-180",
            )}
          />
        </span>
      </button>
      <aside
        data-pencere-panel
        data-acik={open || undefined}
        className={cn(
          "flex min-h-0 flex-col overflow-y-auto overscroll-contain px-2 pt-1 pb-3",
          "col-start-1 row-start-2 border-r border-white/[0.08]",
          "max-[1023.98px]:row-start-3 max-[1023.98px]:max-h-[42vh] max-[1023.98px]:border-r-0 max-[1023.98px]:border-b",
          !open && "max-[1023.98px]:hidden",
          p.className,
        )}
      >
        <ContextSection role={p.role} token={p.token} dump={p.dump} fake={p.fake} />
        <TaskSection task={p.task} member={p.member} color={p.color} running={p.running} />
        {branch && <BranchSection branch={branch} now={now} />}
        {jobs.length > 0 && <BackgroundSection jobs={jobs} now={now} />}
        {(model || last !== null) && (
          <dl
            data-pencere-bilgi
            className="mx-3 mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t border-white/[0.08] pt-3 text-[12px] leading-4"
          >
            {model && (
              <>
                <dt className="text-terminal-muted">{t.windowModel}</dt>
                <dd className="truncate text-right text-terminal-soft">{model}</dd>
              </>
            )}
            {last !== null && (
              <>
                <dt className="text-terminal-muted">{t.windowLastActivity}</dt>
                <dd className="truncate text-right text-terminal-soft tabular-nums">
                  {p.running ? t.windowNow : agoText(now - last)}
                </dd>
              </>
            )}
          </dl>
        )}
      </aside>
    </>
  );
}
