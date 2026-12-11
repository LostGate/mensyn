"use client";

// Gündem komuta merkezi (2026-12-03, #129; onaylı v2 taslak): tek ekran. Solda gelen kutusu, ortada yol
// haritası ilerleme grafiği ve proje tablosu, geniş ekranda sağda ekip (durum, bugünün çizelgesi, plan).
// İlk veri sunucudan; sonra /api/meeting/stream (SSE) ile canlı, ekip /api/team/stream ile.
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { DropdownMenu } from "@/components/chat/dropdown-menu";
import { useTeamActivity } from "@/components/team/use-team-activity";
import { useLiveRoleLabels } from "@/components/first-setup";
import type { CommandCenterData } from "@/lib/command-center-types";
import { commandCenterTexts } from "@/lib/strings";
import { meetingAddress } from "@/lib/page-urls";
import { TeamSummary, TeamColumn, PlanMeters, teamMembers } from "./team-panel";
import { IncomingBox } from "./inbox";
import { ProgressChart } from "./progress-chart";
import { ProjectTable } from "./project-table";
import "./command-center.css";

const t = commandCenterTexts;
const INTERVALS = [28, 56, 84] as const;
const NO_ROLES: readonly { id: string; label: string }[] = [];

/** Grafik aralığı: uygulamanın açılır menüsü (klavye, Esc, seçilide onay işareti); aşağı açılır. */
function IntervalSelector({ gun: day, onSelect }: { gun: number; onSelect: (g: number) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="km-secim"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.intervalLabel}: ${t.interval[day]}`}
        data-acik={open || undefined}
        onClick={() => setOpen((a) => !a)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {t.interval[day]}
        <ChevronDown aria-hidden />
      </button>
      <DropdownMenu
        acik={open}
        kapat={() => setOpen(false)}
        anchor={button}
        alignment="sag"
        direction="asagi"
        width={176}
        etiket={t.intervalLabel}
        ogeler={INTERVALS.map((g) => ({
          id: String(g),
          etiket: t.interval[g]!,
          selected: g === day,
        }))}
        onSelect={(id) => onSelect(Number(id))}
      />
    </>
  );
}

const Incoming = memo(IncomingBox);
const Chart = memo(ProgressChart);
const Table = memo(ProjectTable);

function useCommandCenterFlow(first: CommandCenterData): CommandCenterData {
  const [data, setData] = useState(first);
  // Sunucu yeniden çizince (router.refresh) yeni ilk veri geçerli olur.
  const [previousFirst, setPreviousFirst] = useState(first);
  if (previousFirst !== first) {
    setPreviousFirst(first);
    setData(first);
  }
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const flow = new EventSource("/api/meeting/stream");
    flow.addEventListener("veri", (e) => {
      try {
        setData(JSON.parse((e as MessageEvent<string>).data) as CommandCenterData);
      } catch {
        // bozuk kayıt: sıradakini bekle
      }
    });
    return () => flow.close();
  }, []);
  return data;
}

/** Göreli süreler yarım dakikada bir tazelenir. */
function useNow(interval = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

export function CommandCenter({ first }: { first: CommandCenterData }) {
  const data = useCommandCenterFlow(first);
  const now = useNow();
  // Çalışanlar güncel kurulumdan (sayı ve adlar Ayarlar'dan değişir).
  const workers = useLiveRoleLabels(NO_ROLES);
  const { members } = useTeamActivity(workers);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [day, setDay] = useState<number>(56);

  const projectName = useMemo(() => {
    const names = new Map(data.projeler.map((p) => [p.slug, p.ad]));
    return (label: string | undefined) => (label ? (names.get(label) ?? label) : undefined);
  }, [data.projeler]);
  const team = useMemo(
    () => teamMembers(workers, members, data.gelen, projectName, now),
    [members, data.gelen, projectName, now],
  );
  const selected =
    data.projeler.find((p) => p.slug === selectedProject)?.slug ??
    data.projeler.find((p) => p.harita)?.slug ??
    null;

  return (
    <div className="km-kap">
      <div className="km">
        <div className="km-ust">
          <div className="km-baslik">
            <h1>{t.baslik}</h1>
            <Link className="km-gecmis" href={meetingAddress({ sekme: "ozetler" })}>
              {t.gecmis}
            </Link>
          </div>
          <div className="km-ust-sag">
            <TeamSummary uyeler={team} />
            <span className="km-ayrac" aria-hidden />
            <PlanMeters plan={data.plan} />
          </div>
        </div>
        <div className="km-izgara">
          <Incoming gelen={data.gelen} now={now} />
          <section className="km-panel" aria-labelledby="km-projeler">
            <div className="km-panel-ust">
              <div className="km-sol">
                <span className="km-k-baslik" id="km-projeler">
                  {t.projeler}
                </span>
                <span className="km-etiket">{t.projectsSub}</span>
              </div>
              <IntervalSelector gun={day} onSelect={setDay} />
            </div>
            <Chart grafik={data.grafik} gun={day} selected={selected} />
            <Table
              projeler={data.projeler}
              selected={selected}
              onSelect={setSelectedProject}
              now={now}
            />
          </section>
          <TeamColumn uyeler={team} cizelge={data.cizelge} plan={data.plan} />
        </div>
      </div>
    </div>
  );
}
