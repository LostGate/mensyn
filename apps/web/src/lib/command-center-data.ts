// Gündem komuta merkezi verisi (sunucu, 2026-12-03 #129). Kaynaklar (yeni üretici yok, model çağrısı yok):
//  - gelen kutusu: bekleyenler (toplanti.ts: soru, anket, izin, onay kartı), açık yol kayıtları
//    (karar, takıldı), iş defteri (son 24 saatte onaylanan iş = biten sonuç; bayat kapanan iş = takıldı)
//  - projeler: yol haritası (kapanan madde / toplam madde), kenar çubuğu sırası (tek sıra)
//  - ekip çizelgesi: iş defterindeki bugünkü işlerin aralıkları; plan: kullanım yoklaması (yüzde)
// Ertelenen/kapatılan satırlar konu defterinden (`gelen:<anahtar>`) süzülür.
import { statSync } from "node:fs";
import { join } from "node:path";
import { stateFile } from "@workspace/shared/yerlesim";
import {
  openPathRecords,
  stageTransitions,
  getTeamActivity,
  progressHistory,
  topicLedger,
  projectSlug,
  meetingPending,
  meetingProjects,
  pathMaps,
  pathSummary,
  type TeamActivity,
  type MeetingPending,
  type MeetingProject,
  type PathMap,
  type PathRecord,
} from "@workspace/db";
import { roleLabel, isTopicHidden, type CourseTask, type TopicRecord } from "@workspace/shared";
import { getDb } from "./db";
import { freshWorkerRoles } from "./team-server";
import { teamFolder } from "./team-shutdown";
import { TASK_LEDGER_FILE, ledgerTasks } from "./task-progress-data";
import type {
  ApprovalCardView,
  Timeline,
  TimelineInterval,
  IncomingItem,
  IncomingProject,
  IncomingType,
  Chart,
  CommandCenterData,
  ProjectStatus,
  ProjectRow,
  MemberStatus,
} from "./command-center-types";
import { getProjects } from "./queries";
import { doneLine } from "./meeting-data";
import { getUsageView } from "./usage";
import { approvalCards } from "./approvals";
import { approvalCardView } from "./approval-card-view";
import { commandCenterLibText } from "./strings-lib";
import { texts } from "./strings";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Biten sonuç gelen kutusunda bu kadar kalır (sonra yalnız projenin son hareketinde görünür). */
export const RESULT_WINDOW_MS = 24 * HOUR_MS;
/** Kendiliğinden (bayat) kapanan iş bu kadar süre "takıldı" satırı olur. */
export const STUCK_WINDOW_MS = 48 * HOUR_MS;
/** Grafik verisi: 12 hafta (ekranda 4/8/12 hafta seçilir). */
export const CHART_DAY = 84;

const roleName = (role: string) => roleLabel(role);
const isWorker = (role: string) => role.startsWith("calisan");

/** Gelen kutusu satırının konu defteri kimliği. */
export const incomingIdentity = (key: string) => `gelen:${key}`;

const single = (s: string, max = 140) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

function pendingType(b: MeetingPending): IncomingType {
  if (b.kind === "onay-karti") return "onay";
  if (b.kind === "izin" || b.kind === "koordinator-izin") return "izin";
  return "soru";
}

export interface IncomingInput {
  projeler: readonly MeetingProject[];
  bekleyenler: readonly MeetingPending[];
  kayitlar: readonly PathRecord[];
  isler: readonly CourseTask[];
  defter: readonly TopicRecord[];
  now: number;
  /** Bekleyen onay kartlarının görünümü (kimliğe göre); öğe açıklama ve görselleri buradan alır. */
  kartlar?: ReadonlyMap<string, ApprovalCardView>;
}

/** Saf derleme: gelen kutusu satırları (kararı bekleyenler önce, sonra bilgi; her grupta en yeni önce). */
export function gatherIncoming(g: IncomingInput): IncomingItem[] {
  const project = (label: string | null | undefined): IncomingProject | null => {
    const slug = projectSlug(label, g.projeler);
    const p = slug ? g.projeler.find((x) => x.slug === slug) : undefined;
    return p ? { slug: p.slug, ad: p.name, renk: p.color ?? "blue" } : null;
  };
  const list: IncomingItem[] = [];
  for (const b of g.bekleyenler) {
    const type = pendingType(b);
    const p = project(b.project);
    const who = isWorker(b.sender.id) ? { rol: b.sender.id, ad: b.sender.name } : null;
    const card = b.kind === "onay-karti" ? g.kartlar?.get(b.kartId) : undefined;
    list.push({
      anahtar: b.anahtar,
      tur: type,
      grup: "karar",
      proje: p,
      kim: who,
      baslik: card
        ? single(card.title, 240)
        : single(b.kind === "onay-karti" ? b.summary.replace(/^#\d+\s*/, "") : b.summary),
      alt: [
        p?.ad ?? texts.sohbet.genel,
        ...(who
          ? [`${who.ad} ${commandCenterLibText.typeSub[type]}`]
          : [commandCenterLibText.typeSub[type]]),
        ...(b.kind === "onay-karti" ? [`#${b.no}`] : []),
      ],
      zaman: b.time,
      kaynak:
        b.kind === "onay-karti"
          ? { tip: "kart", id: b.kartId, no: b.no, eylem: b.action }
          : { tip: "bekleyen" },
      ...(b.kind === "onay-karti" ? {} : { bekleyen: b }),
      ...(card ? { kart: card } : {}),
      kapatilabilir: false,
    });
  }
  for (const k of g.kayitlar) {
    const p = project(k.project);
    list.push({
      anahtar: `yol:${k.id}`,
      tur: k.kind,
      grup: "karar",
      proje: p,
      kim: null,
      baslik: single(k.text),
      alt: [
        p?.ad ?? k.project,
        commandCenterLibText.typeSub[k.kind],
        ...(k.kaynak ? [k.kaynak] : []),
      ],
      zaman: k.olusturuldu,
      kaynak: { tip: "yol", id: k.id },
      kapatilabilir: true,
    });
  }
  for (const i of g.isler) {
    const p = project(i.project);
    const title = i.title?.trim() || i.topic || commandCenterLibText.isNo(i.no);
    if (i.status === "onay") {
      const an = i.deliveredAt ?? i.updatedAt;
      if (g.now - an > RESULT_WINDOW_MS) continue;
      list.push({
        anahtar: `is:${i.no}`,
        tur: "sonuc",
        grup: "bilgi",
        proje: p,
        kim: { rol: i.role, ad: roleName(i.role) },
        baslik: single((i.result && doneLine(i.result)) || title),
        alt: [
          p?.ad ?? commandCenterLibText.genel,
          roleName(i.role),
          commandCenterLibText.taskNoSmall(i.no),
        ],
        zaman: new Date(an).toISOString(),
        kaynak: { tip: "is", no: i.no },
        kapatilabilir: true,
      });
    } else if (i.status === "yarida" && i.staleClosedAt) {
      if (g.now - i.staleClosedAt > STUCK_WINDOW_MS) continue;
      list.push({
        anahtar: `is:${i.no}`,
        tur: "takildi",
        grup: "karar",
        proje: p,
        kim: { rol: i.role, ad: roleName(i.role) },
        baslik: single(title),
        alt: [
          p?.ad ?? commandCenterLibText.genel,
          commandCenterLibText.progressStopped(roleName(i.role)),
          commandCenterLibText.taskNoSmall(i.no),
        ],
        zaman: new Date(i.staleClosedAt).toISOString(),
        kaynak: { tip: "is", no: i.no },
        kapatilabilir: true,
      });
    }
  }
  const visible = list.filter(
    (o) =>
      !isTopicHidden(g.defter, {
        kind: "not",
        text: o.baslik,
        identity: incomingIdentity(o.anahtar),
      }),
  );
  const newestFirst = (a: IncomingItem, b: IncomingItem) => b.zaman.localeCompare(a.zaman);
  return [
    ...visible.filter((o) => o.grup === "karar").sort(newestFirst),
    ...visible.filter((o) => o.grup === "bilgi").sort(newestFirst),
  ];
}

export interface ProjectInput {
  projeler: readonly { slug: string; name: string; accentColor: string }[];
  /** ToplantiProjesi listesi (slug eşlemesi için). */
  tanimlar: readonly MeetingProject[];
  haritalar: readonly PathMap[];
  kayitlar: readonly PathRecord[];
  ekip: TeamActivity | null;
  bekleyenler: readonly MeetingPending[];
  isler: readonly CourseTask[];
}

/** Saf derleme: proje tablosu satırları (kenar çubuğu sırasıyla). */
export function projectRows(g: ProjectInput): ProjectRow[] {
  const pendingRole = new Set(g.bekleyenler.flatMap((b) => ("rol" in b ? [b.rol] : [])));
  return g.projeler.map((p) => {
    const h = g.haritalar.find((x) => x.project === p.slug) ?? null;
    const o = h ? pathSummary(h) : null;
    const record = (type: "takildi" | "karar") =>
      g.kayitlar.find((k) => k.project === p.slug && k.kind === type) ?? null;
    const stuck = record("takildi");
    const decision = record("karar");
    const status: ProjectStatus = !h
      ? "yok"
      : stuck
        ? "takildi"
        : decision
          ? "karar"
          : o?.suAnki
            ? "yolunda"
            : "baslamadi";
    const team: ProjectRow["ekip"] = [];
    for (const [role, u] of Object.entries(g.ekip?.members ?? {})) {
      if (!u?.task || !isWorker(role)) continue;
      if (u.lastDelivery && u.lastDelivery > u.task.time) continue;
      if (projectSlug(u.task.project, g.tanimlar) !== p.slug) continue;
      const d: MemberStatus = pendingRole.has(role)
        ? "bekliyor"
        : u.running
          ? "calisiyor"
          : "bosta";
      team.push({ rol: role, ad: roleName(role), durum: d });
    }
    const lastTask = g.isler
      .filter((i) => projectSlug(i.project, g.tanimlar) === p.slug)
      .reduce((m, i) => Math.max(m, i.updatedAt), 0);
    const candidates = [
      o?.sonHareket ?? null,
      lastTask ? new Date(lastTask).toISOString() : null,
    ].filter((x): x is string => !!x);
    return {
      slug: p.slug,
      ad: p.name,
      renk: p.accentColor,
      harita: !!h,
      oran: o ? o.ratio : null,
      kapanan: o?.kapanan ?? 0,
      toplam: o?.total ?? 0,
      asama: o?.suAnki ? { sira: o.suAnki.sira, ad: o.suAnki.name, sayi: o.asamaSayisi } : null,
      durum: status,
      durumMetni: status === "takildi" ? stuck!.text : status === "karar" ? decision!.text : null,
      ekip: team,
      sonHareket: candidates.sort().at(-1) ?? null,
    };
  });
}

/** Yerel gün başı (ms). */
const dayStart = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Saf derleme: yol haritası olan projelerin ilerleme serileri (12 hafta, günlük). */
export function gatherChart(
  projects: readonly { slug: string; name: string; accentColor: string }[],
  maps: readonly PathMap[],
  now: Date,
): Chart {
  const todayStart = dayStart(now.getTime());
  const from = new Date(todayStart - CHART_DAY * DAY_MS);
  const series = projects.flatMap((p) => {
    const h = maps.find((x) => x.project === p.slug);
    if (!h) return [];
    const o = pathSummary(h);
    if (!o.total) return [];
    const transitions = stageTransitions(h, from).map((g) => ({
      gun: CHART_DAY - Math.round((todayStart - dayStart(Date.parse(g.tarih))) / DAY_MS),
      asama: g.asama,
      tur: g.kind,
    }));
    return [
      {
        slug: p.slug,
        ad: p.name,
        renk: p.accentColor,
        degerler: progressHistory(h, { gun: CHART_DAY, now }),
        toplam: o.total,
        asamaSayisi: o.asamaSayisi,
        suAnki: o.suAnki ? { sira: o.suAnki.sira, ad: o.suAnki.name } : null,
        gecisler: transitions.filter((g) => g.gun >= 0 && g.gun <= CHART_DAY),
      },
    ];
  });
  return { bugun: new Date(todayStart).toLocaleDateString("en-CA"), seriler: series };
}

/**
 * Saf derleme: bugünün ekip çizelgesi. Her iş verildiği andan teslimine (açıksa şimdiye) bir aralıktır.
 * Şu an soru bekleyen işin son güncellemeden sonrası "bekledi"; kendiliğinden kapanan iş kapandığı
 * anda "hata" işaretidir. Eksen 08:00'den (daha erken iş varsa ondan, en çok 12 saat geriden) başlar,
 * en az 10 saattir.
 */
export function gatherTimeline(tasks: readonly CourseTask[], now: number): Timeline {
  const day = dayStart(now);
  const lines = freshWorkerRoles().map((r) => {
    const intervals: TimelineInterval[] = [];
    for (const i of tasks) {
      if (i.role !== r.id) continue;
      const end =
        i.status === "verildi" || i.status === "calisiyor" || i.status === "bekliyor"
          ? now
          : (i.deliveredAt ?? i.updatedAt);
      const start = Math.max(i.givenAt, day);
      if (end <= day || start >= now) continue;
      if (i.status === "bekliyor" && i.updatedAt > start) {
        intervals.push({ bas: start, bit: i.updatedAt, tur: "calisti" });
        intervals.push({ bas: Math.max(i.updatedAt, day), bit: now, tur: "bekledi" });
      } else if (i.status === "yarida" && i.staleClosedAt) {
        intervals.push({ bas: start, bit: Math.min(i.updatedAt, now), tur: "calisti" });
        if (i.staleClosedAt >= day)
          intervals.push({ bas: i.staleClosedAt, bit: i.staleClosedAt, tur: "hata" });
      } else {
        intervals.push({ bas: start, bit: Math.min(end, now), tur: "calisti" });
      }
    }
    return { rol: r.id, ad: r.label, araliklar: intervals.sort((a, b) => a.bas - b.bas) };
  });
  // Eksen gün başında (00) başlar, şimdiye kadar açılır; en az 10 saat; 3 saatlik (12 saati aşarsa
  // 4 saatlik) işaretlere oturur. Gece yarısını aşan iş yukarıda 00'da kesildi, sol kenardan başlar.
  const start = day;
  const hour = Math.max(10, Math.ceil((now - start) / HOUR_MS));
  const step = hour <= 12 ? 3 : 4;
  const bit = start + Math.ceil(hour / step) * step * HOUR_MS;
  return { bas: start, bit, simdi: now, satirlar: lines };
}

function safe<T>(f: () => T, backup: T): T {
  try {
    return f();
  } catch {
    return backup;
  }
}

/** Sayfa ve canlı akış için tam veri. */
// İş defteri yalnız değişince yeniden ayrıştırılır (canlı akış 400 ms'de bir okur).
let ledgerCache: { anahtar: string; isler: CourseTask[] } | null = null;
function readTasks(folder: string): CourseTask[] {
  let key: string;
  try {
    const d = statSync(stateFile(folder, TASK_LEDGER_FILE));
    key = `${folder}|${d.mtimeMs}|${d.size}`;
  } catch {
    return [];
  }
  if (ledgerCache?.anahtar !== key) ledgerCache = { anahtar: key, isler: ledgerTasks(folder) };
  return ledgerCache.isler;
}

/** Kararı bekleyen onay kartlarının görünümü (yalnız gelen kutusundakiler). */
function pendingCardViews(pending: readonly MeetingPending[]): Map<string, ApprovalCardView> {
  const ids = new Set(pending.flatMap((b) => (b.kind === "onay-karti" ? [b.kartId] : [])));
  const out = new Map<string, ApprovalCardView>();
  if (!ids.size) return out;
  for (const k of approvalCards(false)) {
    if (!ids.has(k.id)) continue;
    const v = safe<ApprovalCardView | null>(() => approvalCardView(k), null);
    if (v) out.set(k.id, v);
  }
  return out;
}

export function commandCenterData(now = Date.now()): CommandCenterData {
  const db = getDb();
  const definitions = meetingProjects(db);
  const projects = getProjects();
  const pending = safe(() => meetingPending(db, definitions), []);
  const records = safe(() => openPathRecords(db, new Date(now)), []);
  const maps = safe(() => pathMaps(db), []);
  const folder = teamFolder();
  const tasks = folder ? readTasks(folder) : [];
  const team = safe(() => getTeamActivity(db), null);
  const usage = safe(() => getUsageView(now), null);
  return {
    gelen: gatherIncoming({
      projeler: definitions,
      bekleyenler: pending,
      kayitlar: records,
      isler: tasks,
      defter: safe(() => topicLedger(db), []),
      now,
      kartlar: pendingCardViews(pending),
    }),
    projeler: projectRows({
      projeler: projects,
      tanimlar: definitions,
      haritalar: maps,
      kayitlar: records,
      ekip: team,
      bekleyenler: pending,
      isler: tasks,
    }),
    grafik: gatherChart(projects, maps, new Date(now)),
    cizelge: gatherTimeline(tasks, now),
    plan: { oturum: usage?.session.percent ?? null, hafta: usage?.week.percent ?? null },
  };
}

export { DAY_MS as GUN_MS };
