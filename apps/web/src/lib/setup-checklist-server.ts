// İlk açılış kontrol listesinin sunucu tarafı: sinyalleri toplar, kart bayrağını okur/yazar ve Claude
// giriş penceresini açar. Koordinatör tarafındaki durum işlevi gelince yalnız `checklistSignals()`
// onu okuyacak şekilde değişir; kart ve saf eşleme (setup-checklist.ts) aynı kalır.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { getTeamActivity, readSetting, tasks, writeSetting } from "@workspace/db";
import { trustStatus } from "@workspace/shared/claude-trust";
import { setupLoad } from "@workspace/shared/kurulum-yukle";
import { getDb } from "./db";
import { coordinatorHeartbeat } from "./queries";
import { workspaceRoot } from "./settings-server";
import { freshWorkerRoles } from "./team-server";
import {
  CHECKLIST_SETTING_KEY,
  checklistView,
  initialFlag,
  type ChecklistFlag,
  type ChecklistSignals,
} from "./setup-checklist";
import { checklistText } from "./strings-checklist";

const HEARTBEAT_STALE_MS = 15_000;
/** Sunucu yeni açıldıysa eski kalp atışı "kapalı" değil "başlıyor" sayılır (servisler birlikte kalkar). */
const BOOT_GRACE_MS = 60_000;

/** Claude Code girişi: kurulum sihirbazıyla aynı ölçüt (mensyn.iss SignedIn). */
export function isSignedIn(home = homedir()): boolean {
  return existsSync(join(home, ".claude", ".credentials.json"));
}

/** Güven sinyalleri: shared claude-trust (kurulum ve koordinatör aynı ölçütü kullanır; üst klasör de sayılır). */
export function trustSignals(
  root: string | null,
  opts?: Parameters<typeof trustStatus>[1],
): Pick<ChecklistSignals, "trusted" | "trustReadable" | "trustConsent"> {
  if (!root) return { trusted: false, trustReadable: true, trustConsent: false };
  const t = trustStatus(root, opts);
  return { trusted: t.trusted, trustReadable: t.readable, trustConsent: t.consent };
}

export function coordinatorPhase(
  heartbeat: string | null,
  now = Date.now(),
  uptimeMs = process.uptime() * 1000,
): ChecklistSignals["coordinator"] {
  if (!heartbeat) return "starting";
  if (now - new Date(heartbeat).getTime() <= HEARTBEAT_STALE_MS) return "up";
  return uptimeMs < BOOT_GRACE_MS ? "starting" : "down";
}

/** Deneme için (yalnız geliştirme): `WORKSPACE_CHECKLIST_FAKE=<json dosyası>` sinyalleri dosyadan verir. */
function fakeSignals(): ChecklistSignals | null {
  const file = process.env.WORKSPACE_CHECKLIST_FAKE;
  if (!file || process.env.NODE_ENV === "production") return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as ChecklistSignals;
  } catch {
    return null;
  }
}

export function checklistSignals(): ChecklistSignals {
  const fake = fakeSignals();
  if (fake) return fake;
  const db = getDb();
  let members: Record<string, { open?: boolean; leaving?: boolean }> = {};
  try {
    members = getTeamActivity(db)?.members ?? {};
  } catch {
    // tablo henüz yok: terminal açık sayılmaz
  }
  const roles = freshWorkerRoles();
  return {
    signedIn: isSignedIn(),
    ...trustSignals(workspaceRoot()),
    coordinator: coordinatorPhase(coordinatorHeartbeat()),
    workers: {
      total: roles.length,
      open: roles.filter((r) => members[r.id]?.open && !members[r.id]?.leaving).length,
    },
  };
}

function hasTasks(): boolean {
  try {
    return getDb().select({ id: tasks.id }).from(tasks).limit(1).all().length > 0;
  } catch {
    return false;
  }
}

/** Kart bayrağı; hiç yazılmamışsa kurulumun durumuna göre ilk değer yazılır. */
export function checklistFlag(): ChecklistFlag {
  const db = getDb();
  try {
    const raw = readSetting(db, CHECKLIST_SETTING_KEY);
    if (raw === "active" || raw === "done") return raw;
    const onboardingDone = setupLoad().durum === "hazir";
    const flag = initialFlag(onboardingDone, hasTasks());
    writeSetting(db, CHECKLIST_SETTING_KEY, flag);
    return flag;
  } catch {
    return "done";
  }
}

export function setChecklistFlag(flag: ChecklistFlag): void {
  writeSetting(getDb(), CHECKLIST_SETTING_KEY, flag);
}

/**
 * Kartın durumu. Hepsi hazırsa bayrak "done" olur (bir daha görünmez); yanıt yine hazır görünümü
 * taşır, kart kendi kapanış geçişini oynatır.
 */
export function checklistStatus() {
  const flag = checklistFlag();
  if (flag === "done") return { visible: false as const, signals: null };
  const signals = checklistSignals();
  if (checklistView(signals).allReady) setChecklistFlag("done");
  return { visible: true as const, signals };
}

/** Claude oturumuna geçmemesi gereken ortam: servis yolları ve API anahtarı (kurulum sihirbazıyla aynı). */
function signInEnv(base: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(base)) {
    if (
      /^(WORKSPACE_|DB_PATH$|LOG_DIR$|WEB_PORT$|ANTHROPIC_API_KEY$|CLAUDECODE$|CLAUDE_CODE_)/i.test(
        k,
      )
    )
      continue;
    env[k] = v;
  }
  const local = join(homedir(), ".local", "bin");
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "Path";
  env[pathKey] = `${env[pathKey] ?? ""};${local}`;
  return env;
}

const psLiteral = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Görünür bir PowerShell penceresinde kökte `claude` açar: giriş ve güven sorusu orada yanıtlanır
 * (kurulum sihirbazının son adımı). Windows dışında ya da kök yoksa false.
 */
export function openSignInWindow(): boolean {
  const root = workspaceRoot();
  if (process.platform !== "win32" || !root || !existsSync(root)) return false;
  const t = checklistText.window;
  const script = [
    `$Host.UI.RawUI.WindowTitle = ${psLiteral(t.title)}`,
    `Write-Host ${psLiteral(t.title)} -ForegroundColor Cyan`,
    ...t.steps.map((line) => `Write-Host ${psLiteral(line)}`),
    "Write-Host",
    `Set-Location -LiteralPath ${psLiteral(root)}`,
    "claude",
  ].join("; ");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  // detached: Windows'ta alt süreç kendi konsol penceresini alır (görünür kalması istenir).
  const child = spawn(
    // pencere-acik: Claude girişi kullanıcının göreceği bir pencerede yapılır.
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    {
      cwd: root,
      env: signInEnv(process.env) as NodeJS.ProcessEnv,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    },
  );
  child.on("error", () => undefined);
  child.unref();
  return true;
}
