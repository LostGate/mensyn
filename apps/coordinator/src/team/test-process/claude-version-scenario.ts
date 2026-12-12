// Claude Code otomatik yükseltmenin uçtan uca senaryosu (ayrı node sürecinde; claude-surum-uctan.test.ts
// ve elle: node --import tsx <bu dosya>). Gerçek TeamTerminals + node-pty + ClaudeGuncelleyici; npm
// sahte (ağ yok), sürüm exe'leri node.exe kopyası + sahte-claude-surum.mjs. Her adım "ADIM …" satırı,
// sonunda "SONUC <json>".
import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Logger } from "../../logger";
import {
  ClaudeUpdater,
  CHECK_INTERVAL_MS,
  PAKET,
  readStatus,
  activeVersion,
  tryReal,
  paketExe,
  versionText,
  readTerminalVersions,
  readTrigger,
  type NpmClient,
} from "../claude-version";
import { BULK_WINDOW_MS } from "../startup-decision";
import { TeamTerminals, sdkClaudeExecutable } from "../terminals";

const script = join(import.meta.dirname, "fake-claude-version.mjs");
const tmp = mkdtempSync(join(tmpdir(), "ws-claude-surum-"));
const root = join(tmp, "claude-surumleri");
mkdirSync(root, { recursive: true });
process.env.WORKSPACE_CLAUDE_VERSIONS = root;
delete process.env.WORKSPACE_CLAUDE_EXE;
process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([script]);
process.env.FAKE_ERROR_ROLE = "calisan1";
process.env.FAKE_ERROR_VERSION = "0.3.900";
// Sahte Claude davranışı rol başına dosyada (fake-claude-version.mjs); yazım tmp + rename ile atomik.
const behaviorDir = join(tmp, "sahte-davranis");
mkdirSync(behaviorDir, { recursive: true });
process.env.FAKE_BEHAVIOR = behaviorDir;
const setBehavior = (role: string, b: { cik?: number; acilis?: number[] }) => {
  const file = join(behaviorDir, `${role}.json`);
  writeFileSync(`${file}.tmp`, JSON.stringify(b));
  renameSync(`${file}.tmp`, file);
};

const step = (text: string, data?: unknown) =>
  console.log(`ADIM ${text}${data === undefined ? "" : ` ${JSON.stringify(data)}`}`);

// Tam test yükünde adımlar yavaşlar; süre yalnız başarısızlıkta beklenir (senaryo sınırı e2e testte).
async function wait<T>(fn: () => T | undefined | null | false, ms = 60_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}

// Sahte npm kayıt defteri: en yeni sürüm elle ayarlanır; kurulum = node.exe kopyası.
let recordLedger = "0.3.900";
const npm: NpmClient = {
  async enYeni(paket) {
    step("npm view", { paket, enYeni: recordLedger });
    return recordLedger;
  },
  async kur(paket, version, target) {
    const exe = join(target, "node_modules", ...paket.split("/"), "claude.exe");
    mkdirSync(dirname(exe), { recursive: true });
    // Hep kopya: node.exe yazılabilir bir yerdeyse (CI hostedtoolcache) hard link kurulur ve çalışan exe'nin
    // bağı silinebilir, kilit sınanamaz (2026-12-12, beta.5 CI). Gerçek npm kurulumu da ayrı dosya yazar.
    copyFileSync(process.execPath, exe);
    step("npm install (sahte)", { paket: `${paket}@${version}`, hedef: target });
  },
};
const realPackage = paketExe();
const attempt = async (exe: string): Promise<string> => {
  // package-lock exe'si gerçek `claude --version` ile; sahte sürümler betikle.
  if (exe === realPackage.yol) return tryReal(exe);
  const out = await new Promise<string>((ok, reject) =>
    execFile(exe, [script, "--version"], { windowsHide: true, timeout: 30_000 }, (e, so) =>
      e ? reject(e) : ok(String(so)),
    ),
  );
  const m = /(\d+\.\d+\.\d+) \(Claude Code\)/.exec(out);
  if (!m) throw new Error(`beklenmedik: ${out}`);
  step("--version denendi", { exe: exe.slice(root.length + 1), cli: m[1] });
  return m[1]!;
};

const records: string[] = [];
const log = {
  info: (o: object, msg: string) => records.push(`${msg} ${JSON.stringify(o)}`),
  warn: (o: object, msg: string) => records.push(`UYARI ${msg} ${JSON.stringify(o)}`),
  error: (o: object, msg: string) => records.push(`HATA ${msg} ${JSON.stringify(o)}`),
  debug: () => {},
} as unknown as Logger;

const team = new TeamTerminals(tmp, join(tmp, "veri"), log, join(tmp, "projeler"));
// Üretimde terminaller kurulu claude'u çalıştırır (#208); bu senaryo otomatik yükseltilen exe yolunu sınar.
team.claudeSource = "managed";
let hour = Date.now();
const notifications: string[] = [];
const g = new ClaudeUpdater({
  kok: root,
  npm,
  attempt: attempt,
  paket: () => realPackage,
  teamIdle: () => team.snapshot().every((u) => !u.busy),
  notify: (text, urgent) => {
    notifications.push(text);
    step(`notice to the coordinator${urgent ? " (URGENT)" : ""}`, text);
  },
  log,
  now: () => hour,
});

const screen = new Map<string, string>();
for (const id of ["calisan1", "calisan2", "calisan3"])
  team.get(id)!.connect((e) => {
    if (e.t === "o") screen.set(id, (screen.get(id) ?? "") + e.d);
  });
const pidOf = (id: string, sdk: string) =>
  new RegExp(`SAHTE-CLAUDE surum=${sdk.replace(/\./g, "\\.")} pid=(\\d+)`).exec(
    screen.get(id) ?? "",
  )?.[1];
/** Ekrandaki son açılışın PID'i (yeniden açılınca değişir). */
const lastPid = (id: string, sdk: string) =>
  [
    ...(screen.get(id) ?? "").matchAll(
      new RegExp(`SAHTE-CLAUDE surum=${sdk.replace(/\./g, "\\.")} pid=(\\d+)`, "g"),
    ),
  ].at(-1)?.[1];

let result: Record<string, unknown> = {};
try {
  step("start: package-lock exe", { sdk: realPackage.sdk, selection: activeVersion().sdk });

  // 1) Günlük kontrol: npm'de 0.3.900 → ayrı klasöre kur, dene, ekip boş → etkin.
  await g.tick();
  const d1 = readStatus(root);
  step("after round 1", { aktif: d1.aktif?.sdk, paketCli: d1.paket?.cli, sonuc: d1.sonSonuc });
  step("selection", {
    terminal: team.terminalClaude().yol.slice(root.length + 1),
    jsApiSameExe: sdkClaudeExecutable() === team.terminalClaude().yol,
  });

  // 2) İki terminal 0.3.900 ile açılır; calisan1 "bu modeli desteklemiyor" hatası verir.
  team.get("calisan2")!.start();
  await wait(() => pidOf("calisan2", "0.3.900"));
  const pid2 = pidOf("calisan2", "0.3.900")!;
  step("calisan2 opened", { sdk: "0.3.900", pid: pid2 });
  team.get("calisan1")!.start();
  const trigger = await wait(() => readTrigger(root));
  step("version error caught in calisan1 output → tetik.json", trigger);

  // 3) Tetik: 24 saat beklenmeden kontrol; npm'de 0.3.901 → kur, dene, hemen geç.
  recordLedger = "0.3.901";
  hour += 60_000;
  await g.tick();
  const d3 = readStatus(root);
  step("after trigger round", { aktif: d3.aktif?.sdk, yedek: d3.yedek?.sdk });

  // 4) Terminal sunucusu turu: hatalı calisan1 aynı oturumla 0.3.901'de açılır; calisan2 kesilmez.
  const refreshed = team.surumIzle();
  step("surumIzle", { refreshed });
  await wait(() => pidOf("calisan1", "0.3.901"));
  step("calisan1 on the new version", { pid: pidOf("calisan1", "0.3.901") });
  step("calisan2 still open, same process", { acik: team.get("calisan2")!.open, pid: pid2 });

  // 5) Ertesi gün: npm'de 0.3.902 (--version geçer ama terminal açılışta çöker).
  recordLedger = "0.3.902";
  hour += CHECK_INTERVAL_MS;
  await g.tick();
  const d5 = readStatus(root);
  step("next-day round", {
    aktif: d5.aktif?.sdk,
    yedek: d5.yedek?.sdk,
    silinecek: d5.silinecek,
    "0.3.900 folder": existsSync(join(root, "0.3.900")),
  });

  // 6) calisan3 0.3.902 ile açılır → hemen çıkar → işaretlenir → 0.3.901 ile yeniden açılır.
  team.get("calisan3")!.start();
  await wait(() => pidOf("calisan3", "0.3.901"));
  step("calisan3 crashed on 0.3.902, opened with 0.3.901", { pid: pidOf("calisan3", "0.3.901") });
  hour += 60_000;
  await g.tick();
  const d6 = readStatus(root);
  step("rollback round", {
    aktif: d6.aktif?.sdk,
    yedek: d6.yedek?.sdk,
    kotu: d6.kotu,
    uyari: d6.uyari,
  });

  // 7) calisan2 kapanınca kilitli eski sürüm (0.3.900) silinir; yalnız bir yedek kalır.
  team.get("calisan2")!.stop();
  await new Promise((r) => setTimeout(r, 1500));
  hour += 60_000;
  await g.tick();
  const d7 = readStatus(root);
  step("temizlik", {
    silinecek: d7.silinecek,
    "0.3.900 folder": existsSync(join(root, "0.3.900")),
  });
  // 8) 2026-11-24/29 olayı: açık iki terminal 0x40010004 ile toplu kapanır, yeniden açılışlar iki kez
  //    0xC0000142 verir. Eski kod burada 0.3.901'i (ve yedeği) kötü sayıyordu; yeni kod kapanış
  //    penceresini bekler, ortam kodunu aralıklı yeniden dener ve sürümü işaretlemez.
  team.shutdownWaitingMs = 1_500;
  team.envIntervalMs = 300;
  // Üretimdeki sıra korunur: kopma sonrası yeniden açma (3 sn) toplu kapanış penceresinden (2 sn)
  // uzun, yani ikinci terminalin kapanışı ilk terminal yeniden açılmadan görülür. 200 ms'de yük altında
  // ilk terminal pencere başlamadan açılıp çıkışı "kapanış" sayılıyordu (ortamHatasi 3, kararsız).
  team.disconnectAgainMs = BULK_WINDOW_MS;
  const before = { c1: lastPid("calisan1", "0.3.901"), c3: lastPid("calisan3", "0.3.901") };
  const recordBefore = records.length;
  const t8 = Date.now();
  setBehavior("calisan1", { cik: 0x40010004, acilis: [-1073741502, -1073741502] });
  setBehavior("calisan3", { cik: 0x40010004, acilis: [-1073741502, -1073741502] });
  await wait(() => records.slice(recordBefore).some((k) => k.includes("mass console close")));
  const bulkAni = Date.now();
  // eski kayıtlar Türkçe günlük satırı içerebilir
  const envErrors = () =>
    records
      .slice(recordBefore)
      .filter((k) => k.includes("startup environment error") || k.includes("açılışta ortam hatası"))
      .length;
  // Pid değişimi ikinci ortam hatası günlüğe düşmeden görülebilir (yük altında 3 sayıldı): beklenen
  // dört kayıt da gelene kadar beklenir; eksik kalırsa adım süre aşımıyla düşer.
  await wait(
    () =>
      lastPid("calisan1", "0.3.901") !== before.c1 &&
      lastPid("calisan3", "0.3.901") !== before.c3 &&
      envErrors() >= 4,
  );
  await new Promise((r) => setTimeout(r, 500));
  const envError = envErrors();
  const openingAfterMs = Date.now() - bulkAni;
  hour += 60_000;
  await g.tick();
  const d8 = readStatus(root);
  step("mass shutdown scenario", {
    bulk: bulkAni - t8,
    acilisSonrasiMs: openingAfterMs,
    ortamHatasi: envError,
    aktif: d8.aktif?.sdk,
    kotu: d8.kotu,
  });
  step("terminals.json", readTerminalVersions(root));
  console.log(versionText(root, hour));

  result = {
    firstActive: d1.aktif?.sdk,
    triggerNeeded: trigger.gereken,
    triggerAfterActive: d3.aktif?.sdk,
    triggerAfterBackup: d3.yedek?.sdk,
    refreshed,
    worker1New: !!pidOf("calisan1", "0.3.901"),
    worker2NotCut: !!pid2,
    brokenSkipped: d5.aktif?.sdk,
    lockedDeleteFailed: d5.silinecek,
    backReturnActive: d6.aktif?.sdk,
    kotu: d6.kotu,
    worker3Open: !!pidOf("calisan3", "0.3.901"),
    lastDeletable: d7.silinecek,
    oldFolderExists: existsSync(join(root, "0.3.900")),
    bulkShutdownDetected: bulkAni - t8 < 5_000,
    // 1,5 sn kapanış penceresi + 2 ortam denemesi (300 ms, 600 ms) beklenmeden açılmadı
    shutdownWaited: openingAfterMs >= 1_500,
    ortamHatasi: envError,
    bulkAfterActive: d8.aktif?.sdk,
    bulkAfterBad: d8.kotu,
    notificationCount: notifications.length,
    paket: PAKET,
  };
} catch (err) {
  result = { hata: String(err), kayitlar: records };
} finally {
  team.stopAll();
}
for (const k of records) console.log(`LOG ${k}`);
console.log(`SONUC ${JSON.stringify(result)}`);
setTimeout(() => {
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {
    // açık exe kalmış olabilir
  }
  process.exit(0);
}, 1500);
