// Hafıza yazımı (PLAN bölüm 4 ve 9.4 adım 7–10). Değişiklikler görev dalındaki worktree'ye yazılır ve
// diff'i teslim kartında gösterilir; ana dala yalnızca Direktör onayıyla (birleştirme) geçer.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  MEMORY_DIR,
  MEMORY_FILES,
  OLD_MEMORY_FILES,
  isMemoryPath,
} from "@workspace/shared/yerlesim";
import { join } from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import { approvals, memoryProposals, tasks, type Db, type Task } from "@workspace/db";
import type { TaskStatus } from "@workspace/shared";
import { addedFiles, commitPaths, defaultBranch, git } from "./git/worktree";

export const STATUS_LABELS: Record<TaskStatus, string> = {
  talep: "talep alındı",
  netlestirme: "netleştiriliyor",
  planlama: "planlanıyor",
  plan_onayi: "plan onayı bekliyor",
  kuyruk: "kuyrukta",
  yurutme: "yürütülüyor",
  kalite_kontrol: "kalite kontrolde",
  teslim: "teslim hazırlanıyor",
  karar: "teslim onayı bekliyor",
  kapandi: "kapandı",
  duraklatildi: "duraklatıldı",
  engellendi: "engellendi",
  kota_bekliyor: "kota bekliyor",
  iptal: "iptal",
};

const today = () => new Date().toISOString().slice(0, 10);

// ── Metin yardımcıları (saf) ────────────────────────────────────────────────────────────────

const START = (name: string) => `<!-- workspace:${name} -->`;
const END = (name: string) => `<!-- /workspace:${name} -->`;

/**
 * İşaretçiler arasındaki otomatik bölümü günceller. İşaretçi yoksa `replaceHeading` başlıklı
 * bölümü (bir sonraki `## ` başlığına kadar) değiştirir; o da yoksa dosyanın sonuna ekler.
 */
export function upsertManagedBlock(
  text: string,
  name: string,
  body: string,
  replaceHeading?: string,
): string {
  const block = `${START(name)}\n${body.trim()}\n${END(name)}`;
  const s = text.indexOf(START(name));
  const e = text.indexOf(END(name));
  if (s !== -1 && e > s) {
    return text.slice(0, s) + block + text.slice(e + END(name).length);
  }
  if (replaceHeading) {
    const h = text.indexOf(`\n${replaceHeading}\n`);
    if (h !== -1) {
      const after = h + replaceHeading.length + 2;
      const next = text.indexOf("\n## ", after);
      const tail = next === -1 ? "" : text.slice(next);
      return `${text.slice(0, h)}\n${block}\n${tail}`.replace(/\n{3,}/g, "\n\n");
    }
  }
  return `${text.trimEnd()}\n\n${block}\n`;
}

/** Otomatik bölümün gövdesi (işaretçiler hariç); yoksa null. */
export function readManagedBlock(text: string, name: string): string | null {
  const s = text.indexOf(START(name));
  const e = text.indexOf(END(name));
  if (s === -1 || e <= s) return null;
  return text.slice(s + START(name).length, e).trim();
}

export interface ProposalLike {
  file: string;
  op: "ekle" | "degistir";
  text: string;
  old: string | null;
}

/** Bir öneriyi metne uygular; `degistir` hedefi bulunamazsa null döner. */
export function applyProposal(content: string, p: ProposalLike): string | null {
  if (p.op === "ekle") {
    return `${content.trimEnd()}\n${content.trim() ? "\n" : ""}${p.text.trim()}\n`;
  }
  if (!p.old || !content.includes(p.old)) return null;
  return content.replace(p.old, p.text);
}

export function decisionLine(
  decision: string,
  reason: string,
  by: "Koordinatör" | "Direktör",
  date = today(),
): string {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  return `- ${date} · ${clean(decision)} · ${clean(reason) || "—"} · — · ${by}`;
}

// ── Otomatik bölümler ───────────────────────────────────────────────────────────────────────

export interface StatusOverride {
  taskId: string;
  status: TaskStatus;
  outcome?: "onaylandı" | "reddedildi";
}

/** durum.md için görev bölümü: açık görevler + son tamamlananlar. */
export function renderTaskBlock(db: Db, projectId: string, override?: StatusOverride): string {
  const all = db
    .select()
    .from(tasks)
    .where(eq(tasks.projectId, projectId))
    .all()
    .filter((t) => t.parentId === null)
    .map((t) =>
      override && t.id === override.taskId
        ? {
            ...t,
            status: override.status,
            completedAt:
              override.status === "kapandi"
                ? (t.completedAt ?? new Date().toISOString())
                : t.completedAt,
          }
        : t,
    );

  const open = all
    .filter((t) => t.status !== "kapandi" && t.status !== "iptal")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const closed = all
    .filter((t) => t.status === "kapandi")
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))
    .slice(0, 8);

  const outcomeOf = (t: Task): string => {
    if (override && t.id === override.taskId && override.outcome) return override.outcome;
    const last = db
      .select()
      .from(approvals)
      .where(and(eq(approvals.taskId, t.id), inArray(approvals.kind, ["teslim", "kritik"])))
      .orderBy(desc(approvals.createdAt))
      .get();
    return last?.status === "reddedildi" ? "reddedildi" : "onaylandı";
  };

  // Hızlı yoldan geçen görevler başlığın yanında işaretlenir.
  const nameOf = (t: Task): string =>
    `${t.title || t.requestText.slice(0, 80)}${t.fastPath ? " (hızlı yol)" : ""}`;

  const lines = ["## Workspace görevleri (otomatik)", "", "### Açık"];
  lines.push(
    ...(open.length
      ? open.map(
          (t) => `- ${nameOf(t)} — ${STATUS_LABELS[t.status]}${t.size ? ` (${t.size})` : ""}`,
        )
      : ["- (yok)"]),
  );
  lines.push("", "### Son tamamlananlar");
  lines.push(
    ...(closed.length
      ? closed.map(
          (t) => `- ${(t.completedAt ?? "").slice(0, 10)} · ${nameOf(t)} — ${outcomeOf(t)}`,
        )
      : ["- (yok)"]),
  );
  return lines.join("\n");
}

/** varliklar.md için Workspace çıktıları bölümü: mevcut kayıtlar + bu görevin yeni dosyaları. */
export function renderOutputsBlock(
  existing: string | null,
  title: string,
  files: string[],
): string {
  const header = "## Workspace çıktıları (otomatik)";
  const previous = (existing ?? "")
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .filter((l) => !l.endsWith(` — ${title}`)); // aynı görevin eski satırları yenilenir
  const added = files.map((f) => `- ${today()} · \`${f}\` — ${title}`);
  const all = [...previous, ...added].slice(-60);
  return [header, "", ...(all.length ? all : ["- (yok)"])].join("\n");
}

// ── Worktree'de hafıza hazırlığı ────────────────────────────────────────────────────────────

export interface PreparedMemory {
  /** `git diff <taban> HEAD -- .hafiza` (boşsa değişiklik yok). */
  diff: string;
  applied: number;
  skipped: string[];
}

/** Dosyayı okur; Windows'ta git'in CRLF çıkışını LF'ye çevirir (işaretçi ve başlık araması için). */
function readFile(path: string): string {
  return existsSync(path) ? toLf(readFileSync(path, "utf8")) : "";
}

function toLf(s: string): string {
  return s.replace(/\r\n/g, "\n");
}

const lf = (s: string | null) => (s === null ? null : toLf(s));

/**
 * Görev dalında `.memory/`'yi ana dalın son hâline getirir, önerileri ve otomatik bölümleri uygular,
 * yalnızca `.memory`'yi commit'ler. Teslimde (`phase: teslim`) ve onayda (`phase: onay`) çağrılır.
 */
export async function prepareMemory(
  db: Db,
  task: Task,
  repoPath: string,
  phase: "teslim" | "onay",
): Promise<PreparedMemory> {
  if (!task.worktreePath) throw new Error("A worktree is required to prepare memory");
  const wt = task.worktreePath;
  const base = await defaultBranch(repoPath);
  try {
    await git(["checkout", base, "--", MEMORY_DIR], wt);
  } catch {
    // ana dalda .memory yoksa sıfırdan oluşturulur
  }
  const dir = join(wt, MEMORY_DIR);
  mkdirSync(dir, { recursive: true });
  // Eski öneri kayıtları Türkçe dosya adı taşıyabilir (kimlik → identity).
  const formerly = Object.fromEntries(
    Object.entries(OLD_MEMORY_FILES).map(([y, e]) => [
      e.replace(/\.md$/, ""),
      y.replace(/\.md$/, ""),
    ]),
  );
  const fileOf = (name: string) => join(dir, `${formerly[name] ?? name}.md`);

  let applied = 0;
  const skipped: string[] = [];

  // 1) Ajan önerileri
  const proposals = db
    .select()
    .from(memoryProposals)
    .where(eq(memoryProposals.taskId, task.id))
    .orderBy(memoryProposals.createdAt)
    .all();
  for (const p of proposals) {
    const path = fileOf(p.file);
    const next = applyProposal(readFile(path), { ...p, text: lf(p.text)!, old: lf(p.old) });
    if (next === null) {
      skipped.push(`${p.file}.md: text to replace not found`);
      continue;
    }
    writeFileSync(path, next, "utf8");
    applied++;
  }

  // 2) Koordinatör kararları (adım çıktılarından)
  const decisions = (task.progress?.stepResults ?? []).flatMap((r) => r.decisions ?? []);
  if (decisions.length) {
    const path = fileOf("decisions");
    const current = readFile(path);
    const lines = decisions
      .map((d) => decisionLine(d.decision, d.reason, "Koordinatör"))
      .filter((l) => !current.includes(l.slice(13))); // tarih dışı aynı satır tekrar eklenmez
    if (lines.length) {
      writeFileSync(path, `${current.trimEnd()}\n${lines.join("\n")}\n`, "utf8");
      applied += lines.length;
    }
  }

  // 3) durum.md: görev bölümü
  const override: StatusOverride =
    phase === "onay"
      ? { taskId: task.id, status: "kapandi", outcome: "onaylandı" }
      : { taskId: task.id, status: "karar" };
  const statusPath = fileOf("status");
  writeFileSync(
    statusPath,
    upsertManagedBlock(
      readFile(statusPath),
      "gorevler",
      renderTaskBlock(db, task.projectId, override),
      "## Açık görevler",
    ),
    "utf8",
  );

  // 4) varliklar.md: bu görevin eklediği dosyalar
  const newFiles = (await addedFiles(wt, base)).filter((f) => !isMemoryPath(f));
  const varPath = fileOf("assets");
  const varText = readFile(varPath);
  const existingOutputs = readManagedBlock(varText, "ciktilar");
  // Yeni dosya yoksa ve bölüm henüz yoksa boş bölüm eklenmez (hafızada gürültü olmasın).
  if (newFiles.length > 0 || existingOutputs !== null) {
    writeFileSync(
      varPath,
      upsertManagedBlock(
        varText,
        "ciktilar",
        renderOutputsBlock(existingOutputs, task.title || "görev", newFiles),
      ),
      "utf8",
    );
  }

  await commitPaths(wt, [MEMORY_DIR], `Update project memory: ${task.title || task.id}`);
  const diff = await git(["diff", base, "HEAD", "--", MEMORY_DIR], wt);
  return { diff, applied, skipped };
}

/** Red gerekçesini ana dalda decisions.md'ye yazar (yalnızca o dosya commit'lenir). */
export async function recordRejection(
  repoPath: string,
  title: string,
  note: string,
): Promise<boolean> {
  const path = join(repoPath, MEMORY_DIR, MEMORY_FILES.decisions);
  mkdirSync(join(repoPath, MEMORY_DIR), { recursive: true });
  const line = decisionLine(`"${title}" teslimi reddedildi`, note, "Direktör");
  writeFileSync(path, `${readFile(path).trimEnd()}\n${line}\n`, "utf8");
  return commitPaths(
    repoPath,
    [`${MEMORY_DIR}/${MEMORY_FILES.decisions}`],
    `Record rejected task: ${title}`,
  );
}
