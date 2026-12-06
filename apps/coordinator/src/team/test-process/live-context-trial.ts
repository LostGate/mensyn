// Canlı bağlam dökümü için gerçek Claude Code ile deneme ortamı (canlı ekibe dokunmaz): geçici kökte
// gerçek terminal sunucusu + gerçek Claude (oturum adı `deneme-` önekli, tek çalışan, Haiku), web'in
// bağlandığı terminal ws vekili ve kart etkinliği (veritabanı). Akış: kısa ilk tur → boşta sessiz
// /context düzeltmesi → uzun, çok adımlı iş (meşgul). Her saniye canlı toplamı, pencereyi, ölçüm
// zamanını ve oturumdaki /context sayısını yazar ("CANLI"). Kök Claude'un güvendiği bir klasör olmalı.
// Kullanım: tsx live-context-trial.ts <kök> <web_port>
//   web: DB_PATH=<kök>\veri\workspace.db WORKSPACE_ROOT=<kök> WEB_PORT=<web_port> … dev
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { repoRoot } from "../../env";
import { createLogger } from "../../logger";
import { writeTeamActivity } from "../queue-dispatcher";
import { RemoteTeam, terminalServerStarter } from "../remote-team";
import { startTerminalServer } from "../server";
import { teamFolder } from "../terminals";

const root = process.argv[2]!;
const webPort = Number(process.argv[3]);
if (!root || !webPort || webPort === 4100) throw new Error("kök ve canlı olmayan web portu verin");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  WORKSPACE_ROOT: root,
  DB_PATH: join(root, "veri", "workspace.db"),
  LOG_DIR: join(root, "logs"),
  WORKSPACE_SESSION_PREFIX: "deneme-",
  WORKSPACE_PERMISSION_MODE: "auto",
  WORKSPACE_SETUP: JSON.stringify({ ekip: { calisanSayisi: 1, modeller: { calisan1: "haiku" } } }),
};
Object.assign(process.env, env);
const stateDir = teamFolder(join(root, "veri"));
const { db } = openDatabase({
  path: env.DB_PATH!,
  migrationsFolder: defaultMigrationsFolder(),
  skipBreaking: true,
});
const log = createLogger(env.LOG_DIR!, "canli-baglam.log");
const team = new RemoteTeam({
  stateDir,
  workspaceRoot: root,
  log,
  startServer: terminalServerStarter(repoRoot, env),
});
team.start();
startTerminalServer(team.bindTerminal, { port: webPort + 1, webPort, log });

const projects = join(homedir(), ".claude", "projects");
/** Oturum kaydındaki /context komutu sayısı. */
function sent(id: string): number {
  const sid = team.sessionOf(id);
  if (!sid) return 0;
  for (const d of readdirSync(projects)) {
    const f = join(projects, d, `${sid}.jsonl`);
    if (existsSync(f)) return readFileSync(f, "utf8").split("<command-name>/context").length - 1;
  }
  return 0;
}

const files = ["terminals.ts", "activity.ts", "terminal-server.ts", "session-cleanup.ts"].map((f) =>
  join(repoRoot, "apps", "coordinator", "src", "team", f).replace(/\\/g, "/"),
);
const BUSY = `Do these steps strictly one after another, never in parallel: ${files
  .map(
    (f, i) =>
      `(${i + 1}) read the whole file ${f} with the Read tool, then run the Bash command \`node -e "setTimeout(()=>{},8000)"\``,
  )
  .join(
    "; ",
  )}. Do not summarize anything. When all steps are done, reply with the single word: done`;

let phase = 0;
setInterval(() => {
  if (!team.bagli) return;
  writeTeamActivity(db, team);
  const u = team.snapshot().find((x) => x.id === "calisan1");
  if (!u?.open) return;
  if (phase === 0) {
    phase = 1;
    team.submit("calisan1", "Reply with just: ready");
    process.stdout.write("ILK\n");
  }
  if (process.argv.includes("--mesgul") && phase === 1 && existsSync(join(root, "mesgul"))) {
    phase = 2;
    team.submit("calisan1", BUSY);
    process.stdout.write("MESGUL\n");
  }
  const m = (
    u as {
      contextDump?: {
        live?: { total: number; window: number };
        context?: { time: string; carried?: true };
      };
    }
  ).contextDump;
  process.stdout.write(
    `CANLI ${new Date().toISOString()} busy=${u.busy} context=${u.context ?? "-"} live=${m?.live?.total ?? "-"}/${m?.live?.window ?? "-"} olcum=${m?.context?.time ?? "-"}${m?.context?.carried ? "(onceki)" : ""} gonderilen=${sent("calisan1")}\n`,
  );
}, 1000);
mkdirSync(join(root, "logs"), { recursive: true });
