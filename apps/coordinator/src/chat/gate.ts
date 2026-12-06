// Sohbet koordinatörünün izin kapısı. Koordinatör Claude Code gibi çalışır: okur, yazar, komut
// çalıştırır. Sınırlar ekibinkiyle aynı çekirdekten (core/limits) gelir; çalışma alanı Workspace
// kökü (<kök>). Riskli adımlar (push, silme, Workspace'in kendi kodu, proje hafızası) sohbete
// "İzin ver / Reddet" kartı olarak düşer ve Direktör karar verene kadar bekler. Canlı veritabanı,
// .env/gizli dosyalar, görev çalışma kopyaları ve sistemi yeniden başlatan betikler kapalıdır.
import { basename, isAbsolute, resolve, sep } from "node:path";
import { MEMORY_DIR, OLD_MEMORY_DIR } from "@workspace/shared/yerlesim";
import { type Db, readSetting, writeSetting } from "@workspace/db";
import {
  trustBand,
  CHAT_PERMISSION_KEY_PREFIX,
  type ChatAction,
  type ChatPermissionState,
} from "@workspace/shared";
import { describeToolUse, type PermissionGate } from "../claude/client";
import { backupDir } from "../backup";
import { pickText, uiLanguage, type UiLanguage } from "../ui-language";
import { evaluateToolUse, isInside } from "../core/limits";
import { CHAT_TOOL_PREFIX } from "./tools";

/** Claude Code'un yerleşik araçları (alt ajan ve plan modu hariç). */
export const CHAT_BUILTIN_TOOLS = [
  "Read",
  "Write",
  "Edit",
  "NotebookEdit",
  "Bash",
  "Grep",
  "Glob",
  "WebSearch",
  "WebFetch",
  "TodoWrite",
];

const READ_TOOLS = new Set(["Read", "Grep", "Glob"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const SECRET_NAME = /^\.env(\..+)?$|\.(pem|key|pfx|p12)$|pass|secret|private|token|credential/i;
/** Koordinatörün kendi sürecini durduran veya sistemi yeniden kuran betikler (yeni adlar ve eski adlı sarmalayıcılar). */
const SELF_RESTART =
  /(start|stop|update|autostart|baslat|durdur|guncelle|otomatik-baslatma)\.ps1|\bStop-Process\b|\btaskkill\b|\bkill\s+-9\b/i;

const DELETE_COMMAND = /(^|[\s;&|(])(rm|rmdir|del|erase|rd|Remove-Item|ri)(\s|$)/i;

const POLL_MS = 1000;
export const PERMISSION_TIMEOUT_MS = 30 * 60_000;

function lower(p: string): string {
  return resolve(p).toLowerCase();
}

export function isReadablePath(
  path: string,
  root: string,
  forbidden: string[],
  cwd: string,
): boolean {
  const full = isAbsolute(path) ? resolve(path) : resolve(cwd, path);
  const f = full.toLowerCase();
  const r = lower(root);
  if (f !== r && !f.startsWith(r.endsWith(sep) ? r : r + sep)) return false;
  if (forbidden.some((x) => f === lower(x))) return false;
  if (f.split(sep).includes(".git")) return false;
  const name = basename(full);
  return name === ".env.example" || !SECRET_NAME.test(name);
}

export interface CoordinatorGateOptions {
  db: Db;
  /** Workspace kökü: okuma ve yazma alanı. */
  root: string;
  /** Çalışma dizini (göreli yollar buna göre çözülür). */
  cwd: string;
  /** Canlı veritabanı dosyaları. */
  forbidden: string[];
  /** Görev worktree'lerinin kökü (erişim yok). */
  worktreeRoot: string;
  /** Workspace'in kendi deposu (yazma izne bağlı). */
  selfRoot: string;
  /** İzin kartını sohbete ekler. */
  addAction: (action: ChatAction) => void;
  /** Güven seviyesi (0–100); verilmezse orta. Her çağrıda okunur (sohbet sırasında değişebilir). */
  trust?: () => number;
  now?: () => number;
}

function readState(db: Db, id: string): ChatPermissionState | undefined {
  return readSetting(db, CHAT_PERMISSION_KEY_PREFIX + id) as ChatPermissionState | undefined;
}

function writeState(db: Db, id: string, value: ChatPermissionState): void {
  writeSetting(db, CHAT_PERMISSION_KEY_PREFIX + id, value);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      done();
    });
  });
}

export type Verdict =
  | { decision: "allow" }
  | { decision: "deny"; reason: string }
  | { decision: "ask"; action: string };

type JudgeOptions = Pick<
  CoordinatorGateOptions,
  "root" | "cwd" | "forbidden" | "worktreeRoot" | "selfRoot"
> & { trust?: number; lang?: UiLanguage };

function pathOf(input: Record<string, unknown>): string | undefined {
  for (const key of ["file_path", "notebook_path", "path"]) {
    if (typeof input[key] === "string") return input[key];
  }
  return undefined;
}

/** Kararın saf kısmı (testlerde doğrudan çağrılır). */
export function judge(toolName: string, input: Record<string, unknown>, o: JudgeOptions): Verdict {
  if (toolName.startsWith(CHAT_TOOL_PREFIX)) return { decision: "allow" };
  const raw = pathOf(input);
  const abs = raw ? (isAbsolute(raw) ? resolve(raw) : resolve(o.cwd, raw)) : undefined;
  const outside =
    !!raw &&
    !!abs &&
    (!isReadablePath(raw, o.root, o.forbidden, o.cwd) || isInside(o.worktreeRoot, abs));

  if (READ_TOOLS.has(toolName)) {
    if (!raw) return { decision: "allow" };
    return outside
      ? {
          decision: "deny",
          reason: `Only files under ${o.root} can be read (except the database, hidden files and task worktrees).`,
        }
      : { decision: "allow" };
  }

  if (WRITE_TOOLS.has(toolName)) {
    if (!raw || !abs) return { decision: "deny", reason: "No file path." };
    if (outside) {
      return {
        decision: "deny",
        reason: `Files can only be written under ${o.root} (except the database, hidden files and task worktrees).`,
      };
    }
    if (isInside(backupDir(o.root), abs)) {
      return {
        decision: "deny",
        reason: "The backup folder (repository) is written only by the automatic backup.",
      };
    }
    if (isInside(o.selfRoot, abs)) {
      return {
        decision: "ask",
        action: pickText(o.lang ?? "en", {
          en: "Change Mensyn's own code",
          tr: "Mensyn'in kendi kodunu değiştirme",
        }),
      };
    }
    const band = trustBand(o.trust ?? 60);
    const parts = abs.toLowerCase().split(sep);
    if ((parts.includes(MEMORY_DIR) || parts.includes(OLD_MEMORY_DIR)) && band !== "yuksek") {
      return {
        decision: "ask",
        action: pickText(o.lang ?? "en", {
          en: "Change project memory",
          tr: "Proje hafızasını değiştirme",
        }),
      };
    }
    // Düşük güven: her dosya değişikliği sorulur.
    if (band === "dusuk") {
      return {
        decision: "ask",
        action: pickText(o.lang ?? "en", { en: "Change file", tr: "Dosya değiştirme" }),
      };
    }
    return { decision: "allow" };
  }

  if (toolName === "Bash") {
    const command = typeof input.command === "string" ? input.command : "";
    if (SELF_RESTART.test(command)) {
      return {
        decision: "deny",
        reason:
          "Commands that stop or restart the system are not run from chat (they would shut the coordinator itself down).",
      };
    }
    // Proje dosyası silme her zaman Direktör'e sorulur (CLAUDE.md: silmeden önce sor).
    if (DELETE_COMMAND.test(command)) {
      return {
        decision: "ask",
        action: pickText(o.lang ?? "en", { en: "Delete file", tr: "Dosya silme" }),
      };
    }
    // Düşük güven: commit de sorulur.
    if (
      trustBand(o.trust ?? 60) === "dusuk" &&
      /\bgit(\s+-C\s+("[^"]*"|\S+))*\s+commit\b/i.test(command)
    ) {
      return { decision: "ask", action: "Commit" };
    }
  }

  const d = evaluateToolUse(toolName, input, {
    role: "software_engineer",
    worktreePath: o.root,
    forbiddenPaths: o.forbidden,
    worktreeRoot: o.worktreeRoot,
  });
  if (d.decision === "ask") return { decision: "ask", action: d.action };
  return d.decision === "deny" ? { decision: "deny", reason: d.reason } : { decision: "allow" };
}

export function createCoordinatorGate(o: CoordinatorGateOptions): PermissionGate {
  const now = o.now ?? Date.now;
  return async (toolName, input, signal) => {
    const verdict = judge(toolName, input, {
      ...o,
      trust: o.trust?.() ?? 60,
      lang: uiLanguage(o.db),
    });
    if (verdict.decision === "allow") return { behavior: "allow", updatedInput: input };
    if (verdict.decision === "deny") return { behavior: "deny", message: verdict.reason };

    const id = crypto.randomUUID();
    const detail = (describeToolUse(toolName, input, o.cwd) ?? toolName).slice(0, 400);
    writeState(o.db, id, "bekliyor");
    o.addAction({ kind: "izin", id, action: verdict.action, detail: detail });

    const started = now();
    while (!signal.aborted) {
      await sleep(POLL_MS, signal);
      const state = readState(o.db, id);
      if (state === "izin") return { behavior: "allow", updatedInput: input };
      if (state === "ret") {
        return {
          behavior: "deny",
          message:
            "The Director did not allow this step. Continue without this step or suggest another way.",
        };
      }
      if (now() - started > PERMISSION_TIMEOUT_MS) {
        writeState(o.db, id, "zaman_asimi");
        return {
          behavior: "deny",
          message: "The permission card timed out; the step was not taken.",
        };
      }
    }
    writeState(o.db, id, "zaman_asimi");
    return { behavior: "deny", message: "The reply was stopped." };
  };
}
