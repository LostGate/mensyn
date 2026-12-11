// `ekip durum` için iş gidişatı bölümü: arayüzdeki "Kapatacağım" paneliyle aynı hesap
// (@workspace/shared gidisatHesapla); burada yalnız girdiler toplanır ve metne çevrilir.
import { execFileSync } from "node:child_process";
import { placeResolve } from "@workspace/shared/yerlesim";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getTeamActivity, openDatabase } from "@workspace/db";
import { panelData } from "@workspace/nazik/panel.mjs";
import {
  type CourseWork,
  type CourseSummary,
  type CourseMember,
  intervalText,
  courseCompute,
  roleLabel,
  durationText,
} from "@workspace/shared";
import { readLedger } from "./task-ledger";

const CLOSE: Record<string, string> = {
  guvenli: "safe to close",
  dikkat: "dikkat",
  yarida: "gets cut off",
};

export function progressText(o: CourseSummary): string {
  const halfway = halfwayLines(o);
  if (!o.tasks.length) return ["Task progress: no tasks in progress.", ...halfway].join("\n");
  const lines = [
    `Task progress: ${o.ongoing} in progress · at the latest ${o.enGec ? intervalText(o.enGec) : "no estimate"} · ${
      o.guvenli ? "safe to close now" : "closing now would cut something off"
    }`,
  ];
  for (const i of o.tasks) {
    if (i.done) {
      lines.push(
        `- #${i.no} ${roleLabel(i.role)}: ${i.topic} · done, awaiting review · took ${durationText(i.sureMs)}`,
      );
      continue;
    }
    const stage = i.asama?.total
      ? `step ${i.asama.complete}/${i.asama.total}`
      : (i.asama?.name ?? "stage unknown");
    lines.push(
      `- #${i.no} ${roleLabel(i.role)}: ${i.topic} · ${stage} · ${durationText(i.sureMs)} · remaining ${
        i.tahmin
          ? `${intervalText(i.tahmin)} (${i.tahmin.dayanak})`
          : `no estimate (${i.tahminYok})`
      }`,
      `  if closed: ${CLOSE[i.kapat.status]}${i.kapat.items.length ? ` — ${i.kapat.items.join(", ")}` : ""}${
        i.kapat.surer ? " · resumes by itself on reopen" : ""
      }`,
    );
  }
  for (const a of o.sahipsizAgir)
    lines.push(`- heavy job (${a.sirada ? "queued" : "running"}): ${a.label}`);
  return [...lines, ...halfway].join("\n");
}

const hour = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });

/** Son 24 saatte kendiliğinden yarıda kapanan işler (sahibi boştaydı, ilerleme yoktu). */
function halfwayLines(o: CourseSummary): string[] {
  if (!o.yaridaKalan?.length) return [];
  return [
    "Closed midway by itself (last 24 h):",
    ...o.yaridaKalan.map(
      (k) =>
        `- #${k.no} ${roleLabel(k.role)}: ${k.topic} · ${hour(k.time)}${k.neden ? ` — ${k.neden}` : ""}`,
    ),
  ];
}

function work(path: string): CourseWork | null {
  if (!existsSync(path)) return null;
  const git = (args: string[]) =>
    execFileSync("git", args, { cwd: path, windowsHide: true, timeout: 5_000, stdio: "pipe" })
      .toString()
      .trim();
  try {
    const varied = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean).length;
    let ahead = 0;
    try {
      ahead = Number(git(["rev-list", "--count", "main..HEAD"])) || 0;
    } catch {
      // main yok
    }
    return { degisik: varied, ileride: ahead };
  } catch {
    return null;
  }
}

/** Girdileri toplar: defter, kart etkinliği (veritabanı), nazik sırası, worktree'ler. */
export function readProgress(env: { DB_PATH: string; WORKSPACE_ROOT: string }, stateDir: string) {
  const now = Date.now();
  let memberEntries: Record<string, CourseMember> = {};
  try {
    const { db, sqlite } = openDatabase({ path: env.DB_PATH });
    try {
      const a = getTeamActivity(db);
      if (a && now - Date.parse(a.updated) <= 30_000)
        memberEntries = Object.fromEntries(
          Object.entries(a.members).map(([id, u]) => [
            id,
            {
              open: u.open,
              running: u.running,
              ...(u.action ? { action: u.action } : {}),
              ...(u.todo ? { todo: u.todo } : {}),
              ...(u.task?.title ? { title: u.task.title } : {}),
            },
          ]),
        );
    } finally {
      sqlite.close();
    }
  } catch {
    // veritabanı okunamadı: üye durumu bilinmez
  }
  const p = panelData();
  return courseCompute({
    tasks: readLedger(stateDir).tasks,
    members: memberEntries,
    agir: [
      ...p.calisan.map((c) => ({
        label: c.etiket,
        sirada: false,
        ...(c.rol ? { rol: c.rol } : {}),
        ...(c.kalanMs !== undefined ? { kalanMs: c.kalanMs } : {}),
        ...(c.tahminMs !== undefined ? { tahminMs: c.tahminMs } : {}),
        ...(c.sureMs !== undefined ? { sureMs: c.sureMs } : {}),
      })),
      ...p.sirada.map((s) => ({
        label: s.etiket,
        sirada: true,
        ...(s.rol ? { rol: s.rol } : {}),
        ...(s.tahminMs !== undefined ? { tahminMs: s.tahminMs } : {}),
      })),
    ],
    calisma: (role, repo) => work(join(placeResolve(env.WORKSPACE_ROOT, ".calisma"), role, repo)),
    now,
  });
}
