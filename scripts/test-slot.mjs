// `npm test`: aynı depoda (tüm worktree'ler) aynı anda tek test takımı çalışsın. Paralel test
// çalıştırmaları makineyi doldurup zaman aşımlarına yol açıyordu (2026-10-19 sahiplik araştırması).
// Yuva ortak .git içindeki kilit dosyasıdır; sahibi ölmüşse ya da nabzı kesilmişse devralınır.
// Teslim kontrolü (LAND_CHECK=1, calisma teslim) öncelikli: beklerken işaret bırakır, işaret
// canlıyken çalışanların kendi test koşuları yuvayı almaz (onaylı birleştirme sırada beklemesin).
//   TEST_SLOT=0 → beklemeden çalıştır. Argümanlar vitest'e geçer: npm test -- <dosya>
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { changedBase, relatedArgs } from "./changed-readers.mjs";

const PULSE_MS = 10_000;
const PULSE_OLD_MS = 2 * 60_000;
const WAIT_MS =
  Number(process.env.TEST_SLOT_WAIT_MS ?? process.env.TEST_YUVASI_BEKLE_MS) || 45 * 60_000;

const live = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

function owned(file) {
  try {
    const content = readFileSync(file, "utf8").trim();
    const age = Date.now() - statSync(file).mtimeMs;
    if (!content) return age < 5_000; // yeni açılmış, içeriği henüz yazılmamış
    return live(Number(content.split(" ")[0])) && age < PULSE_OLD_MS;
  } catch {
    return false;
  }
}

function acquireSlot(file) {
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(file, "wx");
      writeSync(fd, `${process.pid} ${new Date().toISOString()} nabiz`);
      closeSync(fd);
      return true;
    } catch {
      if (!owned(file)) {
        try {
          unlinkSync(file);
        } catch {
          // başkası aldı
        }
        continue;
      }
      return false;
    }
  }
  return false;
}

// node-pty'nin yerel kodu, konsol aniden ölünce süreci düşürebiliyor (0xC0000005; 2026-10-20, teslim
// ortamında ~1/10). Konsolları bilerek öldüren test ayrı vitest koşusunda çalışır, işçisi çökerse
// diğer dosyalar etkilenmez; yalnız işçi çökmesinde (gerçek test hatasında değil) bir kez yeniden
// denenir ve günlüğe yazılır.
const ISOLATED = ["apps/coordinator/src/team/console-detach.test.ts"];
const WORKER_CRASHED = /Worker exited unexpectedly/;

/** vitest'i çalıştırır, çıktıyı aynen geçirir; işçi çökmesi görüldü mü bildirir. */
function runVitest(args) {
  // TEST_SLOT_VITEST: testlerde vitest yerine çalışacak node betiği.
  const vitest =
    (process.env.TEST_SLOT_VITEST ?? process.env.TEST_YUVASI_VITEST) ||
    join(resolve(import.meta.dirname, ".."), "node_modules", "vitest", "vitest.mjs");
  // `related …` kendi komutudur (changed-readers.mjs); diğerleri `vitest run`.
  const command = args[0] === "related" ? args : ["run", ...args];
  const p = spawn(process.execPath, [vitest, ...command], {
    stdio: ["inherit", "pipe", "pipe"],
    windowsHide: true,
  });
  let crashed = false;
  const pass = (target) => (d) => {
    target.write(d);
    if (!crashed && WORKER_CRASHED.test(String(d))) crashed = true;
  };
  p.stdout.on("data", pass(process.stdout));
  p.stderr.on("data", pass(process.stderr));
  return new Promise((r) => p.on("close", (code) => r({ kod: code ?? 1, coktu: crashed })));
}

function writeCrash(gitDir, message) {
  console.error(message);
  if (!gitDir) return;
  try {
    appendFileSync(
      join(gitDir, "test-yuvasi-cokmeler.log"),
      `${new Date().toISOString()} ${message}
`,
    );
  } catch {
    // günlük yazılamadıysa stderr yeter
  }
}

/** vitest'in --changed için kullandığı dosyalar (cli-api findChangedFiles ile aynı üç kaynak). */
function changedSince(base) {
  const list = (cmd) => {
    const r = spawnSync("git", cmd, { encoding: "utf8", windowsHide: true });
    return r.status === 0 ? r.stdout.split(/\r?\n/).filter(Boolean) : [];
  };
  return [
    ...list(["diff", "--name-only", `${base}...HEAD`]),
    ...list(["diff", "--cached", "--name-only"]),
    ...list(["ls-files", "--other", "--modified", "--exclude-standard"]),
  ];
}

/** --changed koşusunda değişen istem .md'si varsa onu okuyan modüllere dayanan testler de koşar. */
function withRuntimeReaders(args) {
  const base = changedBase(args);
  if (!base) return args;
  const related = relatedArgs(args, changedSince(base));
  if (related)
    console.error("test-slot: istem dosyası değişti; okuyan modüllere dayanan testler de koşuyor.");
  return related ?? args;
}

async function run(gitDir) {
  // TEST_SLOT_COMMAND: testlerde vitest yerine çalışacak kabuk komutu.
  const slotCommand = process.env.TEST_SLOT_COMMAND ?? process.env.TEST_YUVASI_KOMUT;
  if (slotCommand) {
    const p = spawn(slotCommand, {
      stdio: "inherit",
      shell: true,
      windowsHide: true,
    });
    return new Promise((r) => p.on("close", (code) => r(code ?? 1)));
  }
  const raw = process.argv.slice(2);
  const args = withRuntimeReaders(raw);
  // Teslim kontrolü (calisma teslim, onay ön kontrolü): gerçek Windows süreç/zamanlama/kilit testleri
  // ("sirali" projesi, vitest.config.mts) birleştirmeyi durdurmaz; tam takım günde bir kez koşar
  // (apps/coordinator/src/daily-full-test.ts). Yavaş uçtan uca testler ("uctan-uca" projesi) tam
  // koşuda atlanır, artımlı koşuda (--changed) değişen dosyalara dayananları koşar. Karar: .memory/decisions.md.
  if ((process.env.LAND_CHECK ?? process.env.TESLIM_KONTROLU) === "1") {
    const projects = changedBase(raw)
      ? ["--project", "genel", "--project", "uctan-uca"]
      : ["--project", "genel"];
    // `related …` komutunda proje seçimi sona; `run`da başa (komut sözcüğünden sonra)
    return (
      await runVitest(args[0] === "related" ? [...args, ...projects] : [...projects, ...args])
    ).kod;
  }
  if (args.length) return (await runVitest(args)).kod; // npm test -- <dosya>: olduğu gibi
  const main = await runVitest(ISOLATED.flatMap((f) => ["--exclude", f]));
  let separate = await runVitest(ISOLATED);
  if (separate.kod !== 0 && separate.coktu) {
    writeCrash(
      gitDir,
      `Yalıtılmış test işçisi çöktü (${ISOLATED.join(", ")}); bir kez yeniden deneniyor.`,
    );
    separate = await runVitest(ISOLATED);
    writeCrash(gitDir, `Yeniden deneme: ${separate.kod === 0 ? "geçti" : "yine başarısız"}.`);
  }
  return main.kod || separate.kod;
}

const common = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
  encoding: "utf8",
  windowsHide: true,
});
if ((process.env.TEST_SLOT ?? process.env.TEST_YUVASI) === "0" || common.status !== 0)
  process.exit(await run(null));

const gitDir = resolve(common.stdout.trim());
const file = join(gitDir, "test-yuvasi.lock");
const prioritized = (process.env.LAND_CHECK ?? process.env.TESLIM_KONTROLU) === "1";
const PRIORITY_PREFIX = "test-yuvasi.oncelik-";
const mark = join(gitDir, `${PRIORITY_PREFIX}${process.pid}`);
const MARK_OLD_MS = 15_000;

/** Bekleyen canlı bir teslim kontrolü var mı (bu süreç dışında)? */
function submitPending() {
  let names = [];
  try {
    names = readdirSync(gitDir).filter((a) => a.startsWith(PRIORITY_PREFIX));
  } catch {
    return false;
  }
  for (const name of names) {
    const path = join(gitDir, name);
    const pid = Number(name.slice(PRIORITY_PREFIX.length));
    if (pid === process.pid) continue;
    let age = Infinity;
    try {
      age = Date.now() - statSync(path).mtimeMs;
    } catch {
      continue;
    }
    if (live(pid) && age < MARK_OLD_MS) return true;
    try {
      unlinkSync(path); // sahibi gitmiş işaret
    } catch {
      // başkası sildi
    }
  }
  return false;
}
const deleteMark = () => {
  try {
    unlinkSync(mark);
  } catch {
    // yok
  }
};

const son = Date.now() + WAIT_MS;
let announced = false;
const queued = () => {
  if (prioritized) {
    const t = new Date();
    try {
      closeSync(openSync(mark, "a"));
      utimesSync(mark, t, t);
    } catch {
      // .git yazılamıyorsa öncelik yok, bekleme yine çalışır
    }
    return !acquireSlot(file);
  }
  return submitPending() || !acquireSlot(file);
};
while (queued()) {
  if (Date.now() >= son) {
    if (prioritized) deleteMark();
    console.error(`Test yuvası ${Math.round(WAIT_MS / 60_000)} dk'da boşalmadı; vazgeçildi.`);
    process.exit(1);
  }
  if (!announced) {
    console.error("Başka bir test takımı çalışıyor; test yuvası bekleniyor…");
    announced = true;
  }
  await new Promise((r) => setTimeout(r, 1000));
}
if (prioritized) deleteMark();
const pulse = setInterval(() => {
  try {
    const t = new Date();
    utimesSync(file, t, t);
  } catch {
    // dosya gitti
  }
}, PULSE_MS);
const release = () => {
  clearInterval(pulse);
  try {
    if (readFileSync(file, "utf8").startsWith(`${process.pid} `)) unlinkSync(file);
  } catch {
    // zaten yok
  }
};
process.on("exit", () => {
  release();
  if (prioritized) deleteMark();
});
for (const s of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(s, () => process.exit(130));
process.exit(await run(gitDir));
