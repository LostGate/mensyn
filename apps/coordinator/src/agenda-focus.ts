// Gündem odağı: kullanıcının şu an neye yoğunlaştığını sinyallerden çıkarır (model çağrısı yok).
// Sinyaller: proje sohbetlerine yazdıkları, onay kartları, kuyruk (veritabanı); ekibin iş defteri; main'e
// giren commit'ler. Dakikada bir çağrılır; sonuç `settings`'e yazılır, web düzeltmeleri üstüne uygular.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { focusDbSignals, focusSignalSummaryWrite, projects, type Db } from "@workspace/db";
import { FOCUS_WINDOW_HOUR, focusScore, type FocusSignal } from "@workspace/shared";
import { readLedger } from "./team/task-ledger";
import { profilePriority, projectOrder, type ProjectInfo } from "./daily-summary";
import type { Logger } from "./logger";

const run = promisify(execFile);

/** Commit'lere (her proje için bir git çağrısı) en sık bu aralıkla bakılır. */
export const COMMIT_INTERVAL_MS = 10 * 60_000;

const small = (s: string) => s.toLocaleLowerCase("tr");

/** İş defterindeki işler: her işin son hareketi bir sinyal, konusu odak konusu adayıdır. */
export function taskLedgerSignals(
  stateDir: string,
  projects: readonly ProjectInfo[],
  now = new Date(),
): FocusSignal[] {
  const since = now.getTime() - FOCUS_WINDOW_HOUR * 3600_000;
  // Defterde proje slug ya da ad olarak geçebilir.
  const slug = new Map<string, string>();
  for (const p of projects) {
    slug.set(small(p.slug), p.slug);
    slug.set(small(p.ad), p.slug);
  }
  const out: FocusSignal[] = [];
  for (const i of readLedger(stateDir).tasks) {
    const project = i.project ? slug.get(small(i.project)) : undefined;
    if (!project || i.updatedAt < since) continue;
    out.push({
      project: project,
      kind: "is",
      time: new Date(i.updatedAt).toISOString(),
      ...(i.topic ? { title: i.topic.replace(/-/g, " ") } : {}),
    });
  }
  return out;
}

/** main'e giren commit'lerin zamanları (içerik okunmaz). */
export async function commitSignals(
  projects: readonly ProjectInfo[],
  now = new Date(),
): Promise<FocusSignal[]> {
  const since = new Date(now.getTime() - FOCUS_WINDOW_HOUR * 3600_000).toISOString();
  const out: FocusSignal[] = [];
  for (const p of projects) {
    if (!existsSync(p.repoPath)) continue;
    try {
      const { stdout } = await run(
        "git",
        [
          "-C",
          p.repoPath,
          "log",
          "main",
          "--no-merges",
          `--since=${since}`,
          "--format=%cI",
          "-n",
          "20",
        ],
        { timeout: 15_000, windowsHide: true },
      );
      for (const z of stdout.split(/\r?\n/))
        if (z.trim())
          out.push({ project: p.slug, kind: "commit", time: new Date(z.trim()).toISOString() });
    } catch {
      // Depo değil ya da main yok: sinyal yok.
    }
  }
  return out;
}

export interface FocusTrackingDependency {
  db: Db;
  profil: string;
  /** İş defterinin durduğu ekip klasörü. */
  stateDir: string;
  log: Logger;
  /** Test için: commit toplayıcı. */
  commits?: typeof commitSignals;
}

export class FocusTracking {
  private busy = false;
  private commitTime = 0;
  private commitCache: FocusSignal[] = [];

  constructor(private readonly d: FocusTrackingDependency) {}

  /** Sinyalleri toplar ve özeti yazar; özet değiştiyse true. */
  async tick(now = new Date()): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      const { db } = this.d;
      const profile = existsSync(this.d.profil) ? readFileSync(this.d.profil, "utf8") : "";
      const orderedProjects = projectOrder(
        db.select().from(projects).all(),
        profilePriority(profile),
      );
      if (Math.abs(now.getTime() - this.commitTime) >= COMMIT_INTERVAL_MS) {
        this.commitCache = await (this.d.commits ?? commitSignals)(orderedProjects, now);
        this.commitTime = now.getTime();
      }
      let tasks: FocusSignal[] = [];
      try {
        tasks = taskLedgerSignals(this.d.stateDir, orderedProjects, now);
      } catch (err) {
        this.d.log.warn({ err }, "focus: could not read the task ledger");
      }
      const names = new Map(orderedProjects.map((p) => [p.slug, p.ad]));
      const candidates = focusScore(
        [...focusDbSignals(db, now), ...tasks, ...this.commitCache],
        names,
        now,
      );
      // Puanlar her dakika söndüğü için yalnız sıra, konu ve kaba puan değişince yazılır.
      return focusSignalSummaryWrite(db, {
        time: now.toISOString(),
        candidates: candidates.map((a) => ({ ...a, score: Math.round(a.score * 10) / 10 })),
        projects: orderedProjects.map((p) => ({ project: p.slug, name: p.ad })),
      });
    } finally {
      this.busy = false;
    }
  }
}
