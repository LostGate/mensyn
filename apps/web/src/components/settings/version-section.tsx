"use client";

// Ayarlar > Sürüm: çalışan sürüm; sürüm klasörü düzeninde (kullanıcı kurulumu, Mensyn Aşama 3) yeni sürüm
// ve "Önceki sürüme dön". Durumu koordinatör yazar (/api/update); dönüş isteği oraya gider, koordinatör
// uygun anda betiği başlatır. Geliştirici kurulumunda yalnız sürüm ve commit görünür. Kurulum tipi ve
// tipe göre bölümler (çekirdek durumu, hata bildirimleri, katkı, sürüm çıkarma) install-panels.tsx.
import { useEffect, useState } from "react";
import { History, Package, RefreshCw } from "lucide-react";
import type { VersionSummary } from "@workspace/shared";
import { Button } from "@/components/ui/button";
import { settingsText } from "@/lib/strings-settings";
import { Group, IconTile, Row, SectionHeader } from "./controls";
import { RowsSkeleton, StatusText } from "./sections";
import { ContribGroup, InstallRows, ReleaseGroup, ReportsGroup } from "./install-panels";

const CHECK_MS = 8_000;

interface Reply {
  summary: VersionSummary | null;
  record: { status: string; message: string } | null;
}
interface Health {
  version?: string;
  commit?: string | null;
}

/** "v0.5.0" → "0.5.0" */
export const versionLabel = (tag: string | null | undefined) => (tag ?? "").replace(/^v/, "");

export function VersionSection() {
  const t = settingsText.version;
  const s = settingsText.sections.version;
  const [data, setData] = useState<Reply | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sent, setSent] = useState<"update" | "rollback" | null>(null);

  useEffect(() => {
    let off = false;
    const load = () => {
      Promise.all([
        fetch("/api/update", { cache: "no-store" }),
        fetch("/api/health", { cache: "no-store" }),
      ])
        .then(async ([u, h]) => {
          if (off) return;
          if (u.ok) setData((await u.json()) as Reply);
          if (h.ok) setHealth((await h.json()) as Health);
          if (!u.ok && !h.ok) setFailed(true);
        })
        .catch(() => !off && setFailed(true));
    };
    load();
    const id = setInterval(load, CHECK_MS);
    return () => {
      off = true;
      clearInterval(id);
    };
  }, []);

  const summary = data?.summary ?? null;
  const release = summary?.release ?? null;
  const status = summary?.status ?? "guncel";
  // Basıldıktan sonra koordinatör isteği alıp durumu değiştirene kadar düğme yeniden basılmasın.
  const [seenStatus, setSeenStatus] = useState(status);
  if (status !== seenStatus) {
    setSeenStatus(status);
    if (sent) setSent(null);
  }
  const busy = status === "istendi" || status === "uygulaniyor" || sent !== null;

  const send = async (action: "update" | "rollback") => {
    setSent(action);
    setConfirm(false);
    try {
      await fetch("/api/update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
    } catch {
      setSent(null);
    }
  };

  const loading = !data && !health && !failed;
  const running = release
    ? versionLabel(release.running)
    : [health?.version, health?.commit].filter(Boolean).join(" · ");
  const install = summary?.install ?? null;

  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      {failed && !data && (
        <p className="text-muted-foreground text-[14px]">{settingsText.loadFailed}</p>
      )}
      {loading && <RowsSkeleton rows={2} />}
      {(data || health) && (
        <Group note={release ? t.dataSafe : undefined}>
          <Row
            label={t.running}
            hint={release ? t.runningHintRelease : t.runningHintDeveloper}
            leading={<IconTile icon={Package} />}
          >
            <span className="text-foreground-soft font-mono text-[13px]" data-surum-calisan>
              {running || "—"}
            </span>
          </Row>
          {install && <InstallRows install={install} />}
          {release && (
            <Row
              label={t.update}
              hint={
                status === "basarisiz" ? t.failed : release.target ? t.updateHint : t.upToDateHint
              }
              leading={<IconTile icon={RefreshCw} />}
            >
              {busy ? (
                <StatusText>
                  {sent === "rollback" || (summary?.target && summary.target === release.previous)
                    ? t.rollingBack
                    : t.updating}
                </StatusText>
              ) : release.target ? (
                <>
                  <StatusText tone="on">{t.ready(versionLabel(release.target))}</StatusText>
                  <Button size="sm" onClick={() => void send("update")}>
                    {status === "basarisiz" ? t.retry : t.updateNow}
                  </Button>
                </>
              ) : (
                <StatusText tone="on">{t.upToDate}</StatusText>
              )}
            </Row>
          )}
          {release?.previous && (
            <Row
              label={t.previous(versionLabel(release.previous))}
              hint={t.previousHint}
              leading={<IconTile icon={History} />}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => (confirm ? void send("rollback") : setConfirm(true))}
                onBlur={() => setConfirm(false)}
                data-onceki-surum
              >
                {confirm ? t.rollbackConfirm : t.rollback}
              </Button>
            </Row>
          )}
        </Group>
      )}
      {install?.kind === "user" && <ReportsGroup />}
      {install?.kind === "developer" && <ContribGroup />}
      {install?.kind === "maintainer" && <ReleaseGroup />}
    </>
  );
}
