// Mensyn kurulum betikleri (scripts/bug-report.mjs, contrib.mjs, release.mjs) için çağırıcı. Betik JSON
// basar; hata metni stderr'den. Kök: servislerin ortamındaki WORKSPACE_ROOT, yoksa betik kendi bulur.
import { execFile } from "node:child_process";
import { join, resolve } from "node:path";

export type ScriptName = "bug-report" | "contrib" | "release";

export interface ScriptResult<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
}

/** npm -w ile çalışırken cwd apps/web; depo kökü iki üstte (kullanıcı kurulumunda etkin sürüm klasörü). */
const systemDir = () => resolve(process.cwd(), "..", "..");

export function runScript<T>(
  name: ScriptName,
  args: string[],
  timeoutMs = 120_000,
): Promise<ScriptResult<T>> {
  const root = process.env.WORKSPACE_ROOT;
  const argv = [
    join(systemDir(), "scripts", `${name}.mjs`),
    ...args,
    ...(root ? ["--root", root] : []),
  ];
  return new Promise((done) => {
    execFile(
      process.execPath,
      argv,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const out =
          String(stdout ?? "")
            .trim()
            .split(/\r?\n/)
            .at(-1) ?? "";
        if (err) {
          const msg =
            String(stderr ?? "")
              .trim()
              .split(/\r?\n/)
              .filter(Boolean)
              .at(-1) ?? err.message;
          done({ ok: false, data: null, error: msg.slice(0, 400) });
          return;
        }
        try {
          done({ ok: true, data: JSON.parse(out) as T, error: null });
        } catch {
          done({ ok: false, data: null, error: "unexpected output" });
        }
      },
    );
  });
}

export interface BugReport {
  file: string;
  title: string;
  status: "draft" | "sent";
  created: string | null;
  url: string | null;
  body?: string;
}

export interface ReleaseStatus {
  kind: string;
  last: string | null;
  head: string;
  commits: number;
  notes: string[];
  withoutNotes: number;
  suggest: { beta: string | null; patch: string; minor: string; major: string };
  key: boolean;
  publish?: { repo: string; ready: boolean };
}

export interface ReleaseResult {
  tag: string;
  commit: string;
  principal: string;
  publishRepo: string;
  report: string;
  /** Gönderme komutları (çalıştırılmadı). */
  push: string[];
}

export interface ContribStatus {
  kind: string;
  upstream: string | null;
  fork: string | null;
  behind: number | null;
  dirty: boolean;
  branches: { name: string; ahead: number; subjects: string[] }[];
}
