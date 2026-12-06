// Bağlam halkasının kendiliğinden /context'i için deneme ortamı (canlı ekibe dokunmaz): geçici kökte
// gerçek terminal sunucusu + sahte Claude (giriş kutusu ve /context kayıtları; FAKE_CLAUDE_BOX), web'in
// bağlandığı terminal ws vekili ve kart etkinliği (veritabanı). calisan1 ve calisan3 boşta, calisan2
// süren bir turda (meşgul). Her saniye rol başına gönderilen /context sayısını yazar ("OLCUM").
// Kullanım: tsx context-trial.ts <kök> <web_port>
//   web: DB_PATH=<kök>\veri\workspace.db WORKSPACE_ROOT=<kök> WEB_PORT=<web_port> … dev
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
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
const testProcessDir = import.meta.dirname;
// Terminal sunucusu oturum kayıtlarını ev klasöründe (~/.claude/projects) arar: ev geçici köke
// yönlendirilir, sahte Claude oraya yazar; gerçek ~/.claude'a dokunulmaz.
const projects = join(root, ".claude", "projects");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  WORKSPACE_ROOT: root,
  USERPROFILE: root,
  HOME: root,
  DB_PATH: join(root, "veri", "workspace.db"),
  LOG_DIR: join(root, "logs"),
  WORKSPACE_CLAUDE_EXE: process.execPath,
  WORKSPACE_CLAUDE_PRE_ARGS: JSON.stringify([join(testProcessDir, "fake-claude.mjs")]),
  FAKE_CLAUDE_PROJECTS: projects,
  FAKE_CLAUDE_BOX: "1",
};
Object.assign(process.env, env);
const stateDir = teamFolder(join(root, "veri"));
const { db } = openDatabase({
  path: env.DB_PATH!,
  migrationsFolder: defaultMigrationsFolder(),
  skipBreaking: true,
});
const log = createLogger(env.LOG_DIR!, "baglam-deneme.log");
const team = new RemoteTeam({
  stateDir,
  workspaceRoot: root,
  log,
  startServer: terminalServerStarter(repoRoot, env),
  projectsFolder: projects,
});
team.start();
startTerminalServer(team.bindTerminal, { port: webPort + 1, webPort, log });

/** Rolün oturum kaydındaki /context komutu sayısı (sahte Claude'a ulaşan gönderimler). */
function sent(id: string): number {
  const sid = team.sessionOf(id);
  if (!sid || !existsSync(projects)) return 0;
  for (const d of readdirSync(projects)) {
    const f = join(projects, d, `${sid}.jsonl`);
    if (existsSync(f)) return readFileSync(f, "utf8").split("<command-name>/context").length - 1;
  }
  return 0;
}

let started = false;
setInterval(() => {
  if (!team.bagli) return;
  writeTeamActivity(db, team);
  const members = team.snapshot();
  if (!started && members.length && members.every((u) => u.open)) {
    started = true;
    // İlk istem oturum kaydını açar: calisan1/3 turu kapatır (boşta), calisan2 süren turda kalır.
    team.submit("calisan1", "[kapanis]");
    team.submit("calisan3", "[kapanis]");
    team.submit("calisan2", "bir iş yap");
    process.stdout.write("HAZIR\n");
  }
  if (started)
    process.stdout.write(
      `OLCUM ${new Date().toISOString()} ${["calisan1", "calisan2", "calisan3"]
        .map((id) => {
          const u = members.find((x) => x.id === id);
          return `${id}=${sent(id)}${u?.busy ? "(mesgul)" : ""}${u?.contextDump?.measurement ? `[${u.contextDump.measurement.status}]` : ""}`;
        })
        .join(" ")}\n`,
    );
}, 1000);
mkdirSync(join(root, "logs"), { recursive: true });
