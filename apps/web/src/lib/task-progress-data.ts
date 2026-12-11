// İş gidişatı uç noktasının veri toplayıcısı: iş defteri (ekip/is-defteri.json), ekip kartı etkinliği
// (veritabanı), nazik ağır iş sırası ve worktree durumu (git) → @workspace/shared gidisatHesapla.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stateFile } from "@workspace/shared/yerlesim";
import type { TeamActivity } from "@workspace/db";
import {
  type CourseHeavyTask,
  type CourseWork,
  type CourseTask,
  type CourseSummary,
  type CourseMember,
  courseCompute,
  ledgerFromJson,
  roleLabel,
} from "@workspace/shared";
import type { MemberActivity } from "@/lib/workshop/status";
import { terminalBadge } from "@/lib/terminal-badge";
import { progressText } from "./strings-lib";

export const TASK_LEDGER_FILE = "is-defteri.json";
/** Kart etkinliği bundan eskiyse koordinatör yazmıyor: üye durumu bilinmez sayılır. */
export const ACTIVITY_STALE_MS = 30_000;
const GIT_CACHE_MS = 10_000;

export interface PanelInput {
  calisan: {
    rol?: string;
    etiket: string;
    tur?: string;
    kalanMs?: number;
    tahminMs?: number;
    sureMs?: number;
  }[];
  sirada: { rol?: string; etiket: string; tur?: string; tahminMs?: number }[];
}

const COMMAND =
  /^(?:npx|npm|pnpm|yarn|node|tsx|python3?|py|pytest|vitest|jest|tsc|next|blender|git|cmd|bash|sh|powershell|uv)\b|\s--?\w|[\\/]|\.(?:ts|js|mjs|cjs|py|ps1|blend)\b/i;
const REPO_NAME: Record<string, string> = { sistem: "Mensyn" };

/**
 * nazik etiketini arayüz adına çevirir: komut gösterilmez ("test koşusu", "render", "derleme",
 * tanınmazsa "ağır iş"); "teslim kontrolü: sistem" → "Teslim kontrolü (Mensyn)"; boşluksuz
 * dal/konu adı yerine üyenin iş başlığı, o da yoksa "adsız iş".
 */
export function heavyName(label: string, type?: string, title?: string): string {
  const e = label.trim();
  const delivery = /^teslim kontrolü:\s*(.+)$/i.exec(e);
  if (delivery) return progressText.deliveryCheck(REPO_NAME[delivery[1]!] ?? delivery[1]!);
  if (COMMAND.test(e) || !e) {
    if (/\b(?:vitest|jest|pytest|test)\b/i.test(e) || type === "test") return progressText.testRun;
    if (/\b(?:blender|render)\b/i.test(e) || type === "render") return progressText.render;
    if (/\b(?:tsc|typecheck)\b/i.test(e)) return progressText.typeAudit;
    if (/\bbuild\b/i.test(e) || type === "build") return progressText.build;
    return progressText.heavyJob;
  }
  if (!/\s/.test(e) && /[-_]/.test(e)) return title || progressText.unnamedTask;
  return e;
}

export function ledgerTasks(folder: string): CourseTask[] {
  try {
    const d = ledgerFromJson(JSON.parse(readFileSync(stateFile(folder, TASK_LEDGER_FILE), "utf8")));
    return Array.isArray(d?.tasks) ? (d.tasks as unknown as CourseTask[]) : [];
  } catch {
    return [];
  }
}

export function memberInputs(
  a: TeamActivity | null,
  now: number,
): Record<string, CourseMember | undefined> {
  if (!a || now - Date.parse(a.updated) > ACTIVITY_STALE_MS) return {};
  return Object.fromEntries(
    Object.entries(a.members).map(([id, u]) => [
      id,
      {
        open: u.open,
        running: u.running,
        ...(u.action
          ? {
              action: {
                kind: u.action.kind,
                ...(u.action.detail ? { detail: u.action.detail } : {}),
              },
            }
          : {}),
        ...(u.todo ? { todo: u.todo } : {}),
        ...(u.task?.title ? { title: u.task.title } : {}),
      },
    ]),
  );
}

export function heavyInputs(
  p: PanelInput,
  titles: Record<string, string | undefined> = {},
): CourseHeavyTask[] {
  const name = (g: { etiket: string; tur?: string; rol?: string }) =>
    heavyName(g.etiket, g.tur, g.rol ? titles[g.rol] : undefined);
  const defined = <T extends object>(o: T) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  return [
    ...p.calisan.map((c) =>
      defined({
        role: c.rol,
        label: name(c),
        sirada: false,
        kalanMs: c.kalanMs,
        tahminMs: c.tahminMs,
        sureMs: c.sureMs,
      }),
    ),
    ...p.sirada.map((s) =>
      defined({ role: s.rol, label: name(s), sirada: true, tahminMs: s.tahminMs }),
    ),
  ];
}

const gitCache = new Map<string, { time: number; value: CourseWork | null }>();

/** Worktree'nin commit'lenmemiş dosya ve main'de olmayan commit sayısı (10 sn önbellekli). */
export function workStatus(path: string, now = Date.now()): CourseWork | null {
  const o = gitCache.get(path);
  if (o && now - o.time < GIT_CACHE_MS) return o.value;
  let value: CourseWork | null = null;
  if (existsSync(path)) {
    const git = (args: string[]) =>
      execFileSync("git", args, {
        cwd: path,
        windowsHide: true,
        timeout: 5_000,
        stdio: ["ignore", "pipe", "ignore"],
      }).toString();
    try {
      const varied = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean).length;
      let ahead = 0;
      try {
        ahead = Number(git(["rev-list", "--count", "main..HEAD"]).trim()) || 0;
      } catch {
        // main yok
      }
      value = { degisik: varied, ileride: ahead };
    } catch {
      value = null;
    }
  }
  gitCache.set(path, { time: now, value: value });
  return value;
}

export interface ProgressAnswer extends CourseSummary {
  /** Rol → görünen ad (çalışan adları…). */
  adlar: Record<string, string>;
  /** Rol → kartlardaki canlı durum metni ("Test çalıştırıyor · vitest"); çalışmıyorsa yok. */
  simdi: Record<string, string>;
  /** Kart etkinliği canlı mı (koordinatör yazıyor mu). */
  canli: boolean;
  now: number;
}

export function collectProgress(g: {
  klasor: string;
  workspaceRoot: string;
  etkinlik: TeamActivity | null;
  panel: PanelInput;
  now?: number;
}): ProgressAnswer {
  const now = g.now ?? Date.now();
  const members = memberInputs(g.etkinlik, now);
  const o = courseCompute({
    tasks: ledgerTasks(g.klasor),
    members: members,
    agir: heavyInputs(
      g.panel,
      Object.fromEntries(Object.entries(members).map(([r, u]) => [r, u?.title])),
    ),
    calisma: (role, repo) => workStatus(join(g.workspaceRoot, ".calisma", role, repo), now),
    now,
  });
  const roles = new Set([
    ...o.tasks.map((i) => i.role),
    ...o.sahipsizAgir.flatMap((a) => a.role ?? []),
  ]);
  const currentByRole: Record<string, string> = {};
  if (g.etkinlik && Object.keys(members).length)
    for (const i of o.tasks) {
      const u = g.etkinlik.members[i.role];
      if (!u?.open || !u.running) continue;
      currentByRole[i.role] = terminalBadge("acik", u as unknown as MemberActivity).text;
    }
  return {
    ...o,
    simdi: currentByRole,
    adlar: Object.fromEntries([...roles].map((r) => [r, roleLabel(r)])),
    canli: Object.keys(members).length > 0,
    now,
  };
}
