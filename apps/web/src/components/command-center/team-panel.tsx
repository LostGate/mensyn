"use client";

// Ekip (Vercel dağıtım özeti çizgisinde): durum noktası, ad, iş, süre; süzgeç çipleri; bugünün çizelgesi
// (iş defterindeki aralıklar) ve plan kullanımı (yalnız yüzde). Orta genişlikte üst satırda yalnız yüz
// özeti ve plan ölçerleri görünür (EkipOzeti, PlanOlcerleri).
import { useState } from "react";
import type { MemberActivity } from "@/lib/workshop/status";
import type { Timeline, IncomingItem, CommandCenterData } from "@/lib/command-center-types";
import { local, percent as yuzdeMetni } from "@/lib/language";
import { commandCenterTexts } from "@/lib/strings";
import { deliveredLabel, openTaskLabel, waitingLabel } from "@/lib/terminal-badge";
import { Face, shortDuration, durationText } from "./parts";

const t = commandCenterTexts;

/** bekliyor: sizi bekliyor; waiting: turu bitti ama işi sürüyor (boşta sayılmaz). */
export type TeamStatus = "calisiyor" | "bekliyor" | "waiting" | "bosta" | "hata" | "kapali";

export interface TeamMember {
  rol: string;
  ad: string;
  durum: TeamStatus;
  /** İkinci satır: "Proje · iş başlığı" ya da son teslim. */
  is: string;
  /** Sağdaki süre metni. */
  sure: string;
  /** Adın yanındaki durum yazısı (yoksa durumun kısa adı): "Test bekleniyor". */
  etiket?: string;
}

/**
 * Canlı etkinlik + gelen kutusu → ekip satırları (bekleyeni olan üye "sizi bekliyor"; turu bitmiş ama
 * ağır işi ya da açık görevi süren üye "bekliyor").
 */
export function teamMembers(
  roles: readonly { id: string; label: string }[],
  members: Record<string, MemberActivity | undefined>,
  incoming: readonly IncomingItem[],
  projectName: (label: string | undefined) => string | undefined,
  now: number,
): TeamMember[] {
  return roles.map((r) => {
    const u = members[r.id];
    const pending = incoming.find(
      (o) => o.kim?.rol === r.id && (o.tur === "soru" || o.tur === "izin" || o.tur === "onay"),
    );
    const status: TeamStatus = !u?.open
      ? "kapali"
      : pending
        ? "bekliyor"
        : u.waiting
          ? "waiting"
          : u.running
            ? "calisiyor"
            : "bosta";
    const taskOngoing = u?.task && !(u.lastDelivery && u.lastDelivery > u.task.time);
    // Teslim etmiş, incelemede bekleyen üye boştadır; ikinci satır yalnız sakin bir ibare taşır.
    const is =
      status === "bosta" && u?.delivered
        ? [deliveredLabel(u.delivered), u.delivered.title].filter(Boolean).join(" · ")
        : status === "bosta" && u?.openTask
          ? [openTaskLabel(u.openTask), u.openTask.title].filter(Boolean).join(" · ")
          : taskOngoing
            ? [projectName(u!.task!.project), u!.task!.title].filter(Boolean).join(" · ")
            : u?.lastDelivery
              ? t.sonTeslim(shortDuration(u.lastDelivery, now))
              : t.noIs;
    const duration =
      status === "bekliyor"
        ? shortDuration(pending!.zaman, now)
        : status === "waiting"
          ? shortDuration(u!.waiting!.since, now)
          : status === "calisiyor" && u?.turnStartedAt
            ? durationText(now - Date.parse(u.turnStartedAt))
            : taskOngoing
              ? shortDuration(u!.task!.time, now)
              : "—";
    return {
      rol: r.id,
      ad: r.label,
      durum: status,
      is,
      sure: duration,
      ...(status === "waiting" ? { etiket: waitingLabel(u!.waiting!) } : {}),
    };
  });
}

const faceStatus = (d: TeamStatus) => (d === "kapali" ? "bosta" : d);

export function TeamSummary({ uyeler: members }: { uyeler: TeamMember[] }) {
  const worker = members.filter((u) => u.durum === "calisiyor").length;
  const pending = members.filter((u) => u.durum === "bekliyor").length;
  const waiting = members.filter((u) => u.durum === "waiting").length;
  return (
    <div className="km-ekip-ozet">
      <span className="km-yuzler">
        {members.map((u) => (
          <Face
            key={u.rol}
            durum={faceStatus(u.durum)}
            etiket={`${u.ad}: ${t.teamStatus[u.durum]}`}
          />
        ))}
      </span>
      <span className="km-etiket">
        <b className="sayi">{worker}</b> {t.teamStatus.calisiyor}
        {waiting > 0 && (
          <>
            {" · "}
            <b className="sayi">{waiting}</b> {t.teamStatus.waiting}
          </>
        )}
        {pending > 0 && (
          <>
            {" · "}
            <b className="sayi">{pending}</b> {t.teamStatus.bekliyor}
          </>
        )}
      </span>
    </div>
  );
}

function Meter({ etiket: label, yuzde: percent }: { etiket: string; yuzde: number | null }) {
  return (
    <div className="km-olcer">
      <span className="km-etiket">{label}</span>
      <PlanBar yuzde={percent} etiket={label} />
    </div>
  );
}

export function PlanMeters({ plan }: { plan: CommandCenterData["plan"] }) {
  return (
    <div className="km-plan">
      <Meter etiket={t.sessionShort} yuzde={plan.oturum} />
      <Meter etiket={t.hafta} yuzde={plan.hafta} />
    </div>
  );
}

const hourLabel = (ms: number) =>
  new Date(ms).toLocaleTimeString(local(), { hour: "2-digit", hourCycle: "h23" }).slice(0, 2);

function TodayTimeline({ c }: { c: Timeline }) {
  const percent = (ms: number) => ((ms - c.bas) / (c.bit - c.bas)) * 100;
  // Çubuklar yalnız çizim alanında: eksenin dışındaki parça kırpılır (ad sütununa taşmaz).
  const limit = (ms: number) => Math.min(100, Math.max(0, percent(ms)));
  const hour = 3_600_000;
  const total = Math.round((c.bit - c.bas) / hour);
  const step = total <= 12 ? 3 : 4;
  const marks: number[] = [];
  for (let h = 0; h <= total; h += step) marks.push(c.bas + h * hour);
  if (marks.at(-1) !== c.bit) marks.push(c.bit);
  return (
    <div className="km-cizelge">
      <div className="km-ust2">
        <span className="km-etiket">{t.todayTimeline}</span>
        <span className="km-lejant km-etiket">
          <span>
            <i data-tur="calisti" />
            {t.legend.ran}
          </span>
          <span>
            <i data-tur="bekledi" />
            {t.legend.waited}
          </span>
          <span>
            <i data-tur="hata" />
            {t.legend.hata}
          </span>
        </span>
      </div>
      {c.satirlar.map((s) => (
        <div className="km-cz" key={s.rol}>
          <span>{s.ad}</span>
          <div className="km-serit">
            {s.araliklar.map((a, i) => (
              <i
                key={i}
                data-tur={a.tur}
                style={{
                  left: `min(${limit(a.bas)}%, calc(100% - 4px))`,
                  width: `${Math.max(0, limit(a.bit) - limit(a.bas))}%`,
                }}
                title={`${new Date(a.bas).toLocaleTimeString(local(), { hour: "2-digit", minute: "2-digit" })}–${new Date(a.bit).toLocaleTimeString(local(), { hour: "2-digit", minute: "2-digit" })}`}
              />
            ))}
            <span className="km-simdi" style={{ left: `${percent(c.simdi)}%` }} />
          </div>
        </div>
      ))}
      <div className="km-eksen" aria-hidden>
        <span />
        <div>
          {marks.map((m) => (
            <span key={m} style={{ left: `${percent(m)}%` }}>
              {hourLabel(m)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

type Filter = "tumu" | "calisiyor" | "waiting" | "bekliyor" | "hata";

export function TeamColumn({
  uyeler: members,
  cizelge: timeline,
  plan,
}: {
  uyeler: TeamMember[];
  cizelge: Timeline;
  plan: CommandCenterData["plan"];
}) {
  const [filter, setFilter] = useState<Filter>("tumu");
  const number = (d: Filter) =>
    d === "tumu" ? members.length : members.filter((u) => u.durum === d).length;
  const chips = (["tumu", "calisiyor", "waiting", "bekliyor", "hata"] as const).filter(
    (d) => d === "tumu" || number(d) > 0,
  );
  const visible = filter === "tumu" ? members : members.filter((u) => u.durum === filter);
  return (
    <section className="km-panel km-ekip-sutun" aria-labelledby="km-ekip">
      <div className="km-panel-ust">
        <span className="km-k-baslik" id="km-ekip">
          {t.ekip}
        </span>
        <div className="km-sekmeler" role="tablist" aria-label={t.ekip}>
          {chips.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={filter === d}
              className="km-sekme"
              onClick={() => setFilter(d)}
              title={d === "tumu" ? undefined : t.teamStatus[d]}
            >
              {d === "tumu" ? (
                t.wholeTeam
              ) : (
                <i
                  className="km-nokta"
                  data-durum={d}
                  // Bekliyor noktası halkadır: halka gölgesi kalır.
                  style={{ width: 6, height: 6, ...(d === "waiting" ? {} : { boxShadow: "none" }) }}
                />
              )}
              <b className="sayi">{number(d)}</b>
            </button>
          ))}
        </div>
      </div>
      <div className="km-ekip-liste">
        {visible.map((u) => (
          <div className="km-ek-satir" key={u.rol}>
            <i className="km-nokta" data-durum={u.durum} aria-hidden />
            <div style={{ minWidth: 0 }}>
              <div className="km-n">
                {u.ad}
                {u.durum !== "calisiyor" && (
                  <em data-durum={u.durum}>{u.etiket ?? t.teamStatus[u.durum]}</em>
                )}
              </div>
              <div className="km-w">{u.is}</div>
            </div>
            <time className="sayi">{u.sure}</time>
          </div>
        ))}
      </div>
      <TodayTimeline c={timeline} />
      <div className="km-plan-blok">
        <span className="km-etiket">{t.plan}</span>
        <div className="km-olcer">
          <span>{t.oturum}</span>
          <PlanBar yuzde={plan.oturum} etiket={t.oturum} />
        </div>
        <div className="km-olcer">
          <span>{t.hafta}</span>
          <PlanBar yuzde={plan.hafta} etiket={t.hafta} />
        </div>
      </div>
    </section>
  );
}

function PlanBar({ yuzde: percent, etiket: label }: { yuzde: number | null; etiket: string }) {
  const v = percent === null ? null : Math.max(0, Math.min(100, percent));
  return (
    <>
      <span
        className="km-cubuk"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={v ?? undefined}
      >
        <i
          style={{ width: `${v ?? 0}%` }}
          data-esik={v !== null && v >= 85 ? "uyari" : undefined}
        />
      </span>
      <span className="km-yuzde sayi">{v === null ? "—" : yuzdeMetni(Math.round(v))}</span>
    </>
  );
}
