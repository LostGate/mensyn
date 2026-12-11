// Uçtan uca test için koordinatör taklidi: gerçek UzakEkip + terminal ws sunucusu. Terminal sunucusunu
// koordinatörün kullandığı başlatıcıyla açar; bağlanınca "HAZIR <json>" yazar ve açık kalır.
// Kullanım: tsx koordinator-taklidi.ts <ws_port>   (DB_PATH, LOG_DIR ... ortamdan)
import { dirname } from "node:path";
import { repoRoot } from "../../env";
import { createLogger } from "../../logger";
import { startTerminalServer } from "../server";
import { teamFolder } from "../terminals";
import { RemoteTeam, terminalServerStarter } from "../remote-team";

const port = Number(process.argv[2]);
const log = createLogger(process.env.LOG_DIR!, "taklit.log");
const team = new RemoteTeam({
  stateDir: teamFolder(dirname(process.env.DB_PATH!)),
  workspaceRoot: process.env.WORKSPACE_ROOT!,
  log,
  startServer: terminalServerStarter(repoRoot, process.env),
});
team.start();
startTerminalServer(team.bindTerminal, { port, webPort: 4100, log });
const wait = setInterval(() => {
  const memberEntries = team.snapshot();
  if (!team.bagli || !memberEntries.every((u) => u.open)) return;
  clearInterval(wait);
  process.stdout.write(
    `HAZIR ${JSON.stringify({ sunucuPid: team.sunucu?.pid, uyeler: memberEntries })}\n`,
  );
}, 200);
