"use client";

// Ayarlar > Sürüm'ün Mensyn kurulum tipi bölümleri. Uygulama içi mod düğmesi yok: tip kurulum biçiminden
// gelir (koordinatörün sürüm özeti, install.kind).
//   user        "Çekirdek" satırı (temiz / değiştirilmiş · Temiz sürüme dön) + hata bildirimi taslakları
//   developer   "Mensyn'e öner" ve "Ana depodan güncelle"
//   maintainer  yalnız "Sürüm çıkar" (ana depo: öner/güncelle gizli)
// Dışarı giden her eylem (gönder, öner, imzala) iki basışla onaylanır.
import { useEffect, useState } from "react";
import {
  ExternalLink,
  GitBranch,
  GitPullRequestArrow,
  MonitorCog,
  ShieldAlert,
  ShieldCheck,
  Tag,
} from "lucide-react";
import type { VersionSummary } from "@workspace/shared";
import type { BugReport, ContribStatus, ReleaseResult, ReleaseStatus } from "@/lib/mensyn-scripts";
import { Button } from "@/components/ui/button";
import { local } from "@/lib/language";
import { installText } from "@/lib/strings-install";
import { cn } from "@/lib/utils";
import { Group, IconTile, Row, Segmented, inputClass } from "./controls";
import { StatusText } from "./sections";

type Install = NonNullable<VersionSummary["install"]>;

/** İki basışlı onay: ilk basış metni değiştirir, odak çıkınca vazgeçilir. */
function useConfirm(): [boolean, () => boolean, () => void] {
  const [armed, setArmed] = useState(false);
  const press = () => {
    if (armed) {
      setArmed(false);
      return true;
    }
    setArmed(true);
    return false;
  };
  return [armed, press, () => setArmed(false)];
}

/** GET JSON; reload() yeniden ister. Hata/kapalı sunucuda null kalır. */
function useJson<T>(url: string): [T | null, () => void, boolean] {
  const [data, setData] = useState<T | null>(null);
  const [done, setDone] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let off = false;
    fetch(url, { cache: "no-store" })
      .then((r) => r.json() as Promise<T>)
      .then((j) => {
        if (off) return;
        setData(j);
        setDone(true);
      })
      .catch(() => !off && setDone(true));
    return () => {
      off = true;
    };
  }, [url, nonce]);
  return [data, () => setNonce((n) => n + 1), done];
}

async function post<T>(
  url: string,
  body: unknown,
): Promise<{ ok: boolean; result: T | null; error: string | null }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as { ok: boolean; result: T | null; error: string | null };
  } catch {
    return { ok: false, result: null, error: null };
  }
}

/** Ana grubun içindeki satırlar: kurulum tipi ve (kullanıcı kurulumunda) çekirdek durumu. */
export function InstallRows({ install }: { install: Install }) {
  const t = installText;
  const kind = install.kind;
  const label =
    kind === "user" ? t.kindUser : kind === "maintainer" ? t.kindMaintainer : t.kindDeveloper;
  const hint =
    kind === "user"
      ? t.kindUserHint
      : kind === "maintainer"
        ? t.kindMaintainerHint
        : t.kindDeveloperHint;
  return (
    <>
      <Row label={t.kind} hint={hint} leading={<IconTile icon={MonitorCog} />}>
        <span className="text-foreground-soft text-[13px]" data-kurulum-tipi={kind}>
          {label}
        </span>
      </Row>
      {kind === "user" && <CoreRow core={install.core ?? null} />}
    </>
  );
}

function CoreRow({ core }: { core: Install["core"] }) {
  const t = installText;
  const [armed, press, disarm] = useConfirm();
  const [sent, setSent] = useState(false);
  const restoring = sent || !!core?.restoring;
  if (!core) {
    return (
      <Row label={t.core} leading={<IconTile icon={ShieldCheck} />}>
        <StatusText>{t.coreChecking}</StatusText>
      </Row>
    );
  }
  const restore = async () => {
    if (!press()) return;
    setSent(true);
    try {
      await fetch("/api/update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "restore" }),
      });
    } catch {
      setSent(false);
    }
  };
  if (core.state === "modified") {
    const shown = core.changed.slice(0, 4);
    const more = core.changed.length - shown.length;
    return (
      <Row
        label={t.core}
        hint={
          <>
            {t.coreModifiedHint(core.changed.length)}
            <span
              className="text-subtle-foreground mt-1 block font-mono text-[12px] leading-[18px]"
              data-cekirdek-dosyalar
            >
              {shown.join(" · ")}
              {more > 0 && ` ${t.changedMore(more)}`}
            </span>
          </>
        }
        leading={<IconTile icon={ShieldAlert} />}
      >
        {restoring ? (
          <StatusText>{t.restoring}</StatusText>
        ) : (
          <>
            <StatusText tone="warn">{t.coreModified}</StatusText>
            <Button
              size="sm"
              variant={armed ? "primary" : "outline"}
              onClick={() => void restore()}
              onBlur={disarm}
              data-temiz-surum
            >
              {armed ? t.restoreConfirm : t.restore}
            </Button>
          </>
        )}
      </Row>
    );
  }
  const unsigned = core.state === "unsigned";
  return (
    <Row
      label={t.core}
      hint={unsigned ? t.coreUnsignedHint : t.coreCleanHint}
      leading={<IconTile icon={unsigned ? ShieldAlert : ShieldCheck} />}
    >
      <StatusText tone={unsigned ? "warn" : "on"}>
        {unsigned ? t.coreUnsigned : t.coreClean}
      </StatusText>
    </Row>
  );
}

/** Kullanıcı kurulumu: ekibin hazırladığı hata bildirimi taslakları; gönderme kullanıcının onayıyla. */
export function ReportsGroup() {
  const t = installText;
  const [data, reload, done] = useJson<{ reports: BugReport[] }>("/api/mensyn/reports");
  const reports = data?.reports ?? (done ? [] : null);
  if (reports === null) return null;
  return (
    <Group title={t.reports} note={t.reportsNote}>
      {reports.length === 0 ? (
        <div className="text-muted-foreground flex min-h-14 items-center px-4 text-[13px]">
          {t.reportsEmpty}
        </div>
      ) : (
        reports.map((r) => <ReportRow key={r.file} report={r} onChange={reload} />)
      )}
    </Group>
  );
}

function ReportRow({ report, onChange }: { report: BugReport; onChange: () => void }) {
  const t = installText;
  const [open, setOpen] = useState(false);
  const [armed, press, disarm] = useConfirm();
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  const send = async () => {
    if (!press()) return;
    setState("sending");
    const r = await post<{ url: string }>("/api/mensyn/reports", { file: report.file });
    setState(r.ok ? "idle" : "failed");
    if (r.ok) onChange();
  };
  const date = report.created
    ? new Date(report.created).toLocaleDateString(local(), { day: "numeric", month: "short" })
    : "";
  return (
    <div data-hata-bildirimi={report.status}>
      <Row
        label={report.title}
        hint={[date, report.status === "sent" ? t.reportSent : t.reportDraft]
          .filter(Boolean)
          .join(" · ")}
      >
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? t.reportHide : t.reportShow}
        </Button>
        {report.status === "sent" ? (
          report.url && (
            <a
              href={report.url}
              target="_blank"
              rel="noreferrer"
              className="text-foreground hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px]"
            >
              {t.reportOpen}
              <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden />
            </a>
          )
        ) : state === "sending" ? (
          <StatusText>{t.reportSending}</StatusText>
        ) : (
          <>
            {state === "failed" && <StatusText tone="warn">{t.failed}</StatusText>}
            <Button
              size="sm"
              variant={armed ? "primary" : "outline"}
              onClick={() => void send()}
              onBlur={disarm}
            >
              {armed ? t.reportSendConfirm : t.reportSend}
            </Button>
          </>
        )}
      </Row>
      {open && report.body && (
        <pre className="bg-muted/60 text-foreground-soft mx-4 mb-3 max-h-72 overflow-auto rounded-lg px-3 py-2 font-mono text-[12px] leading-[18px] whitespace-pre-wrap">
          {report.body.trim()}
        </pre>
      )}
    </div>
  );
}

/** Geliştirici kurulumu: "Mensyn'e öner" ve "Ana depodan güncelle". */
export function ContribGroup() {
  const t = installText;
  const [data, reload] = useJson<{ status: ContribStatus | null }>("/api/mensyn/contrib");
  const st = data?.status ?? null;
  if (!st) return null;
  return (
    <Group title={t.contrib}>
      <ProposeRow st={st} onDone={reload} />
      <SyncRow st={st} onDone={reload} />
    </Group>
  );
}

function ProposeRow({ st, onDone }: { st: ContribStatus; onDone: () => void }) {
  const t = installText;
  const [branch, setBranch] = useState(st.branches[0]?.name ?? "");
  const [title, setTitle] = useState(st.branches[0]?.subjects[0] ?? "");
  const [armed, press, disarm] = useConfirm();
  const [state, setState] = useState<{
    s: "idle" | "sending" | "done" | "failed";
    text?: string;
    url?: string;
  }>({ s: "idle" });
  const picked = st.branches.find((b) => b.name === branch) ?? st.branches[0];
  const send = async () => {
    if (!picked || title.trim().length < 3 || !press()) return;
    setState({ s: "sending" });
    const r = await post<{ url: string }>("/api/mensyn/contrib", {
      action: "propose",
      branch: picked.name,
      title: title.trim(),
    });
    if (r.ok && r.result) {
      setState({ s: "done", url: r.result.url });
      onDone();
    } else setState({ s: "failed", text: r.error ?? "" });
  };
  if (!st.branches.length) {
    return (
      <Row label={t.propose} hint={t.proposeHint} leading={<IconTile icon={GitPullRequestArrow} />}>
        {state.s === "done" && state.url ? (
          <ProposedLink url={state.url} />
        ) : (
          <StatusText>{t.proposeNone}</StatusText>
        )}
      </Row>
    );
  }
  return (
    <Row
      label={t.propose}
      hint={t.proposeHint}
      leading={<IconTile icon={GitPullRequestArrow} />}
      stack
    >
      <div className="flex w-full flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="oner-dal">
          {t.proposeBranch}
        </label>
        <select
          id="oner-dal"
          value={picked?.name}
          onChange={(e) => {
            setBranch(e.target.value);
            setTitle(st.branches.find((b) => b.name === e.target.value)?.subjects[0] ?? "");
          }}
          className={cn(inputClass, "max-w-56 pr-7")}
        >
          {st.branches.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name} · {t.commits(b.ahead)}
            </option>
          ))}
        </select>
        <input
          aria-label={t.proposeTitle}
          placeholder={t.proposeTitle}
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          className={cn(inputClass, "min-w-48 flex-1")}
        />
        {state.s === "sending" ? (
          <StatusText>{t.proposing}</StatusText>
        ) : (
          <Button
            size="sm"
            variant={armed ? "primary" : "outline"}
            onClick={() => void send()}
            onBlur={disarm}
            disabled={title.trim().length < 3}
          >
            {armed ? t.proposeConfirm : t.proposeSend}
          </Button>
        )}
      </div>
      {state.s === "done" && state.url && <ProposedLink url={state.url} />}
      {state.s === "failed" && (
        <span className="text-status-error text-[13px] leading-5">
          {t.failed}
          {state.text ? `: ${state.text}` : ""}
        </span>
      )}
    </Row>
  );
}

function ProposedLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="text-foreground inline-flex items-center gap-1.5 text-[13px] hover:underline"
    >
      <StatusText tone="on">{installText.proposed}</StatusText>
      <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden />
    </a>
  );
}

function SyncRow({ st, onDone }: { st: ContribStatus; onDone: () => void }) {
  const t = installText;
  const [state, setState] = useState<{
    s: "idle" | "busy" | "merged" | "conflict" | "up" | "failed";
    n?: number;
    text?: string;
  }>({ s: "idle" });
  const run = async () => {
    setState({ s: "busy" });
    const r = await post<{ result: string; commits?: number }>("/api/mensyn/contrib", {
      action: "sync",
    });
    if (!r.ok || !r.result) return setState({ s: "failed", text: r.error ?? "" });
    const s =
      r.result.result === "merged" ? "merged" : r.result.result === "conflict" ? "conflict" : "up";
    setState({ s, n: r.result.commits ?? 0 });
    onDone();
  };
  const status =
    state.s === "busy" ? (
      <StatusText>{t.syncing}</StatusText>
    ) : state.s === "merged" ? (
      <StatusText tone="on">{t.syncMerged(state.n ?? 0)}</StatusText>
    ) : state.s === "conflict" ? (
      <StatusText tone="warn">{t.syncConflict}</StatusText>
    ) : state.s === "up" ? (
      <StatusText tone="on">{t.syncUpToDate}</StatusText>
    ) : state.s === "failed" ? (
      <StatusText tone="warn">{state.text ? `${t.failed}: ${state.text}` : t.failed}</StatusText>
    ) : st.behind ? (
      <StatusText tone="on">{t.syncBehind(st.behind)}</StatusText>
    ) : null;
  return (
    <Row label={t.sync} hint={t.syncHint} leading={<IconTile icon={GitBranch} />}>
      {status}
      {state.s !== "busy" && state.s !== "merged" && (
        <Button size="sm" variant="outline" onClick={() => void run()}>
          {t.syncNow}
        </Button>
      )}
    </Row>
  );
}

/** Ana depo kurulumu: tek adımda yayın deposuna imzalı sürüm (GitHub'a gönderme yok; komutlar gösterilir). */
export function ReleaseGroup() {
  const t = installText;
  const [data, reload] = useJson<{ status: ReleaseStatus | null }>("/api/mensyn/release");
  const st = data?.status ?? null;
  const [picked, setPart] = useState<"beta" | "patch" | "minor" | "major" | null>(null);
  const [armed, press, disarm] = useConfirm();
  const [state, setState] = useState<{
    s: "idle" | "busy" | "done" | "failed";
    text?: string;
    push?: string[];
  }>({
    s: "idle",
  });
  if (!st) return null;
  // Son sürüm betaysa varsayılan bir sonraki beta (ör. beta.3 → beta.4).
  const part = picked ?? (st.suggest.beta ? "beta" : "minor");
  const version = (part === "beta" ? st.suggest.beta : st.suggest[part]) ?? st.suggest.minor;
  const cut = async () => {
    if (!press()) return;
    setState({ s: "busy" });
    const r = await post<ReleaseResult>("/api/mensyn/release", { version });
    if (r.ok && r.result) {
      setState({ s: "done", text: r.result.tag, push: r.result.push });
      reload();
    } else setState({ s: "failed", text: r.error ?? "" });
  };
  const hint = `${st.last ? t.releaseLast(st.last.replace(/^v/, "")) : t.releaseNone} · ${
    st.commits ? t.releaseCommits(st.commits, st.notes.length) : t.releaseNothing
  }`;
  return (
    <Group title={t.release} note={t.releaseHint}>
      <Row label={t.release} hint={hint} leading={<IconTile icon={Tag} />} stack>
        {state.s === "done" ? (
          <div className="flex flex-col gap-1.5">
            <StatusText tone="on">{t.releaseDone(state.text ?? version)}</StatusText>
            {state.push?.length ? (
              <>
                <span className="text-subtle-foreground text-[13px] leading-5">
                  {t.releasePush}
                </span>
                <pre className="bg-muted/60 text-foreground-soft overflow-x-auto rounded-lg px-3 py-2 font-mono text-[12px] leading-[18px] select-all">
                  {state.push.join("\n")}
                </pre>
              </>
            ) : null}
          </div>
        ) : !st.key ? (
          <StatusText tone="warn">{t.releaseNoKey}</StatusText>
        ) : st.publish && !st.publish.ready ? (
          <StatusText tone="warn">{t.releaseNoRepo(st.publish.repo)}</StatusText>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label={t.release}
              value={part}
              onChange={(p) => {
                setPart(p);
                disarm();
              }}
              disabled={state.s === "busy"}
              options={[
                ...(st.suggest.beta ? [{ id: "beta" as const, label: t.releaseBeta }] : []),
                { id: "patch", label: t.releasePatch },
                { id: "minor", label: t.releaseMinor },
                { id: "major", label: t.releaseMajor },
              ]}
            />
            {state.s === "busy" ? (
              <StatusText>{t.releasing}</StatusText>
            ) : (
              <Button
                size="sm"
                variant={armed ? "primary" : "outline"}
                onClick={() => void cut()}
                onBlur={disarm}
                disabled={!st.commits}
                data-surum-cikar
              >
                {armed ? t.releaseConfirm : t.releaseCut(version.replace(/^v/, ""))}
              </Button>
            )}
            {state.s === "failed" && (
              <span className="text-status-error text-[13px] leading-5">
                {t.failed}
                {state.text ? `: ${state.text}` : ""}
              </span>
            )}
          </div>
        )}
      </Row>
    </Group>
  );
}
