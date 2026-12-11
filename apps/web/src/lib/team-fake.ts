// Ekip ızgarası için sahte veri (?sahte=1): koordinatör ve terminal sunucusu yokken kartların
// çalışan / cevap bekleyen / bekliyor (ağır iş) / boşta / teslim etti (incelemede, onayında) / açık görevi
// teslim edilmemiş boşta / kapalı hâllerini denemek, ekran görüntüsü ve CPU ölçümü için.
// `&ekip=olcum` → 2 çalışan + 4 boşta (CPU önce/sonra ölçümünün sabit senaryosu).
import type { TaskCourse } from "@workspace/shared";
import type { MemberActivity } from "@/lib/workshop/status";
import type { TeamPending } from "@/lib/team-pending";
import type { ContextIndicator } from "@/components/team/use-team-activity";

export type FakeScenario = "vitrin" | "olcum";

/** Adres sahte ekip istiyor mu; istiyorsa senaryo. Sunucuda ve normal açılışta null. */
export function fakeTeamScenario(search: string | null | undefined): FakeScenario | null {
  if (!search) return null;
  const q = new URLSearchParams(search);
  if (!q.has("sahte")) return null;
  return q.get("ekip") === "olcum" ? "olcum" : "vitrin";
}

export interface FakeTeam {
  members: Record<string, MemberActivity | undefined>;
  baglamlar: Record<string, ContextIndicator>;
  /** Terminal bağlantısı: kapalı üye "kapali", diğerleri "acik". */
  durumlar: Record<string, "acik" | "kapali">;
  tasks: TaskCourse[];
  bekleyenler: TeamPending[];
}

const before = (now: number, minutes: number) => new Date(now - minutes * 60_000).toISOString();

const CLOSE = { status: "guvenli" as const, items: [], surer: false };

function worker(
  now: number,
  p: {
    title: string;
    project: string;
    kind: "komut" | "yaziyor" | "okuyor" | "test";
    detail: string;
    dk: number;
  },
): MemberActivity {
  return {
    open: true,
    running: true,
    lastOutput: null,
    action: { kind: p.kind, detail: p.detail, time: before(now, 0.1) },
    task: { title: p.title, project: p.project, time: before(now, p.dk) },
    turnStartedAt: before(now, p.dk),
    steps: [
      {
        id: "a1",
        kind: "okuma",
        tool: "Read",
        argument: "team-view.tsx",
        text: "",
        done: true,
        time: before(now, 3),
      },
      {
        id: "a2",
        kind: "dosya",
        tool: "Edit",
        argument: "globals.css",
        text: "",
        added: 24,
        removed: 8,
        done: true,
        time: before(now, 2),
      },
      {
        id: "a3",
        kind: "komut",
        tool: "Bash",
        argument: "npm test -- kart",
        text: "",
        done: false,
        time: before(now, 0.2),
      },
    ],
  };
}

function idle(now: number, title: string, project: string, minutes: number): MemberActivity {
  return {
    open: true,
    running: false,
    lastOutput: null,
    task: { title: title, project: project, time: before(now, minutes + 40) },
    lastDelivery: before(now, minutes),
    steps: [
      {
        id: "b1",
        kind: "mesaj",
        text: "Handed over to the coordinator",
        done: true,
        time: before(now, minutes),
      },
    ],
  };
}

function taskRecord(
  now: number,
  no: number,
  role: string,
  topic: string,
  project: string,
  steps: string[],
  complete: number,
  done = false,
  minutes = 20,
): TaskCourse {
  const list = steps.map((text, i) => ({
    text: text,
    status:
      done || i < complete
        ? ("bitti" as const)
        : i === complete
          ? ("suruyor" as const)
          : ("bekliyor" as const),
  }));
  return {
    no,
    role: role,
    project: project,
    topic: topic,
    status: done ? "teslim" : "calisiyor",
    done: done,
    basladi: now - minutes * 60_000,
    sureMs: minutes * 60_000,
    asama: done ? null : { complete: complete, total: steps.length, name: steps[complete] ?? null },
    steps: list,
    simdi: null,
    tahmin: null,
    kapat: CLOSE,
  };
}

/** Son model isteğinin sahte kullanımı: toplamın çoğu önbellekten. */
function dump(now: number, total: number): NonNullable<ContextIndicator["contextDump"]> {
  const written = Math.round(total * 0.04);
  return {
    son: {
      cacheRead: total - written - 3,
      cacheWritten: written,
      input: 3,
      output: 412,
      time: before(now, 0.3),
    },
  };
}

export function fakeTeam(scenario: FakeScenario, now = Date.now()): FakeTeam {
  const members: FakeTeam["members"] = {
    calisan1: worker(now, {
      title: "Scroll fix on the Files page",
      project: "Mensyn",
      kind: "test",
      detail: "npm test -- dosyalar",
      dk: 7,
    }),
    calisan2: worker(now, {
      title: "Locking robot arm joint limits in software",
      project: "Desk Robot",
      kind: "yaziyor",
      detail: "joint-limits.ts",
      dk: 18,
    }),
    calisan3: {
      open: true,
      running: false,
      lastOutput: null,
      action: { kind: "cevap", time: before(now, 4) },
      task: {
        title: "Two directions for the presentation cover",
        project: "Launch Video",
        time: before(now, 25),
      },
    },
    // Turu bitti, terminali boş istemde; açık görevi teslim edilmedi: boştadır, "Görev açık · başlamadı".
    calisan4: {
      open: true,
      running: false,
      lastOutput: null,
      task: { title: "Sheep grow up", project: "Sheep Coin", time: before(now, 50) },
      openTask: {
        no: 244,
        title: "Sheep grow up",
        started: false,
        done: 0,
        total: 5,
        since: before(now, 50),
      },
    },
    // Turu bitti, kendi teslim kontrolü (work land) ağır iş sırasında koşuyor: bekliyor.
    calisan5: {
      open: true,
      running: false,
      lastOutput: null,
      task: {
        title: "Open-source CI with safe defaults",
        project: "Mensyn",
        time: before(now, 38),
      },
      waiting: { kind: "heavy", job: "test", detail: "work land", since: before(now, 4) },
    },
    calisan6: { open: false, running: false, lastOutput: null },
    // Teslim etti, koordinatörün incelemesinde: boşta gibi sakin, küçük ibare (7: inceleme, 8: onay kartı).
    calisan7: {
      ...idle(now, "Delivered-state card copy", "Mensyn", 12),
      delivered: { no: 104, title: "Delivered-state card copy", since: before(now, 12) },
    },
    calisan8: {
      ...idle(now, "Darker dark theme", "Mensyn", 35),
      delivered: { no: 105, title: "Darker dark theme", since: before(now, 35), card: true },
    },
  };
  const states: FakeTeam["durumlar"] = {
    calisan1: "acik",
    calisan2: "acik",
    calisan3: "acik",
    calisan4: "acik",
    calisan5: "acik",
    calisan6: "kapali",
    calisan7: "acik",
    calisan8: "acik",
  };
  const tasks: TaskCourse[] = [
    taskRecord(
      now,
      101,
      "calisan1",
      "Scroll fix on the Files page",
      "workspace",
      [
        "Find where the bug is",
        "Fix the scroll container",
        "Check 1366×768 and 1920×1080 in Electron",
        "Tests",
      ],
      2,
      false,
      7,
    ),
    taskRecord(
      now,
      102,
      "calisan2",
      "Locking robot arm joint limits in software",
      "desk-robot",
      [
        "Read the current limit values",
        "Move the limits into the firmware",
        "Limit warning in Studio",
        "Try it in simulation",
        "Hand over",
      ],
      1,
      false,
      18,
    ),
    // 50 dk önce verildi, hiç ilerleme yazılmadı (terminal boş istemde): 0/5.
    taskRecord(
      now,
      244,
      "calisan4",
      "Sheep grow up",
      "koyun-coin",
      ["Stages by shear count", "Old age", "Ascend at day end", "Mixed start flock", "Tests"],
      0,
      false,
      50,
    ),
    taskRecord(
      now,
      103,
      "calisan5",
      "Open-source CI with safe defaults",
      "workspace",
      ["Audit the workflow", "Safe defaults", "Tests", "Hand over"],
      3,
      false,
      38,
    ),
  ];
  const pending: TeamPending[] = [
    {
      kind: "soru",
      role: "calisan3",
      text: "Two directions for the cover are ready: plain typography on a dark background, or a light background with a product photo?",
      anahtar: "sahte-soru-calisan3",
      time: before(now, 4),
      project: null,
      sender: { id: "calisan3", name: "Nova" },
      summary: "For the cover: plain typography on dark, or a product photo on light?",
    },
  ];
  if (scenario === "olcum") {
    // 2 çalışan + 4 boşta: cevap bekleyen, bekleyen ve kapalı üye de boşta.
    members.calisan3 = idle(now, "Two directions for the presentation cover", "Launch Video", 12);
    members.calisan6 = idle(now, "Info card texts", "Launch Video", 300);
    members.calisan5 = idle(now, "Product page visual layout", "Online Store", 135);
    states.calisan6 = "acik";
    pending.length = 0;
  }
  const contexts: FakeTeam["baglamlar"] = Object.fromEntries(
    Object.keys(members).map((id, i) => [
      id,
      {
        context: 40_000 + i * 21_000,
        contextLevel: "normal" as const,
        contextDump: dump(now, 40_000 + i * 21_000),
      },
    ]),
  );
  // Byte'ta (calisan2) Claude Code'un /context dökümü de var (saatiyle); diğerlerinde yalnız son istek.
  const b2 = contexts.calisan2!;
  b2.contextDump = {
    ...b2.contextDump,
    context: {
      time: before(now, 6),
      total: 58_410,
      window: 1_000_000,
      categories: [
        { name: "System prompt", token: 22_125, kind: "used" },
        { name: "System tools", token: 7_743, kind: "used" },
        { name: "Memory files", token: 4_310, kind: "used" },
        { name: "Skills", token: 9_960, kind: "used" },
        { name: "Messages", token: 14_272, kind: "used" },
        { name: "System tools (deferred)", token: 20_931, kind: "deferred" },
        { name: "Free space", token: 908_590, kind: "free" },
        { name: "Autocompact buffer", token: 33_000, kind: "buffer" },
      ],
      memory: [
        { name: "sistem/CLAUDE.md", token: 2_140 },
        { name: "memory/MEMORY.md", token: 2_170 },
      ],
    },
  };
  return {
    members: members,
    baglamlar: contexts,
    durumlar: states,
    tasks: tasks,
    bekleyenler: pending,
  };
}
