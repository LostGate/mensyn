// Kapanış benzetimi (kapanis-benzetimi.test.ts) için koordinatör taklidi: gerçek UzakEkip + terminal
// sunucusu, üretimdeki kapanış bekçisi ve devam döngüsü (index.ts ile aynı bağlantı; tik 500 ms).
// `ekip kapanis` komutu için ekip durum dosyasını da (farkındalığın yerine, sade) yazar.
// Bağlanınca "HAZIR <json>" yazar; devam mesajı gidince "DEVAM <json>", koordinatör bilgisi "BILGI <metin>".
// Kullanım: tsx kapanis-koordinatoru.ts   (DB_PATH, LOG_DIR, WORKSPACE_ROOT, FAKE_CLAUDE_PROJECTS ortamdan)
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { repoRoot } from "../../env";
import { UpdateContinue } from "../../update-resume";
import {
  CLOSING_CONTINUE_FILE,
  ClosingWatcher,
  isClosingBusy,
  coordinatorInfo,
} from "../../shutdown";
import { createLogger } from "../../logger";
import { awarenessPath } from "../awareness-run";
import { OPEN_STATES, readLedger } from "../task-ledger";
import { teamFolder } from "../terminals";
import { RemoteTeam, terminalServerStarter } from "../remote-team";

const stateDir = teamFolder(dirname(process.env.DB_PATH!));
const log = createLogger(process.env.LOG_DIR!, "kapanis-benzetim.log");
const team = new RemoteTeam({
  stateDir,
  workspaceRoot: process.env.WORKSPACE_ROOT!,
  log,
  startServer: terminalServerStarter(repoRoot, process.env),
  projectsFolder: process.env.FAKE_CLAUDE_PROJECTS!,
});
const tasks = (id: string) =>
  readLedger(stateDir).tasks.filter((k) => k.role === id && OPEN_STATES.has(k.status));
const proceed = new UpdateContinue({
  dosya: join(stateDir, CLOSING_CONTINUE_FILE),
  ekip: team,
  tasks: tasks,
  log,
  isBusy: isClosingBusy,
  sent: (u) => {
    process.stdout.write(`DEVAM ${JSON.stringify(u)}\n`);
    process.stdout.write(`BILGI ${u.koordinator}: ${coordinatorInfo(u)}\n`);
  },
});
const watcher = new ClosingWatcher({
  stateDir,
  ekip: team,
  tasks: () => readLedger(stateDir).tasks,
  worktree: () => null,
  log,
});
team.start();
let ready = false;
// Üretimdeki gibi (index.ts closingTimer) tik hatası süreci düşürmez: Windows'ta görüntünün
// yeniden adlandırılması tarayıcı kilidine (EPERM/EBUSY) takılabilir; sonraki tik yeniden yazar.
setInterval(() => {
  try {
    tick();
  } catch (err) {
    process.stdout.write(`HATA ${String(err)}\n`);
    log.error({ err }, "shutdown simulation tick error");
  }
}, 500);

function tick() {
  const memberEntries = team.snapshot();
  if (!team.bagli) return;
  watcher.tick();
  proceed.tick();
  writeFileSync(
    awarenessPath(stateDir),
    JSON.stringify({
      updated: new Date().toISOString(),
      bagli: true,
      members: memberEntries.map((u) => ({
        id: u.id,
        label: u.id,
        status: !u.open ? "kapali" : u.busy ? "calisiyor" : "bosta",
        sonEtkinlik: u.lastOutputAt ? new Date(u.lastOutputAt).toISOString() : null,
        isler: [],
      })),
      uyarilar: [],
      sonGuncelleme: null,
      sonOlaylar: [],
      kalici: {},
    }),
  );
  if (!ready && memberEntries.every((u) => u.open)) {
    ready = true;
    process.stdout.write(
      `HAZIR ${JSON.stringify({ sunucuPid: team.sunucu?.pid, oturumlar: memberEntries.map((u) => [u.id, team.sessionOf(u.id)]) })}\n`,
    );
  }
}
