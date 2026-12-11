// "Kapatacağım" akışının sunucu tarafı: `ekip kapanis --json` arka planda (ayrık süreç) başlar ve
// ilerlemeyi ekip klasöründeki kapanis-hazirligi.json'a yazar; arayüz bu dosyayı okur. Vazgeç,
// kapanis-iptal.json'u yazar (komut sonraki yoklamada görür, üyeleri işine döndürür). Karar mantığı
// komutta (apps/coordinator/src/team/shutdown-command.ts); burada yalnız başlatma, okuma ve iptal var.
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { storedRead, storedWrite, SHUTDOWN_PROGRESS_KEYS } from "@workspace/shared";
import { systemRoot } from "./team-refresh";
import { teamLibText } from "./strings-lib";

export const SHUTDOWN_PROGRESS_FILE = "kapanis-hazirligi.json";
export const SHUTDOWN_CANCEL_FILE = "kapanis-iptal.json";
/** Süreç ölmüş ama dosya "sürüyor" kalmışsa bu kadar sessizlikten sonra bitmiş sayılır. */
export const PROGRESS_STALE_MS = 60_000;

export type ShutdownMemberStatus = "bekleniyor" | "hazir" | "eksik" | "takildi" | "gonderilemedi";

export interface ShutdownMember {
  id: string;
  label: string;
  hazir: boolean;
  devirNotu: boolean | null;
  neden?: string;
  durum?: ShutdownMemberStatus;
  kirli?: boolean;
}

export interface ShutdownProgress {
  surum: 1;
  pid: number;
  basladi: number;
  guncellendi: number;
  asama: "suruyor" | "bitti" | "vazgecildi" | "hata";
  hata?: string;
  bekleMs: number;
  uyeler: ShutdownMember[];
}

export function teamFolder(dbPath = process.env.DB_PATH): string | null {
  return dbPath ? dataPlaceResolve(dirname(dbPath), "ekip") : null;
}

function readJson<T>(path: string): T | null {
  try {
    return storedRead<T>(JSON.parse(readFileSync(path, "utf8")), SHUTDOWN_PROGRESS_KEYS);
  } catch {
    return null;
  }
}

/** Son hazırlığın hâli; hiç yoksa null. Yazmayı bırakmış "sürüyor" kaydı hata sayılır. */
export function shutdownProgress(folder = teamFolder(), now = Date.now()): ShutdownProgress | null {
  if (!folder) return null;
  const k = readJson<ShutdownProgress>(join(folder, SHUTDOWN_PROGRESS_FILE));
  if (!k) return null;
  if (k.asama === "suruyor" && now - k.guncellendi > PROGRESS_STALE_MS)
    return { ...k, asama: "hata", hata: teamLibText.preparationCut };
  return k;
}

export type StartResult = { ok: true } | { ok: false; hata: string };

/** `ekip kapanis --json` ayrık süreçte; sürüyorsa yeniden başlatılmaz. */
export function startShutdown(
  root = systemRoot(),
  env: NodeJS.ProcessEnv = process.env,
  start: typeof spawn = spawn,
): StartResult {
  const folder = teamFolder(env.DB_PATH);
  if (!folder) return { ok: false, hata: teamLibText.noDbPath };
  if (shutdownProgress(folder)?.asama === "suruyor") return { ok: true };
  try {
    const c = start(
      process.execPath,
      [
        join(root, "node_modules", "tsx", "dist", "cli.mjs"),
        join(root, "apps", "coordinator", "src", "cli", "team.ts"),
        "kapanis",
        "--json",
      ],
      { cwd: root, env, detached: true, stdio: "ignore", windowsHide: true },
    );
    c.unref();
    // Komut ayağa kalkana dek (tsx derlemesi birkaç saniye) arayüz hemen "sürüyor" görsün. pid 0:
    // komut bu kaydı kendi süren hazırlığı sanmaz; komut hiç başlamazsa kayıt bayatlayıp hata olur.
    const now = Date.now();
    writeFileSync(
      join(folder, SHUTDOWN_PROGRESS_FILE),
      // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
      JSON.stringify(
        storedWrite(
          {
            surum: 1,
            pid: 0,
            basladi: now,
            guncellendi: now,
            asama: "suruyor",
            bekleMs: 0,
            uyeler: [],
          } satisfies ShutdownProgress,
          SHUTDOWN_PROGRESS_KEYS,
        ),
      ),
    );
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      hata: error instanceof Error ? error.message : teamLibText.commandStartFailed,
    };
  }
}

/** Vazgeç: komut sonraki yoklamada (≤3 sn) görür. */
export function cancelShutdown(folder = teamFolder()): StartResult {
  if (!folder) return { ok: false, hata: teamLibText.noDbPath };
  if (shutdownProgress(folder)?.asama !== "suruyor")
    return { ok: false, hata: teamLibText.noOngoingPreparation };
  writeFileSync(
    join(folder, SHUTDOWN_CANCEL_FILE), // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
    JSON.stringify({ zaman: Date.now(), time: Date.now() }),
  );
  return { ok: true };
}
