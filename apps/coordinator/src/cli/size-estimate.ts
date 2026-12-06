// Yeni boyutlamanın geçmiş görevlerde değerlendirmesi (salt okunur). Birleştirilmiş her görevin
// gerçek değişen dosyaları git'ten alınır; eski boyut ile kuralların vereceği boyut karşılaştırılır.
// Geçmişte belirsizlik bilgisi yok: iyimser ("dusuk") ve varsayılan ("orta") iki senaryo raporlanır.
// Kullanım: npm run boyut-degerlendir -w apps/coordinator
import { execFileSync } from "node:child_process";
import { isMemoryPath } from "@workspace/shared/yerlesim";
import { asc, inArray } from "drizzle-orm";
import { openDatabase, projects, tasks } from "@workspace/db";
import type { TaskSize } from "@workspace/shared";
import { decideSize, type HistoryTask, type Uncertainty } from "../core/sizing";
import { loadEnv } from "../env";
import { isSelfProject } from "../pipeline/self";

const env = loadEnv();
const { db, sqlite } = openDatabase({ path: env.DB_PATH, readonly: true });

/** Görev dalının birleştirme commit'inde değişen dosyalar; bulunamazsa null. */
function mergedFiles(repo: string, taskId: string): string[] | null {
  try {
    const log = execFileSync(
      "git",
      ["log", "--merges", "--format=%H", `--grep=Merge ws/${taskId.slice(0, 8)}`, "main"],
      { windowsHide: true, cwd: repo, encoding: "utf8" },
    ).trim();
    const sha = log.split("\n")[0];
    if (!sha) return null;
    const out = execFileSync("git", ["diff", "--name-only", `${sha}^1`, sha], {
      windowsHide: true,
      cwd: repo,
      encoding: "utf8",
    });
    return (
      out
        .split("\n")
        .map((l) => l.trim())
        // Hafıza ve otomatik üretilen migrasyon anlık görüntüleri iş büyüklüğünü temsil etmez.
        .filter((l) => l && !isMemoryPath(l) && !l.includes("/drizzle/meta/"))
    );
  } catch {
    return null;
  }
}

try {
  const projectRows = db.select().from(projects).all();
  const rows = db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      title: tasks.title,
      requestText: tasks.requestText,
      summary: tasks.summary,
      size: tasks.size,
      status: tasks.status,
      attemptCount: tasks.attemptCount,
      createdAt: tasks.createdAt,
      completedAt: tasks.completedAt,
    })
    .from(tasks)
    .where(inArray(tasks.status, ["kapandi", "iptal"]))
    .orderBy(asc(tasks.createdAt))
    .all();

  const scenarios: Uncertainty[] = ["dusuk", "orta"];
  const diff: Record<Uncertainty, number> = { dusuk: 0, orta: 0, yuksek: 0 };
  let evaluated = 0;
  const lines: string[] = [];
  const seen: (HistoryTask & { projectId: string })[] = [];

  for (const t of rows) {
    const project = projectRows.find((p) => p.id === t.projectId);
    const minutes =
      t.completedAt && t.status === "kapandi"
        ? Math.round((Date.parse(t.completedAt) - Date.parse(t.createdAt)) / 60000)
        : null;
    const history = seen.filter((h) => h.projectId === t.projectId);
    seen.push({
      projectId: t.projectId,
      title: t.title,
      size: t.size,
      status: t.status,
      minutes,
      attemptCount: t.attemptCount,
    });
    if (!project || !t.size || t.status !== "kapandi") continue;
    const files = mergedFiles(project.repoPath, t.id);
    if (!files) continue;
    evaluated++;
    const results = scenarios.map((u) =>
      decideSize({
        modelSize: t.size as TaskSize,
        request: t.requestText,
        title: t.title,
        summary: t.summary,
        files,
        externalEffect: null,
        uncertainty: u,
        isSelf: isSelfProject(project),
        history,
      }),
    );
    results.forEach((r, i) => {
      if (r.size !== t.size) diff[scenarios[i]!]++;
    });
    lines.push(
      `- ${t.title.slice(0, 50)} | eski ${t.size} | yeni ${results.map((r) => r.size).join("/")} | ${files.length} dosya, ${minutes ?? "?"} dk | ${results[0]!.reason}`,
    );
  }

  console.log(lines.join("\n"));
  console.log(
    `\n${evaluated} merged tasks evaluated. Classified differently: ${diff.dusuk} with the low-uncertainty assumption, ${diff.orta} with the medium one.`,
  );
} finally {
  sqlite.close();
}
