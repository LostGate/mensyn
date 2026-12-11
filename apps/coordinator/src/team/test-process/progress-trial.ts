// İş gidişatı ve "Kapatacağım" akışının deneme ortamı (canlı ekibe dokunmaz): geçici kökte gerçek
// terminal sunucusu + sahte Claude, kapanış bekçisi, ekip durum dosyası ve kart etkinliği
// (veritabanı). Üç üyeye iş verir; iki üyenin worktree'si commit'lenmemiş değişiklikle açılır.
// Kapanış mesajı gelince sahte çalışanın yapacağını taklit eder: calisan1 notu hemen yazıp
// commit'ler, calisan2 yalnız hatırlatmadan sonra (hatırlatma yolu), calisan3'ün worktree'si yok.
// Yapılacaklar listesi sahte Claude'da olmadığından kart etkinliğine sabit örnek eklenir.
// Kullanım: tsx gidisat-deneme.ts <kök>   (web'i DB_PATH=<kök>\veri\workspace.db ile açın)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { repoRoot } from "../../env";
import { ClosingWatcher } from "../../shutdown";
import { createLogger } from "../../logger";
import { awarenessPath } from "../awareness-run";
import { readLedger, assignTask, ledgerPath } from "../task-ledger";
import { SHUTDOWN_PROGRESS_FILE, type ShutdownProgress } from "../shutdown-command";
import { writeTeamActivity } from "../queue-dispatcher";
import { TOKEN_TITLE, readInfo } from "../terminal-server";
import { teamFolder } from "../terminals";
import { RemoteTeam, terminalServerStarter } from "../remote-team";
import WebSocket from "ws";

const root = process.argv[2]!;
const testProcessDir = import.meta.dirname;
const env: NodeJS.ProcessEnv = {
  ...process.env,
  WORKSPACE_ROOT: root,
  DB_PATH: join(root, "veri", "workspace.db"),
  WORKTREE_DIR: join(root, "wt"),
  LOG_DIR: join(root, "logs"),
  WORKSPACE_CLAUDE_EXE: process.execPath,
  WORKSPACE_CLAUDE_PRE_ARGS: JSON.stringify([join(testProcessDir, "fake-claude.mjs")]),
  FAKE_CLAUDE_PROJECTS: join(root, "projeler"),
};
Object.assign(process.env, env);
const stateDir = teamFolder(join(root, "veri"));
mkdirSync(stateDir, { recursive: true });
const { db } = openDatabase({
  path: env.DB_PATH!,
  migrationsFolder: defaultMigrationsFolder(),
  skipBreaking: true,
});
const log = createLogger(env.LOG_DIR!, "gidisat-deneme.log");

const git = (cwd: string, args: string[]) =>
  execFileSync("git", args, { cwd, windowsHide: true, stdio: "pipe" }).toString().trim();
const wt = (role: string) => join(root, ".calisma", role, "sistem");
for (const role of ["calisan1", "calisan2"]) {
  const d = wt(role);
  if (existsSync(d)) {
    // yeniden açılışta da yarım değişiklik olsun
    writeFileSync(
      join(d, "yarim.ts"),
      `// unfinished change ${Date.now()}
`,
    );
    continue;
  }
  mkdirSync(join(d, ".hafiza"), { recursive: true });
  git(d, ["init", "-q", "-b", "main"]);
  git(d, ["config", "user.email", "deneme@localhost"]);
  git(d, ["config", "user.name", "deneme"]);
  writeFileSync(join(d, ".hafiza", "durum.md"), "# durum\n");
  git(d, ["add", "-A"]);
  git(d, ["commit", "-qm", "init"]);
  git(d, ["checkout", "-qb", `${role}/deneme`]);
  writeFileSync(join(d, "yarim.ts"), "// unfinished change\n");
}

const MIN = 60_000;
const tasks = [
  { rol: "calisan1", konu: "ekip-sayfasi", once: 42 * MIN, text: "Team page layout" },
  { rol: "calisan2", konu: "rapor-grafik", once: 18 * MIN, text: "Report charts" },
  { rol: "calisan3", konu: "fiyat-arastirmasi", once: 7 * MIN, text: "Servo price research" },
];
if (!readLedger(stateDir).tasks.length) {
  // Benzer geçmiş işler (tahmin dayanağı): 20–40 dk süren teslimler.
  for (const [i, duration] of [22, 28, 31, 35, 40].entries()) {
    const z = Date.now() - (2 + i) * 24 * 60 * MIN;
    const { task: task } = assignTask(stateDir, {
      role: "calisan4",
      coordinator: "koordinator",
      project: "workspace",
      topic: `gecmis-${i}`,
      repo: "sistem",
      followUp: false,
      time: z,
    } as Parameters<typeof assignTask>[1]);
    const d = JSON.parse(readFileSync(ledgerPath(stateDir), "utf8"));
    const k = d.isler.find((x: { no: number }) => x.no === task.no);
    Object.assign(k, { status: "teslim", updated: z + duration * MIN, sonuc: "Done" });
    writeFileSync(ledgerPath(stateDir), JSON.stringify(d));
  }
  for (const i of tasks) {
    const z = Date.now() - i.once;
    const { task: task } = assignTask(stateDir, {
      role: i.rol,
      coordinator: "koordinator",
      project: "workspace",
      topic: i.konu,
      repo: i.rol === "calisan3" ? null : "sistem",
      followUp: false,
      time: z,
    } as Parameters<typeof assignTask>[1]);
    const d = JSON.parse(readFileSync(ledgerPath(stateDir), "utf8"));
    const k = d.isler.find((x: { no: number }) => x.no === task.no);
    Object.assign(k, {
      status: "calisiyor",
      araDurum: i.rol === "calisan3" ? "Three vendors compared, adding shipping costs." : null,
    });
    writeFileSync(ledgerPath(stateDir), JSON.stringify(d));
  }
}

const team = new RemoteTeam({
  stateDir,
  workspaceRoot: root,
  log,
  startServer: terminalServerStarter(repoRoot, env),
  projectsFolder: env.FAKE_CLAUDE_PROJECTS!,
});
const watcher = new ClosingWatcher({
  stateDir,
  ekip: team,
  tasks: () => readLedger(stateDir).tasks,
  worktree: () => null,
  log,
});

// Sahte Claude'da yapılacaklar listesi yok: kart etkinliğine sabit örnek.
const todo: Record<string, { complete: number; total: number; ongoing?: string }> = {
  calisan1: { complete: 3, total: 5, ongoing: "Trying the card layout on a phone" },
  calisan2: { complete: 1, total: 4, ongoing: "Measuring chart colors" },
};
const begin = new Date(Date.now() - 2 * MIN).toISOString();
const teamStub = {
  submit: () => false,
  snapshot: () =>
    team.snapshot().map((u) => ({
      ...u,
      ...(todo[u.id] && u.busy ? { todo: { ...todo[u.id]!, time: begin } } : {}),
      ...(u.busy
        ? {
            task: {
              title: tasks.find((x) => x.rol === u.id)?.text ?? "",
              project: "workspace",
              time: begin,
            },
          }
        : {}),
    })),
};

async function send(id: string, text: string) {
  const b = readInfo(stateDir)!;
  const ws = new WebSocket(`ws://127.0.0.1:${b.port}/kontrol`, {
    headers: { [TOKEN_TITLE]: b.anahtar },
  });
  await new Promise<void>((r, j) => {
    ws.on("open", () => ws.send(JSON.stringify({ t: "gonder", id, text: text }), () => r()));
    ws.on("error", j);
  });
  setTimeout(() => ws.close(), 300);
}

// Kapanış isteğine sahte çalışanın tepkisi (devir notu + commit).
const done = new Set<string>();
function writeHandover(role: string) {
  const d = wt(role);
  writeFileSync(
    join(d, ".hafiza", "durum.md"),
    `# durum\nWhat is done: trial (${new Date().toISOString()}). Next: continue.\n`,
  );
  git(d, ["add", "-A"]);
  git(d, ["commit", "-qm", "WIP: deneme"]);
  done.add(role);
  process.stdout.write(`DEVIR ${role}\n`);
}

team.start();
let taskGiven = false;
setInterval(() => {
  if (!team.bagli) return;
  const memberEntries = team.snapshot();
  watcher.tick();
  writeTeamActivity(db, teamStub);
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
  if (!taskGiven && memberEntries.every((u) => u.open)) {
    taskGiven = true;
    for (const i of tasks) void send(i.rol, `[workspace] New task: ${i.text}`);
    process.stdout.write("HAZIR\n");
  }
  let k: ShutdownProgress | null = null;
  try {
    k = JSON.parse(readFileSync(join(stateDir, SHUTDOWN_PROGRESS_FILE), "utf8"));
  } catch {
    // hazırlık yok
  }
  if (k?.asama === "suruyor") {
    for (const u of k.uyeler) {
      if (done.has(u.id) || !existsSync(wt(u.id))) continue;
      if (u.id === "calisan1" && u.durum === "bekleniyor") writeHandover(u.id);
      if (u.id === "calisan2" && u.neden === "not bekleniyor") writeHandover(u.id);
    }
  }
}, 500);
