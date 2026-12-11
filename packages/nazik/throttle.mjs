// nazik: ağır işleri (render, encode) oyunu/ön plan işini kasmadan çalıştırır.
// - Süreç ağacı düşük öncelikte (BelowNormal; alt süreçler Windows'ta bunu devralır).
// - Çalışırken meşguliyet kontrolü: tam ekran uygulama, oyun süreci, başka süreçlerin
//   yüksek GPU kullanımı → iş sınırlı kapasiteyle sürer (mesgulKapasite, varsayılan %50:
//   affinity çekirdeklerin yarısı + Idle öncelik + Job Object CPU sert sınırı); meşguliyet
//   bitince tam kapasiteye döner. Yalnız kendi başlattığı ağaca dokunur.
// - mesgulKapasite 0: eski davranış — meşgulken başlamaz, çalışırken dondurur (suspend).
//   DİKKAT: dondurma Remotion'da delayRender zaman aşımıyla render'ı çökertebilir
//   (Chrome sekmesi donunca zamanlayıcılar aşılır); Remotion için kapasite modu kullanın.
// - CPU sıcaklığı: sicaklikEsik (90 °C) üstünde iş ağacı duraklatılır (test işi dondurulmaz, %25'e
//   sınırlanır: dondurulan vitest zaman aşımına düşer); sicaklikSakin (80 °C) altına inince sürer.
//   Dizüstü sunucu kararı. Sıcaklık okunamayan makinede kapalıdır.
// Ayar (isteğe bağlı): <kök>\veri\nazik.json ya da THROTTLE_CONFIG.
import { dataPlaceResolve } from "../shared/src/yerlesim.mjs";
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { constants, setPriority } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { heavyCommand, serverCommand, serverRejectionText } from "./heavy.mjs";
import { idleWatcher } from "./idle.mjs";
import { openLog } from "./output-log.mjs";
import { writeToHistory } from "./history.mjs";
import { renderProgress } from "./progress.mjs";
import {
  canSuspend,
  releasedEntries,
  liveQueue,
  toPause,
  updateEntry,
  entries,
  readEntry,
  poolOf,
  short,
  isUser,
  readableLabel,
  isPreempting,
  projectName,
  roleName,
  queueStatus,
  dequeue,
  enqueue,
  deadlineProtection,
  waitForSlot,
  isTest,
  currentSlots,
} from "./queue.mjs";
import { isFocusOn, readFocus, durationText } from "./focus.mjs";
import { salutation, dataPath } from "./root.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export const DEFAULTS = {
  // Bu süreçlerin toplam GPU (SM) yükü eşiği aşarsa meşgul.
  gpuEsik: 30,
  // Meşgulken kullanılacak CPU kapasitesi (%). 0 → dondur (eski davranış).
  mesgulKapasite: 50,
  // Aynı anda çalışabilen ağır iş (render) sayısı; fazlası sırada bekler (tek render: bellek/GPU yetmez).
  slot: 1,
  // GPU havuzu (Blender/Cycles render, ComfyUI, GPU testi) için ayrı slot: CPU işleriyle aynı anda koşar,
  // GPU işleri birbirini bekler (iki render aynı anda VRAM'e sığmaz).
  gpuSlot: 1,
  // Aynı anda koşabilen test işi (tam test, typecheck, teslim kontrolü) sayısı; slot'tan bağımsız sınır.
  testSlot: 1,
  // Kontrol aralığı ve sürdürmeden önce beklenen sakin süre.
  aralikSn: 10,
  sakinSn: 20,
  // Bu adla eşleşen süreçler her zaman oyun sayılır (küçük harf, .exe'siz).
  oyunlar: [
    "robloxplayerbeta",
    "cs2",
    "valorant-win64-shipping",
    "leagueoflegends",
    "fortniteclient-win64-shipping",
    "gta5",
    "minecraft.windows",
    "javaw",
  ],
  // Tam ekran / GPU hesabında yok sayılanlar (masaüstü kabuğu, Workspace penceresi, duvar kâğıdı).
  haric: [
    "explorer",
    "dwm",
    "electron",
    "shellexperiencehost",
    "searchhost",
    "startmenuexperiencehost",
    "lockapp",
    "wallpaper64",
    "wallpaper32",
    "textinputhost",
  ],
  // CPU sıcaklığı (°C): eşikte duraklat, sakin değerin altına inince sürdür; null → kapalı.
  sicaklikEsik: 90,
  sicaklikSakin: 80,
  // Sıcakken test işinin CPU kapasitesi (%): dondurmak yerine yavaşlatılır.
  sicakTestKapasite: 25,
};

/**
 * Sıcaklık kararı (saf fonksiyon): şimdi sıcak sayılır mı. Eşikte sıcak olur; sakin değerin altına
 * inene dek sıcak kalır (eşik çevresinde aç-kapa olmasın). Okunamayan değer (null) sıcak saymaz.
 * @param {number | null | undefined} c  °C
 * @param {boolean} wasHot  önceki karar
 * @param {{ sicaklikEsik?: number | null, sicaklikSakin?: number | null }} cfg
 */
export function isHot(c, wasHot, cfg) {
  const threshold = Number(cfg.sicaklikEsik);
  if (!cfg.sicaklikEsik || !Number.isFinite(threshold)) return false;
  if (typeof c !== "number" || !Number.isFinite(c)) return false;
  if (c >= threshold) return true;
  const s = cfg.sicaklikSakin;
  const calm =
    s !== null && s !== undefined && Number.isFinite(Number(s))
      ? Math.min(Number(s), threshold)
      : threshold;
  return wasHot && c > calm;
}

export function loadConfig(
  path = (process.env.THROTTLE_CONFIG ?? process.env.NAZIK_AYAR) || dataPath("nazik.json"),
) {
  if (!existsSync(path)) return { ...DEFAULTS };
  const user = JSON.parse(readFileSync(path, "utf8"));
  return {
    ...DEFAULTS,
    ...user,
    oyunlar: [...DEFAULTS.oyunlar, ...(user.oyunlar ?? [])].map((s) => s.toLowerCase()),
    haric: [...DEFAULTS.haric, ...(user.haric ?? [])].map((s) => s.toLowerCase()),
  };
}

// Oyun klasörlerindeki arka plan yardımcıları (oyun değil).
const HELPER =
  /crash|launcher|update|helper|service|client|overlay|bootstrap|installer|anticheat|vgc|vgtray/i;

const norm = (n) =>
  String(n ?? "")
    .toLowerCase()
    .replace(/\.exe$/, "");

/**
 * `nvidia-smi pmon -c 1 -s u` çıktısı → [{ pid, sm, name }]. Ölçülemeyen ("-") 0 sayılır.
 * @param {string} text
 */
export function parsePmon(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const f = line.trim().split(/\s+/);
    if (f.length < 5) continue;
    const pid = Number(f[1]);
    if (!Number.isFinite(pid)) continue;
    out.push({ pid, sm: Number(f[3]) || 0, name: f.slice(9).join(" ") || f.at(-1) });
  }
  return out;
}

/**
 * Meşguliyet kararı (saf fonksiyon). Meşgulse Türkçe neden, değilse null.
 * @param {{ fullscreen?: {pid:number,name:string}|null, d3dFullscreen?: boolean, games?: {pid:number,name:string}[] }} probe
 * @param {{ pid:number, sm:number, name:string }[] | null} gpu  pmon satırları (nvidia-smi yoksa null)
 * @param {Set<number>} own  kendi süreç ağacımız
 * @param {typeof DEFAULTS} cfg
 */
export function decide(probe, gpu, own, cfg) {
  const excluded = new Set(cfg.haric.map(norm));
  const game = new Set(cfg.oyunlar.map(norm));
  const smOf = new Map((gpu ?? []).map((g) => [g.pid, g.sm]));
  // Oyun klasöründeki süreç: launcher/servis değilse ve penceresi ya da GPU yükü varsa oyun.
  // PowerShell tek öğeli diziyi nesneye çevirebilir; diziye sar.
  const games = []
    .concat(probe.games ?? [])
    .filter(
      (g) =>
        !own.has(g.pid) &&
        !excluded.has(norm(g.name)) &&
        (game.has(norm(g.name)) || (!HELPER.test(g.name) && (g.win || smOf.get(g.pid) > 0))),
    );
  const fs = probe.fullscreen;
  if (fs && !own.has(fs.pid) && game.has(norm(fs.name)) && !games.some((x) => x.pid === fs.pid))
    games.push(fs);
  for (const g of gpu ?? []) {
    if (!own.has(g.pid) && game.has(norm(g.name)) && !games.some((x) => x.pid === g.pid))
      games.push(g);
  }
  if (games.length) return `oyun açık: ${games[0].name}`;
  if (fs && !own.has(fs.pid) && !excluded.has(norm(fs.name))) return `tam ekran: ${fs.name}`;
  if (probe.d3dFullscreen) return "tam ekran (Direct3D)";
  if (gpu) {
    const others = gpu.filter((g) => !own.has(g.pid) && !excluded.has(norm(g.name)));
    const sm = others.reduce((a, g) => a + g.sm, 0);
    if (sm >= cfg.gpuEsik) {
      const top = others.reduce((a, g) => (g.sm > a.sm ? g : a));
      return `GPU meşgul: %${sm} (${top.name})`;
    }
  }
  return null;
}

/** Uzun yaşayan PowerShell yardımcısı (throttle.ps1) ile konuşan istemci. */
export function createHelper() {
  // -UstPid: yardımcı nazik sürecini de yüksek QoS'a alır (EcoQoS: kapı ve ağaç taraması gecikiyordu)
  const ps = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      join(here, "throttle.ps1"),
      "-UstPid",
      String(process.pid),
    ],
    {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  const rl = createInterface({ input: ps.stdout });
  const waiting = [];
  let stderr = "";
  ps.stderr.on("data", (d) => (stderr += d));
  rl.on("line", (line) => {
    const w = waiting.shift();
    if (!w) return;
    try {
      const v = JSON.parse(line);
      if (v?.error) w.rej(new Error(`throttle.ps1: ${v.error}`));
      else w.res(v);
    } catch {
      w.rej(new Error(`throttle.ps1 anlaşılmayan yanıt: ${line}`));
    }
  });
  ps.on("exit", () => {
    for (const w of waiting.splice(0)) w.rej(new Error(`throttle.ps1 kapandı ${stderr.trim()}`));
  });
  const send = (cmd) =>
    new Promise((res, rej) => {
      waiting.push({ res, rej });
      ps.stdin.write(cmd + "\n");
    });
  return {
    probe: () => send("probe"),
    tree: async (pid) => (await send(`tree ${pid}`)).pids ?? [],
    suspend: (pids) => send(`suspend ${pids.join(",")}`),
    limit: (pct, pids) => send(`limit ${pct} ${pids.join(",")}`),
    unlimit: (pids) => send(`unlimit ${pids.join(",")}`),
    info: (pids) => send(`info ${pids.join(",")}`),
    /** Güç kısıtlaması: { pid: "yuksek" | "eco" | "varsayilan" } (test/durum için). */
    qos: async (pids) => (await send(`qos ${pids.join(",")}`)).qos ?? {},
    bagla: (pids) => send(`attach ${pids.join(",")}`),
    ata: async (pid) => [].concat((await send(`ancestry ${pid}`)).zincir ?? []),
    isler: async () => [].concat((await send("jobs")).isler ?? []),
    basla: async (pids) => (await send(`starttime ${pids.join(",")}`)).baslangic ?? {},
    kullanim: async (pids) => (await send(`usage ${pids.join(",")}`)).kullanim ?? {},
    resume: (pids) => send(`resume ${pids.join(",")}`),
    /** CPU sıcaklığı: { c: °C | null, kaynak } (LibreHardwareMonitor ya da ACPI termal bölge). */
    sicaklik: () => send("temperature"),
    /** Başlık göstergesi: CPU kullanımı ham sayacı { u, b } (Δu/Δb = %) ve sıcaklık { c, kaynak }. */
    olcum: () => send("measure"),
    close: () => {
      ps.stdin.end();
    },
  };
}

/** nvidia-smi ile süreç başına GPU yükü; yoksa/başarısızsa null. */
export function gpuProcesses() {
  return new Promise((res) => {
    execFile(
      "nvidia-smi",
      ["pmon", "-c", "1", "-s", "u"],
      { timeout: 8000, windowsHide: true },
      (err, out) => res(err ? null : parsePmon(out)),
    );
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => process.stderr.write(`nazik: ${m}\n`);

/** Kendi sürecimizi (ve sonradan açılan alt süreçleri) BelowNormal yapar. */
export function lowerOwnPriority() {
  try {
    setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // yetki yoksa normal öncelikte devam
  }
}

function quote(a) {
  return /[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a;
}

/**
 * Komutu başlatır. Windows'ta .cmd/.bat ve PATH'teki komutlar için kabuk; argümanlar tırnaklanır.
 * `onek`: Windows kabuğunda komuttan önce çalışan cmd parçası (baglamaKapisi).
 * `stdio` "pipe" verilirse stdout/stderr çağırana boru olarak gelir (çıktı günlüğü), stdin miras kalır.
 */
export function spawnCommand(
  cmd,
  args,
  spawnFn = spawn,
  env = process.env,
  prefix = "",
  stdio = "inherit",
) {
  const win = process.platform === "win32";
  return spawnFn(win ? prefix + [cmd, ...args].map(quote).join(" ") : cmd, win ? [] : args, {
    stdio: stdio === "pipe" ? ["inherit", "pipe", "pipe"] : "inherit",
    shell: win,
    windowsHide: true,
    env,
  });
}

/**
 * Bağlama kapısı (Windows): kök kabuk, nazik onu iş nesnesine bağlayana kadar alt süreç açmaz. Kabuk
 * önce `type` ile bu named pipe'ı okur; `ac()` pipe'ı kapatınca komut başlar. Kapı yokken cmd, bağlama
 * (~15 ms) bitmeden bash'i açabiliyordu; bash'in o arada açtığı süreçler iş nesnesi dışında kalıyor,
 * Git Bash'te ölü üstlü oldukları için ağaçta da görünmüyordu: CPU yakan `npx tsc | head` boşta
 * sayılıp slotu bırakıyor, nazik ölünce de kapanmıyordu (2026-12-03). Pipe açılamazsa ya da kabuk
 * bağlanamazsa `type` hata verip hemen geçer (eski davranış); `ac()` en geç `enUzunMs` sonra kendiliğinden.
 * @returns {Promise<{ prefix: string, open: () => void } | null>}
 */
export async function bindGate({ maxMs = 10_000 } = {}) {
  if (process.platform !== "win32") return null;
  const name = String.raw`\\.\pipe\nazik-kapi-` + `${process.pid}-${Date.now().toString(36)}`;
  let isOpen = false;
  const pending = new Set();
  const srv = createServer((s) => {
    s.on("error", () => {});
    if (isOpen) s.end();
    else pending.add(s);
  });
  try {
    await new Promise((res, rej) => {
      srv.once("error", rej);
      srv.listen(name, () => res(undefined));
    });
  } catch {
    return null;
  }
  srv.on("error", () => {});
  const open = () => {
    if (isOpen) return;
    isOpen = true;
    clearTimeout(time);
    for (const s of pending) s.end();
    srv.close();
  };
  const time = setTimeout(open, maxMs);
  time.unref();
  return { prefix: `type ${name} >nul 2>nul & `, open };
}

const exeName = (t) =>
  String(t ?? "")
    .replace(/^["']|["']$/g, "")
    .split(/[\\/]/)
    .pop()
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|ps1|mjs|cjs|js)$/, "");

/**
 * Komut bir test koşusu mu (dosya/filtre argümanlı olsa da): vitest, jest, mocha, pytest; npx/pnpm
 * exec/yarn ile ya da node <yol>/vitest.mjs olarak; npm/pnpm/yarn test. agirKomut tek dosyalık koşuyu
 * hafif sayar (sıra kapısı); ama `nazik calistir` içinde koşuyorsa türü yine "test"tir: sıcakta ve
 * öne almada dondurulmaz, kapasitesi düşürülür (dondurulan test zaman aşımıyla düşüyordu, 2026-12-02).
 * @param {string} cmd
 * @param {string[]} args
 */
export function isTestRun(cmd, args) {
  let t = [cmd, ...args].filter((a) => a && !String(a).startsWith("-"));
  const name = (i) => exeName(t[i]);
  if (name(0) === "node" && t[1]) t = t.slice(1);
  if (/^(npx|pnpx|bunx)$/.test(name(0))) t = t.slice(1);
  else if (/^(pnpm|yarn|bun)$/.test(name(0)) && /^(exec|dlx|x)$/.test(name(1))) t = t.slice(2);
  if (/^(vitest|jest|mocha|pytest)$/.test(name(0))) return true;
  if (/^python3?$|^py$/.test(name(0))) return args.includes("pytest");
  if (/^(npm|pnpm|yarn|bun)$/.test(name(0))) {
    if (name(1) === "test" || name(1) === "t") return true;
    return /^(run|run-script)$/.test(name(1)) && /^test(:|$)/.test(name(2));
  }
  return false;
}

/**
 * Sıra girişinin türü (saf): "test" (öne alır: tam test, typecheck/tip denetimi, calisma teslim),
 * "render" (öne alınınca askıya alınabilir: Blender, cad calistir, ffmpeg) ya da null. Remotion ve
 * ComfyUI render sayılmaz: dondurulan Chrome/sunucu zaman aşımıyla çöker.
 * @param {string} cmd
 * @param {string[]} args
 * @param {string} [label]
 */
export function jobType(cmd, args, label) {
  const line = [cmd, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ");
  if (/\b(?:calisma\s+teslim|work\s+land)\b/i.test(`${label ?? ""} ${line}`)) return "test";
  const k = heavyCommand(line);
  if (k.agir && k.reasons.some((n) => /test koşusu|tip denetimi|typecheck/i.test(n))) return "test";
  if (isTestRun(cmd, args)) return "test";
  if (/^cad\s+(?:calistir|run)\b/i.test(label ?? "")) return "render";
  const [a0, a1, a2] = [cmd, ...args.slice(0, 2)].map(exeName);
  if (a0 === "blender" || a0 === "ffmpeg") return "render";
  if (a0 === "cad" && a1 === "calistir") return "render";
  if (a0 === "node" && /[\\/]cad[\\/]cli\.mjs$/i.test(args[0] ?? "") && a2 === "calistir")
    return "render";
  return null;
}

/**
 * Sıcakken dondurulmayıp yavaşlatılan iş mi (saf): test türü ya da test-slot.mjs koşucusu. Günlük tam
 * test (`node scripts/test-slot.mjs`) türsüzdür (öne almasın diye); sıcakta bütün vitest ağacı
 * donduruluyor, gerçek zamanlı testler duvar saatiyle zaman aşımına düşüyordu (2026-12-08).
 * @param {string | null | undefined} type  jobType sonucu
 * @param {string} cmd
 * @param {string[]} args
 */
export function slowedWhenHot(type, cmd, args) {
  if (type === "test") return true;
  const t = [cmd, ...args].filter((a) => a && !String(a).startsWith("-"));
  return exeName(t[0]) === "node" && exeName(t[1]) === "test-slot";
}

/**
 * Sıra girişinin havuzu (saf): "gpu" (Blender/Cycles render: blender, cad calistir; ComfyUI) ya da
 * "cpu" (test, derleme, ffmpeg, Remotion, yük testi…). Test türü her zaman CPU'dur; GPU testi
 * `nazik calistir --gpu` ile işaretlenir.
 * @param {string} cmd
 * @param {string[]} args
 * @param {string} [label]
 * @param {string | null} [type]  isTuru sonucu
 */
export function jobPool(cmd, args, label, type = jobType(cmd, args, label)) {
  if (type === "test") return "cpu";
  if (/^cad\s+(?:calistir|run)\b/i.test(label ?? "")) return "gpu";
  const [a0, a1, a2] = [cmd, ...args.slice(0, 2)].map(exeName);
  if (a0 === "blender" || (a0 === "cad" && a1 === "calistir")) return "gpu";
  if (a0 === "node" && /[\\/]cad[\\/]cli\.mjs$/i.test(args[0] ?? "") && a2 === "calistir")
    return "gpu";
  const k = heavyCommand(commandLine(cmd, args));
  return k.agir && k.reasons.some((n) => /^(Blender|ComfyUI)$/.test(n)) ? "gpu" : "cpu";
}

/** Komut ve argümanları tek satıra (boşluklu argüman tırnaklı): kapanmayan komut denetimi için. */
const commandLine = (cmd, args) =>
  [cmd, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ");

/** Meşgulken kapasite yüzdesi: 1..99; 0 → dondurma kipi. */
export function capacity(cfg) {
  const n = Math.round(Number(cfg.mesgulKapasite));
  return Number.isFinite(n) && n > 0 ? Math.min(99, n) : 0;
}

/** Eşzamanlı iş sayısı: tam sayı ≥ 1 (geçersizse varsayılan). */
export function slotCount(cfg) {
  const n = Math.floor(Number(cfg?.slot));
  return Number.isFinite(n) && n >= 1 ? n : DEFAULTS.slot;
}

/** Havuz başına slot: { cpu: slot, gpu: gpuSlot, test: testSlot } (geçersizse varsayılan). */
export function poolSlots(cfg) {
  const number = (v, vars) => {
    const x = Math.floor(Number(v));
    return Number.isFinite(x) && x >= 1 ? x : vars;
  };
  return {
    cpu: slotCount(cfg),
    gpu: number(cfg?.gpuSlot, DEFAULTS.gpuSlot),
    test: number(cfg?.testSlot, DEFAULTS.testSlot),
  };
}

/**
 * Geçerli havuz slotları: `otoSlot: true` ise dinamik (queue.mjs currentSlots), değilse poolSlots.
 * @param {any} cfg
 * @param {string} [dir]  sıra klasörü
 * @param {boolean} [write]  dinamik durumu ilerlet (false: salt oku)
 */
export function configuredSlots(cfg, dir, write = true) {
  return cfg?.otoSlot === true ? currentSlots(cfg, { dir, write }) : poolSlots(cfg);
}

/**
 * Son an (ISO ya da Date.parse'ın okuduğu metin) → ISO; geçersizse undefined. `--son-an` ya da
 * THROTTLE_LAST_AT: render'ı başlatan bölüm teslim anını (ör. yayın günü 12:00) böyle iletir.
 */
export function readDeadline(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

/** Alt araçlar için: THROTTLE_CAPACITY (1..99) varsa sayıyı ölçekler (Remotion concurrency, Blender -t). */
export function olcekle(n, env = process.env) {
  const k = Number(env.THROTTLE_CAPACITY ?? env.NAZIK_KAPASITE);
  return Number.isFinite(k) && k > 0 && k < 100 ? Math.max(1, Math.round((n * k) / 100)) : n;
}

const ms = (s) => s * 1000;

/** (İsteğe bağlı) kullanıcı bosDk dakikadır boşta olana, sonra meşguliyet bitene kadar bekler. */
async function waitUntilFree(helper, check, cfg, idleMinutes, say, busyWait = true) {
  if (idleMinutes) {
    let said = false;
    for (;;) {
      const { idleMs } = await helper.probe();
      if (idleMs >= ms(idleMinutes * 60)) break;
      if (!said) say(`bilgisayar boşta değil; ${idleMinutes} dk hareketsizlik bekleniyor`);
      said = true;
      await sleep(ms(cfg.aralikSn));
    }
  }
  if (!busyWait) return; // kapasite kipi: meşgulken de sınırlı başlar
  let reason = await check();
  if (reason) {
    say(`bekliyor — ${reason}`);
    while ((reason = await check())) await sleep(ms(cfg.aralikSn));
    say("meşguliyet bitti, başlıyor");
  }
}

/**
 * Yalnız bekler: boşta/meşgul değil olunca döner (ör. günlük hat başlamadan önce).
 * @param {{ idleMinutes?: number, cfg?: typeof DEFAULTS, helper?: ReturnType<typeof createHelper>,
 *   gpu?: () => Promise<any>, log?: (m: string) => void }} [opts]
 */
export async function wait(opts = {}) {
  const cfg = opts.cfg ?? loadConfig();
  const helper = opts.helper ?? createHelper();
  const gpu = opts.gpu ?? gpuProcesses;
  const own = new Set([process.pid]);
  try {
    await waitUntilFree(
      helper,
      async () => decide(await helper.probe(), await gpu(), own, cfg),
      cfg,
      opts.idleMinutes,
      opts.log ?? log,
      capacity(cfg) === 0,
    );
  } finally {
    if (!opts.helper) helper.close();
  }
}

/**
 * Komutu nazikçe çalıştırır; çıkış kodunu döner.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ idleMinutes?: number, cfg?: typeof DEFAULTS, helper?: ReturnType<typeof createHelper>,
 *   gpu?: () => Promise<any>, spawnFn?: typeof spawn, log?: (m: string) => void }} [opts]
 */
export async function run(cmd, args, opts = {}) {
  const cfg = opts.cfg ?? loadConfig();
  const say = opts.log ?? log;
  // Kapanmayan komut (dev sunucusu, watch, Electron) slotu sonsuza dek tutar: sıraya hiç girmez.
  const server = opts.exits ? [] : serverCommand(commandLine(cmd, args));
  if (server.length) {
    say(serverRejectionText(server.map((x) => x.reason)));
    return 2;
  }
  const helper = opts.helper ?? createHelper();
  const gpu = opts.gpu ?? gpuProcesses;
  lowerOwnPriority();
  const own = new Set([process.pid]);
  const check = async () => decide(await helper.probe(), await gpu(), own, cfg);
  // Sıcakken test işi dondurulmaz, yavaşlatılır (dondurulan vitest zaman aşımına düşer).
  const testJob = slowedWhenHot(
    opts.tur !== undefined
      ? opts.tur
      : jobType(cmd, args, opts.etiket || (process.env.THROTTLE_LABEL ?? process.env.NAZIK_ETIKET)),
    cmd,
    args,
  );
  /** CPU sıcaklığını okur; ayar kapalıysa, yardımcı desteklemiyorsa ya da okunamazsa null. */
  const readTemperature = async () => {
    if (!cfg.sicaklikEsik || !helper.sicaklik) return null;
    try {
      const v = await helper.sicaklik();
      return typeof v?.c === "number" ? v.c : null;
    } catch {
      return null;
    }
  };
  const hotCap = Number(cfg.sicakTestKapasite) || DEFAULTS.sicakTestKapasite;

  const cap = capacity(cfg);
  /** sıra girişimiz (slot sahibinin alt süreciysek yok: iç içe nazik sıraya girmez) */
  let entry = null;
  /** süre geçmişi kaydı (slot alınınca dolar; iş kendi bitince yazılır) */
  let history = null;
  /** çıktı günlüğü (sıradaki işte; iç içe nazik ve günlüksüz çağrıda null) */
  let outputLog = null;

  try {
    // Slot: aynı anda en çok slotSayisi ağır iş. Sıradaki yerimiz slot içine girene kadar bekle.
    if (opts.queue !== false && !isUnderSlotOwner()) {
      const begin = helper.basla
        ? (await helper.basla([process.pid]))[String(process.pid)]
        : undefined;
      // THROTTLE_LABEL: sarmalayan araç (cad calistir) sırada kendi adıyla görünsün
      const label = opts.etiket || (process.env.THROTTLE_LABEL ?? process.env.NAZIK_ETIKET);
      const type = opts.tur !== undefined ? opts.tur : jobType(cmd, args, label);
      // GPU işi (Blender/Cycles) CPU işleriyle aynı slotu paylaşmaz; --gpu ile elle de işaretlenir
      const pool = opts.havuz ?? jobPool(cmd, args, label, type);
      const lastMoment = readDeadline(
        opts.sonAn ?? process.env.THROTTLE_LAST_AT ?? process.env.NAZIK_SON_AN,
      );
      const line = label || [cmd, ...args].join(" ");
      // Etiketliyse cmd etiketin kendisidir (geçmiş imzası); gerçek komut ayrıca tutulur (pencere).
      const fullCommand = label
        ? [cmd, ...args].join(" ").replace(/\s+/g, " ").trim().slice(0, 4000)
        : undefined;
      const cwd = opts.cwd ?? process.cwd();
      // Sahip: ekip terminali (WORKSPACE_ROLE) > çalışma klasörü > THROTTLE_SOURCE (ör. günlük tam test)
      // > ata zincirindeki Claude Code oturumunun adı ya da Workspace süreci.
      let role = roleName(process.env.WORKSPACE_ROLE ?? process.env.WORKSPACE_ROL, cwd);
      let source = opts.kaynak ?? process.env.THROTTLE_SOURCE ?? process.env.NAZIK_KAYNAK;
      if (!role && !source && !opts.kullanici && helper.ata && opts.findOwner !== false) {
        try {
          ({ rol: role, kaynak: source } = extractOwner(await helper.ata(process.pid)));
        } catch {
          // sahip bilinmiyor kalır
        }
      }
      const project = projectName(cwd);
      // Kullanıcının işi: teslim kontrolünün (1) de önünde, odak modunda da başlar
      const priority = opts.kullanici ? 2 : opts.oncelik;
      entry = enqueue(
        {
          pid: process.pid,
          baslangic: begin,
          cmd: line,
          ...(fullCommand ? { komut: fullCommand } : {}),
          etiket: label ? short(label) : readableLabel(line),
          ...(role ? { rol: role } : {}),
          ...(source ? { kaynak: source } : {}),
          ...(project ? { proje: project } : {}),
          ...(opts.kullanici ? { sahip: "kullanici" } : {}),
          ...(priority ? { oncelik: priority } : {}),
          ...(type ? { tur: type } : {}),
          ...(pool === "gpu" ? { havuz: pool } : {}),
          ...(opts.yalniz && pool !== "gpu" ? { yalniz: true } : {}),
          ...(lastMoment ? { sonAn: lastMoment } : {}),
          // test öne alınca bu işin ağacını kendimiz dondururuz (askıya alma yardımcısı varsa)
          ...(type === "render" && helper.suspend && helper.resume ? { askiya: true } : {}),
        },
        opts.queueDir,
      );
      await waitForSlot(entry, {
        isAlive: isAliveFn(helper),
        say,
        intervalMs: opts.queueIntervalMs ?? 2000,
        dir: opts.queueDir,
        // Ayar verilmediyse slot her yoklamada dosyadan okunur: beklerken yükselen sınır hemen geçerli.
        // otoSlot: true ise slot aktif çalışan sayısına göre dinamik (dynamic-slot.mjs).
        slot: opts.cfg
          ? configuredSlots(cfg, opts.queueDir)
          : () => configuredSlots(loadConfig(), opts.queueDir),
      });
      // Çıktı günlüğü: pencere seçili işin çıktısını buradan canlı okur (output-log.mjs).
      // Test sıra klasörü verdiyse günlük de yanına yazılır (gerçek veri\nazik-log'a değil).
      const logDir =
        opts.logDir ??
        (opts.queueDir ? dataPlaceResolve(dirname(opts.queueDir), "nazik-log") : undefined);
      outputLog =
        opts.outputLog === false ? null : openLog(process.pid, logDir ? { dir: logDir } : {});
      if (outputLog) updateEntry(entry, { log: outputLog.ad });
      history = {
        etiket: label ? short(label) : readableLabel(line),
        cmd: short(line),
        ...(fullCommand ? { komut: fullCommand } : {}),
        ...(type ? { tur: type } : {}),
        ...(pool === "gpu" ? { havuz: pool } : {}),
        ...(project ? { proje: project } : {}),
        ...(role ? { rol: role } : {}),
        ...(source ? { kaynak: source } : {}),
        ...(opts.kullanici ? { sahip: "kullanici" } : {}),
        ...(outputLog ? { log: outputLog.ad } : {}),
        basladi: Date.now(),
      };
    }
    await waitUntilFree(helper, check, cfg, opts.idleMinutes, say, cap === 0);
    // Başlarken meşgulse alt araçlar da eşzamanlılığını baştan düşürsün (THROTTLE_CAPACITY).
    let reason = cap ? await check() : null;
    const inheritedSlot = process.env.THROTTLE_SLOT ?? process.env.NAZIK_SLOT;
    const slotValue = inheritedSlot && !entry ? inheritedSlot : String(process.pid);
    const env = {
      ...process.env,
      // Eski adlar da yazılır: açık terminaller / eski sürüm kod hâlâ onları okuyabilir.
      THROTTLE_LABEL: undefined, // etiket yalnız bu sıra girişi için; alt süreçlere geçmez
      NAZIK_ETIKET: undefined,
      THROTTLE_LAST_AT: undefined, // son an da öyle
      NAZIK_SON_AN: undefined,
      THROTTLE_SOURCE: undefined, // kaynak da
      NAZIK_KAYNAK: undefined,
      // Boruya yazan araçlar renksiz kalmasın (terminaldeki kullanıcı işi renkli görünsün; günlük de ANSI taşır).
      ...(outputLog &&
      process.stdout.isTTY &&
      !process.env.NO_COLOR &&
      process.env.FORCE_COLOR === undefined
        ? { FORCE_COLOR: "1" }
        : {}),
      // alt süreçteki nazik slotu bizden devralır (sıraya girmez)
      THROTTLE_SLOT: slotValue,
      NAZIK_SLOT: slotValue,
      ...(reason ? { THROTTLE_CAPACITY: String(cap), NAZIK_KAPASITE: String(cap) } : {}),
    };
    // Başlatan süreç kapanırsa iş sahipsiz kalmasın; ustPid 0 → izleme yok.
    const watch =
      opts.parentPid !== undefined
        ? opts.parentPid
          ? [opts.parentPid]
          : []
        : await callers(helper, { session: !opts.independent });
    // Boşta izleme: slotu tutan iş CPU'suz ve çıktısız kalırsa slotu bırakır (idle.mjs). Sahip:
    // başlatan Claude Code oturumu; bağımsız işte izlenmez (ölünce iş kapanmaz), ölümü eşiği kısaltır.
    const idle = entry && helper.kullanim ? idleWatcher(cfg) : null;
    const owners =
      opts.owners ??
      (idle && opts.independent && opts.parentPid === undefined
        ? (await callers(helper, { session: true })).filter((p) => !watch.includes(p))
        : []);
    /** iş nesnesine bağlanmış PID'ler (yardımcı kapanınca Windows bunları kapatır) */
    const bound = new Set();
    /** Bağlar; bağlanamayanı (failed) bağlı saymaz, sonraki turda yeniden dener. */
    const bind = async (pids) => {
      if (!helper.bagla || !pids.length) return;
      const r = await helper.bagla(pids);
      const failed = new Set([].concat(r?.failed ?? []).map(Number));
      for (const p of pids) if (!failed.has(p)) bound.add(p);
    };
    // Kök bağlanmadan alt süreç açmasın (baglamaKapisi); sahte spawnFn'de kabuk yok.
    const gate = helper.bagla && !opts.spawnFn ? await bindGate() : null;
    const child = spawnCommand(
      cmd,
      args,
      opts.spawnFn,
      env,
      gate?.prefix,
      outputLog ? "pipe" : "inherit",
    );
    if (outputLog) {
      // Çıktı terminale aynen gider, günlüğe de yazılır.
      const copy = (target) => (d) => {
        target.write(d);
        outputLog.write(d);
      };
      child.stdout?.on("data", copy(process.stdout));
      child.stderr?.on("data", copy(process.stderr));
    }
    // Kök hemen bağlanır: bundan sonra doğan alt süreçler iş nesnesini devralır. Ağaç taraması (yavaş
    // sorgu) beklenirse nazik o arada ölünce iş sahipsiz kalıyordu.
    if (child.pid) await bind([child.pid]).catch(() => {});
    gate?.open();
    const exited = new Promise((res) =>
      child.on("exit", (code, sig) => res(code ?? (sig ? 1 : 0))),
    );
    let done = false;
    exited.then(() => (done = true));
    const onal =
      entry && canSuspend(entries(opts.queueDir).find((g) => g.dosya === entry) ?? {})
        ? preemptLoop({
            helper,
            entry,
            kok: child.pid,
            dir: opts.queueDir,
            // dinamik slot her yoklamada kayıtlı durumdan okunur (ilerletmeyi bekleyenler yapar)
            slot: () => configuredSlots(cfg, opts.queueDir, false),
            intervalMs: opts.preemptIntervalMs ?? 1000,
            bitti: () => done,
            exited,
            say,
          })
        : null;
    let paused = [];
    /** CPU sıcaklığı yüzünden duraklatılan (test işinde sınırlanan) PID'ler */
    let heatPaused = [];
    /** kapasite kipinde sınırlanmış PID'ler; null → tam kapasite */
    let limited = null;
    let calmSince = 0;
    let first = true;
    /** sıra girişine yazılmış bağlı PID listesi (değişince yazılır) */
    let boundWritten = "";
    let idleWritten;
    while (!done) {
      if (!first) await Promise.race([sleep(ms(cfg.aralikSn)), exited]);
      if (done) break;
      const tree = await helper.tree(child.pid);
      tree.forEach((p) => own.add(p));
      await bind(tree.filter((p) => !bound.has(p)));
      // Girişe yazılır: ağacın hangi süreçleri nazik ölünce kapanacak (durum ve testler buradan okur).
      const connected = tree.filter((p) => bound.has(p));
      if (entry && connected.join() !== boundWritten) {
        updateEntry(entry, { bagli: connected.length ? connected : undefined });
        boundWritten = connected.join();
      }
      const gone = watch.find((p) => !alive(p));
      if (gone) {
        say(`başlatan süreç (${gone}) kapandı — iş ağacı kapatılıyor`);
        killAll(tree);
        await Promise.race([exited, sleep(5000)]);
        return 1;
      }
      if (idle) {
        const ownerDead = owners.length > 0 && !owners.some(alive);
        const k = idle.measure(await helper.kullanim(tree), {
          duraklatildi:
            paused.length > 0 || heatPaused.length > 0 || Boolean(readEntry(entry)?.duraklatildi),
          ownerDead,
        });
        if (k.event === "birak") {
          updateEntry(entry, {
            birakti: new Date().toISOString(),
            bostaMs: k.bostaMs,
            ...(ownerDead ? { sahipOldu: true } : {}),
          });
          say(
            `slotu bıraktı — ${durationText(k.bostaMs)} CPU kullanmadı ve çıktı vermedi${ownerDead ? "; başlatan oturum kapanmış" : ""}. İş kapatılmadı, sıradaki iş başlayabilir; kapatmak için: nazik durdur ${process.pid}`,
          );
        } else if (k.event === "geriAl") {
          updateEntry(entry, { birakti: undefined, bostaMs: undefined, sahipOldu: undefined });
          say("yeniden etkin — slotu geri aldı");
        }
        const idleAt = k.idleSince ? new Date(k.idleSince).toISOString() : undefined;
        if (idleAt !== idleWritten) updateEntry(entry, { bostaBasi: idleAt });
        idleWritten = idleAt;
      }
      if (!first) reason = await check();
      first = false;
      // CPU sıcaklığı: eşikte duraklat (test işinde sınırla), sakinleşince eski hâline döndür.
      const c = await readTemperature();
      if (isHot(c, heatPaused.length > 0, cfg)) {
        const fresh = tree.filter((p) => !heatPaused.includes(p));
        if (fresh.length) {
          if (testJob) await helper.limit(hotCap, fresh);
          else await helper.suspend(fresh);
          if (!heatPaused.length) {
            const degree = Math.round(/** @type {number} */ (c));
            say(
              testJob
                ? `CPU sıcak (${degree} °C) — test %${hotCap} kapasiteye indirildi`
                : `duraklatıldı — CPU sıcak (${degree} °C); ${cfg.sicaklikSakin} °C altına inince sürer`,
            );
            if (entry) updateEntry(entry, { sicak: `${degree} °C` });
          }
          heatPaused = [...heatPaused, ...fresh];
        }
        continue;
      }
      if (heatPaused.length) {
        if (testJob) {
          await helper.unlimit(heatPaused);
          limited = null; // meşgulse aşağıdaki kapasite kipi yeniden sınırlar
        } else await helper.resume(heatPaused);
        say(
          `sürdürüldü — CPU soğudu${c === null ? " (sıcaklık okunamadı)" : ` (${Math.round(c)} °C)`}`,
        );
        heatPaused = [];
        if (entry) updateEntry(entry, { sicak: undefined });
      }
      if (cap) {
        if (reason) {
          calmSince = 0;
          // yeni doğan alt süreçler de (affinity/iş nesnesi çoğunlukla devralınır; yine de uygula)
          const fresh = tree.filter((p) => !limited?.has(p));
          if (fresh.length) await helper.limit(cap, fresh);
          if (!limited) say(`sınırlandı — %${cap} kapasite — ${reason}`);
          limited = new Set([...(limited ?? []), ...tree]);
        } else if (limited) {
          calmSince ||= Date.now();
          if (Date.now() - calmSince >= ms(cfg.sakinSn)) {
            await helper.unlimit(tree);
            say("tam kapasite");
            limited = null;
          }
        }
        continue;
      }
      // Dondurma kipi (mesgulKapasite 0). Remotion'da delayRender zaman aşımı riski var.
      if (reason && !paused.length) {
        paused = tree;
        await helper.suspend(paused);
        say(`duraklatıldı — ${reason}`);
        calmSince = 0;
      } else if (reason) {
        calmSince = 0;
      } else if (paused.length) {
        calmSince ||= Date.now();
        if (Date.now() - calmSince >= ms(cfg.sakinSn)) {
          // Duraklarken açılmış yeni alt süreç olmaz (ağaç donmuş); aynı listeyi sürdür.
          await helper.resume(paused);
          say("sürdürüldü");
          paused = [];
        }
      }
    }
    const code = await exited;
    // Boruda kalan son çıktı 'exit'ten sonra gelir: akışlar kapanana dek (en çok 2 sn; çıktıyı
    // tutan torun süreç varsa beklenmez) bekle, yoksa son satırlar terminale ve günlüğe düşmez.
    if (outputLog && child.stdout)
      await Promise.race([new Promise((r) => child.once("close", r)), sleep(2000)]);
    await onal;
    if (history) {
      const { basladi: started, ...k } = history;
      writeToHistory({
        ...k,
        sureMs: Date.now() - started,
        kod: code,
        bitti: new Date().toISOString(),
      });
    }
    return code;
  } finally {
    outputLog?.close();
    if (entry) dequeue(entry);
    if (!opts.helper) helper.close();
  }
}

/**
 * Öne alma (render sahibi tarafı): sıra klasörünü `aralikMs`'de bir okur; test girişi bu render'ın
 * slotunu istiyorsa (duraklatilacaklar) iş ağacını askıya alır (NtSuspendProcess; Blender/ffmpeg alt
 * süreçleri dahil) ve girişine `duraklatildi` yazar; istek kalkınca (test bitti ya da sahibi öldü)
 * aynı süreçleri sürdürür. Askıya alınamazsa girişe `askiyaHata` yazar: test eski davranışla bekler.
 * Askı sayacı süreç başınadır; meşguliyet dondurmasıyla (mesgulKapasite 0) iç içe güvenle çalışır.
 */
async function preemptLoop({
  helper,
  entry,
  kok: root,
  dir,
  slot,
  intervalMs,
  bitti: done,
  exited,
  say,
}) {
  const isAlive = isAliveFn(helper);
  /** askıya aldığımız PID'ler (null: çalışıyor) */
  let pausedPids = null;
  let pausedAt = 0;
  let reason = "";
  /** sürdürme mesajı (duraklatma nedenine göre) */
  let resumeMessage = "";
  const readQueueEntries = async () => {
    const out = [];
    for (const g of entries(dir)) {
      // öne alanda PID yeniden kullanımına da bak: ölmüş testin numarası render'ı askıda tutmasın
      if (isPreempting(g) ? await isAlive(g) : alive(g.pid)) out.push(g);
    }
    return out;
  };
  /** bu render'ın havuzu: yalnız aynı havuzdaki test duraklatır (kullanıcının işi ve odak her havuzda) */
  const myPool = poolOf(readEntry(entry));
  const resume = async (message) => {
    const g = readEntry(entry);
    // son an payı için testlerin duraklattığı süre birikir
    const testPauseMs =
      g?.durakTuru === "test" ? (g.testDurakMs ?? 0) + (Date.now() - pausedAt) : g?.testDurakMs;
    updateEntry(entry, {
      duraklatildi: undefined,
      duraklatan: undefined,
      durakTuru: undefined,
      ...(testPauseMs ? { testDurakMs: testPauseMs } : {}),
    });
    await helper.resume(pausedPids);
    say(`${message} (${Math.round((Date.now() - pausedAt) / 1000)} sn duraklatıldı)`);
    pausedPids = null;
  };
  try {
    while (!done()) {
      await Promise.race([sleep(intervalMs), exited]);
      if (done()) break;
      const queue = await readQueueEntries();
      const focus = isFocusOn();
      const need = toPause(queue, typeof slot === "function" ? slot() : slot, focus).has(entry);
      if (need && !pausedPids) {
        const user = queue.find(isUser);
        const test = queue.find((g) => isTest(g) && poolOf(g) === myPool);
        const type = focus ? "odak" : user ? "kullanici" : "test";
        let pauseMessage;
        if (focus) {
          reason = `odak modu: ${salutation()} test ediyor`;
          pauseMessage = `duraklatıldı — odak modu açık (${salutation()} test ediyor); kapanınca kaldığı yerden sürer`;
          resumeMessage = "sürdürüldü — odak modu kapandı";
        } else if (user) {
          reason = `${salutation("in")} işi: ${short(user.cmd)} (PID ${user.pid})`;
          pauseMessage = `duraklatıldı — ${reason}; bitince kaldığı yerden sürer`;
          resumeMessage = `sürdürüldü — ${salutation("in")} işi bitti: ${short(user.cmd)} (PID ${user.pid})`;
        } else {
          reason = test ? `${short(test.cmd)} (PID ${test.pid})` : "öncelikli iş";
          pauseMessage = `duraklatıldı — öncelikli test: ${reason}; bitince kaldığı yerden sürer`;
          resumeMessage = `sürdürüldü — öncelikli test bitti: ${reason}`;
        }
        const suspended = new Set();
        let error = null;
        // askıya alırken doğan alt süreç kaçmasın: ağaç değişmeyene kadar (en çok 3 tur)
        for (let i = 0; i < 3; i++) {
          const fresh = (await helper.tree(root)).filter((p) => !suspended.has(p));
          if (!fresh.length) break;
          const r = await helper.suspend(fresh);
          const failed = new Set([].concat(r?.failed ?? []).map(Number));
          for (const p of fresh) if (!failed.has(p)) suspended.add(p);
          if (failed.has(root) || !suspended.size) {
            error = `PID ${[...failed].join(", ")} askıya alınamadı`;
            break;
          }
        }
        if (error || done()) {
          if (suspended.size) await helper.resume([...suspended]);
          if (!error) break;
          updateEntry(entry, { askiyaHata: error });
          say(`öne alma: render askıya alınamadı (${error}) — test eskisi gibi sırada bekler`);
          return;
        }
        pausedPids = [...suspended];
        pausedAt = Date.now();
        updateEntry(entry, {
          duraklatildi: new Date().toISOString(),
          duraklatan: reason,
          durakTuru: type,
        });
        say(pauseMessage);
      } else if (!need && pausedPids) {
        const g = readEntry(entry);
        const preserved = g?.durakTuru === "test" && !focus && deadlineProtection(g);
        await resume(
          preserved
            ? `sürdürüldü — son ana az kaldı (${g.sonAn}); test duraklatma payı doldu, test beklemeden sırasını bekler`
            : resumeMessage,
        );
      }
    }
  } finally {
    // döngü askıdayken biterse (hata) iş ağacını askıda bırakma
    if (pausedPids) await resume("sürdürüldü").catch(() => {});
  }
}

/** THROTTLE_SLOT: slotu tutan nazik'in PID'i (yaşıyorsa biz onun ağacındayız → sıraya girmeyiz). */
export function isUnderSlotOwner(env = process.env) {
  const p = Number(env.THROTTLE_SLOT ?? env.NAZIK_SLOT);
  return Number.isInteger(p) && p > 0 && p !== process.pid && alive(p);
}

/** Sıra girişi yaşıyor mu: PID var ve (biliniyorsa) başlangıç zamanı aynı (PID başkasına geçmemiş). */
function isAliveFn(helper) {
  return async (g) => {
    if (!alive(g.pid)) return false;
    if (!g.baslangic || !helper.basla) return true;
    const b = (await helper.basla([g.pid]))[String(g.pid)];
    return b !== undefined && Math.abs(b - g.baslangic) < 2000;
  };
}

/** Süreç yaşıyor mu (yetki hatası = yaşıyor). */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** Verilen PID'leri kapatır (yapraktan köke; zaten kapanmış olanı atlar). */
function killAll(pids, kill = (p) => process.kill(p)) {
  const closed = [];
  for (const p of [...pids].reverse()) {
    try {
      kill(p);
      closed.push(p);
    } catch {
      // zaten kapanmış
    }
  }
  return closed;
}

// Eski ve yeni ad (throttle sarmalayıcısı da nazik\cli.mjs'i çalıştırır; alt komut run olabilir).
const THROTTLE_CMD = /nazik[\\/].*cli\.mjs"?\s+(?:calistir|run)\b/i;

/**
 * İzlenecek başlatanlar: üst süreç; üst süreç nazik'i çağıran sarmalayıcıysa (nazik.cmd, kabuk
 * satırında "nazik") onun üstü de. Ayrıca (oturum: true) zincirdeki en yakın Claude Code oturumu:
 * terminal kapanınca ya da yenilenince arka plan kabuğu yaşasa da iş sahipsiz kalmaz (2026-10-29:
 * başlatanı ölmüş yük testi %53 CPU'da kaldı). Daha yukarısı izlenmez: og gibi bilerek bağımsız
 * başlatılan işlerin çoktan kapanmış atası işi öldürmesin. `--bagimsiz` oturumu izlemez.
 */
async function callers(helper, { session = true } = {}) {
  if (!helper.ata) return [];
  try {
    const chain = await helper.ata(process.pid);
    return toWatch(chain, session ? await starts(helper, chain) : null);
  } catch {
    return [process.ppid];
  }
}

async function starts(helper, chain) {
  if (!helper.basla) return null;
  try {
    return await helper.basla(chain.slice(0, 16).map((z) => z.pid));
  } catch {
    return null;
  }
}

/** Komut satırının çalıştırılabilir dosyası (ilk sözcük; tırnaklıysa tırnak içi). */
const exeOf = (cmd) => /^\s*"([^"]*)"/.exec(cmd)?.[1] ?? /^\s*(\S*)/.exec(cmd)?.[1] ?? "";
const isClaude = (cmd) => {
  const exe = exeOf(cmd ?? "");
  // claude.exe (yerel kurulum, Agent SDK) ya da node …/@anthropic-ai/claude-code/cli.js
  if (/(^|[\\/])claude(\.exe)?$/i.test(exe)) return true;
  return /(^|[\\/])node(\.exe)?$/i.test(exe) && /@anthropic-ai[\\/]claude-code[\\/]/i.test(cmd);
};

/**
 * İşin sahibi ata zincirinden (saf): en yakın Claude Code atasının `--name <rol>`'ü; Workspace'in
 * kendi süreci (koordinatör, terminal sunucusu) atadaysa `kaynak: "sistem"`. Bulunamazsa {}.
 * WORKSPACE_ROLE yazılmamış terminallerde (eski oturum, koordinatörün başlattığı iş) "başlatanı
 * bilinmiyor" yazmasın diye (2026-12-03).
 * @param {{ pid: number, cmd?: string }[]} chain  [kendimiz, üst, …]
 * @returns {{ rol?: string, kaynak?: string }}
 */
export function extractOwner(chain) {
  for (const z of chain.slice(1, 24)) {
    const cmd = z.cmd ?? "";
    if (isClaude(cmd)) {
      const name = /\s--name\s+(?:"([^"]+)"|(\S+))/.exec(cmd);
      const role = name?.[1] ?? name?.[2];
      return role ? { rol: role } : {};
    }
    if (/apps[\\/]coordinator[\\/]src[\\/](?:index|terminals|terminaller)\.ts\b/i.test(cmd))
      return { kaynak: "sistem" };
  }
  return {};
}

/**
 * Ata zincirinden izlenecek PID'ler (saf). `bas` (pid → başlangıç ms) verilirse en yakın Claude Code
 * atası da eklenir; yalnız başlangıcı zincirde altındakinden önceyse (PID yeniden kullanımı: ölmüş
 * atanın numarasını alan yeni süreç sayılmaz).
 * @param {{ pid: number, cmd?: string }[]} chain  [kendimiz, üst, üstün üstü, …]
 * @param {Record<string, number> | null} start
 */
export function toWatch(chain, start) {
  const out = [];
  for (const z of chain.slice(1, 5)) {
    out.push(z.pid);
    if (!/nazik/i.test(z.cmd ?? "")) break;
  }
  if (!start) return out;
  for (let i = 1; i < Math.min(chain.length, 16); i++) {
    const t = start[String(chain[i].pid)];
    const sub = start[String(chain[i - 1].pid)];
    if (t === undefined || sub === undefined || t > sub + 1000) break; // zincir koptu
    if (isClaude(chain[i].cmd)) {
      if (!out.includes(chain[i].pid)) out.push(chain[i].pid);
      break;
    }
  }
  return out;
}

/**
 * `nazik durdur <pid>`: pid kendisi ya da atalarından biri `nazik calistir` olmalı; o nazik süreci
 * ve tüm ağacı kapanır. Başka süreçlere dokunmaz (nazik işi değilse hata). Çağıranın kendi atası
 * olan nazik sayılmaz: `nazik calistir -- npm test` içinden durdurulan süreç o dış işin ağacındadır,
 * onu bulmak çağıranın kendi ağacını (test işçilerini) kapatıyordu (2026-10-30).
 * @param {number} pid
 * @param {{ helper?: ReturnType<typeof createHelper>, kill?: (pid: number) => void,
 *   selfPid?: number }} [opts]  selfPid: çağıranın PID'i (varsayılan process.pid)
 */
export async function stop(pid, { helper, kill, selfPid = process.pid } = {}) {
  const h = helper ?? createHelper();
  try {
    const myAncestors = new Set((await h.ata(selfPid)).map((z) => z.pid));
    const throttle = (await h.ata(pid)).find(
      (z) => THROTTLE_CMD.test(z.cmd ?? "") && !myAncestors.has(z.pid),
    );
    if (!throttle)
      throw new Error(`${pid} bir nazik işi değil (ne kendisi ne üstü 'nazik calistir')`);
    const tree = await h.tree(throttle.pid);
    return { nazik: throttle.pid, closed: killAll(tree, kill) };
  } finally {
    if (!helper) h.close();
  }
}

/**
 * Render sırası ve çalışan nazik işleri: { sira: [{ sira, durum: "calisiyor"|"sirada", pid, cmd, sirayaGiris }],
 * siraDisi: sırada olmayan nazik süreçleri (eski sürümle başlamış ya da iç içe) }.
 */
/** Çalışan render işinin kare ilerlemesi ({ ilerleme } ya da {}). */
function progressField(g) {
  if (!g.calisiyor) return {};
  const i = renderProgress(g);
  return i ? { ilerleme: i } : {};
}

export async function tasks({ helper, dir, cfg = loadConfig() } = {}) {
  const h = helper ?? createHelper();
  try {
    const live = await liveQueue(isAliveFn(h), dir);
    const slots = configuredSlots(cfg, dir);
    const slot = slots.cpu;
    const queue = queueStatus(live, slots).map((g, i) => ({
      queue: i + 1,
      durum: g.calisiyor ? (g.duraklatildi ? "duraklatildi" : "calisiyor") : "sirada",
      ...(g.duraklatildi ? { duraklatan: g.duraklatan } : {}),
      havuz: poolOf(g),
      ...(g.yer ? { yer: g.yer } : {}),
      pid: g.pid,
      cmd: short(g.cmd),
      etiket: g.etiket || readableLabel(g.cmd),
      ...(g.sonAn ? { sonAn: g.sonAn } : {}),
      ...(g.rol ? { rol: g.rol } : {}),
      ...(g.proje ? { proje: g.proje } : {}),
      ...(g.sahip ? { sahip: g.sahip } : {}),
      sirayaGiris: g.sirayaGiris,
      ...(g.basladi ? { basladi: g.basladi } : {}),
      ...(g.oncelik ? { oncelik: g.oncelik } : {}),
      ...progressField(g),
    }));
    const released = releasedEntries(live).map((g) => ({
      pid: g.pid,
      cmd: short(g.cmd),
      etiket: g.etiket || readableLabel(g.cmd),
      ...(g.rol ? { rol: g.rol } : {}),
      ...(g.proje ? { proje: g.proje } : {}),
      birakti: g.birakti,
      ...(g.sahipOldu ? { sahipOldu: true } : {}),
    }));
    const pids = new Set([...queue, ...released].map((s) => s.pid));
    const outsideQueue = (await h.isler()).filter((j) => !pids.has(j.pid));
    return {
      queue,
      birakilan: released,
      outsideQueue,
      slot,
      gpuSlot: slots.gpu,
      testSlot: slots.test,
      ...("oto" in slots && slots.oto ? { oto: slots.oto } : {}),
      odak: readFocus(),
    };
  } finally {
    if (!helper) h.close();
  }
}

/** Anlık durum: meşgulse neden, değilse null; boşta süresi, slot sayısı ve çalışan işlerle. */
export async function status({ cfg = loadConfig(), helper, dir, gpu: gpuFn = gpuProcesses } = {}) {
  const h = helper ?? createHelper();
  try {
    const probe = await h.probe();
    const gpu = await gpuFn();
    const live = await liveQueue(isAliveFn(h), dir);
    const slots = configuredSlots(cfg, dir);
    const queue = queueStatus(live, slots);
    return {
      slot: slots.cpu,
      gpuSlot: slots.gpu,
      testSlot: slots.test,
      ...("oto" in slots && slots.oto ? { oto: slots.oto } : {}),
      runningJobs: queue
        .filter((g) => g.calisiyor)
        .map((g) => ({
          pid: g.pid,
          cmd: short(g.cmd),
          duraklatildi: Boolean(g.duraklatildi),
          havuz: poolOf(g),
          ...(g.sicak ? { sicak: g.sicak } : {}),
        })),
      pending: queue.filter((g) => !g.calisiyor).length,
      reason: decide(probe, gpu, new Set([process.pid]), cfg),
      idleSeconds: Math.round(probe.idleMs / 1000),
      gpu: gpu !== null,
      capacity: capacity(cfg),
      // CPU sıcaklığı ve koruma eşiği (okunamıyorsa c: null → koruma kapalı)
      heat: {
        ...((h.sicaklik ? await h.sicaklik().catch(() => null) : null) ?? {
          c: null,
          kaynak: null,
        }),
        esik: cfg.sicaklikEsik ?? null,
        calm: cfg.sicaklikSakin ?? null,
      },
    };
  } finally {
    if (!helper) h.close();
  }
}
