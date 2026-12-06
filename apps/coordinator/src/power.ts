// Uyku engelleme (PLAN 9.8): iş varken sistem uyumaz, iş bitince normal güç ayarları geri gelir.
// Windows'a özgü kısım scripts/prevent-sleep.ps1'de izole; diğer platformlarda hiçbir şey yapılmaz.
import { spawn, type ChildProcess } from "node:child_process";
import { and, eq, inArray, notExists } from "drizzle-orm";
import { questions, tasks, type Db } from "@workspace/db";
import type { TaskStatus } from "@workspace/shared";
import type { Logger } from "./logger";

/** Sistemin fiilen çalıştığı durumlar (Direktör'ü bekleyenler hariç). */
const WORKING: TaskStatus[] = ["planlama", "kuyruk", "yurutme", "kalite_kontrol", "teslim"];

export function hasActiveWork(db: Db): boolean {
  if (db.select({ id: tasks.id }).from(tasks).where(inArray(tasks.status, WORKING)).get()) {
    return true;
  }
  // Netleştirme yalnızca cevap beklemiyorsa çalışma sayılır.
  return !!db
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.status, "netlestirme"),
        notExists(
          db
            .select({ id: questions.id })
            .from(questions)
            .where(and(eq(questions.taskId, tasks.id), eq(questions.status, "bekliyor"))),
        ),
      ),
    )
    .get();
}

export class SleepInhibitor {
  private child: ChildProcess | null = null;

  constructor(
    private readonly scriptPath: string,
    private readonly log: Logger,
    private readonly enabled = process.platform === "win32",
  ) {}

  get active(): boolean {
    return this.child !== null;
  }

  update(needed: boolean): void {
    if (!this.enabled) return;
    if (needed && !this.child) this.start();
    else if (!needed && this.child) this.stop();
  }

  private start(): void {
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        this.scriptPath,
        "-ParentPid",
        String(process.pid),
      ],
      { windowsHide: true, stdio: "ignore" },
    );
    child.on("error", (error) => {
      this.log.error({ err: error }, "could not start sleep inhibitor");
      if (this.child === child) this.child = null;
    });
    child.on("exit", () => {
      if (this.child === child) this.child = null;
    });
    this.child = child;
    this.log.info({ pid: child.pid }, "sleep inhibitor on (work in progress)");
  }

  stop(): void {
    if (!this.child) return;
    this.child.kill();
    this.child = null;
    this.log.info("sleep inhibitor off (no work)");
  }
}
