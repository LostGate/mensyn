// ekip: ekibin ve sistemin anlık durumu (koordinatör için; farkındalık döngüsünün yazdığı dosyadan).
// Kullanım:
//   ekip durum [--json]   (sonunda iş gidişatı: aşama, kalan süre, kapatınca ne olur)
//   ekip sifirla <rol|hepsi> [--json]
//   ekip kapanis [--bekle <sn>] [--json]
// Her üye: çalışıyor / onay bekliyor / boşta / kapalı, son etkinlik, elindeki iş, son commit;
// ayrıca açık uyarılar, son canlı güncelleme sonucu ve son olaylar; ekip terminallerinin Claude Code
// sürümü ve son otomatik güncelleme kontrolü; en sonda ağır iş sırası
// (nazik: çalışan iş, sahibi, projesi, süresi; sıradakiler; odak modu). Kullanım limitinde bekleyen
// oturumlar ve sıfırlanma saatleri üyelerin hemen altında (limit-devam.ts).
// sifirla: üyenin Claude Code oturumu yeni oturumla açılır (bağlam sıfırlanır; pencere bağlı kalır,
// arayüzdeki "yeni oturum" ile aynı yol). Çalışan ya da elinde iş olan üyeden önce devir notu istenir,
// not yazılıp üye boşa düşünce komut yeniden çalıştırılır; commit'lenmemiş değişiklik varsa reddedilir.
import { dataPlaceResolve, stateFile } from "@workspace/shared/yerlesim";
import { commandArgv } from "@workspace/shared/komut-adlari";
import { LIMIT_FILE, limitText, readLimit } from "../team/limit-resume";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import WebSocket from "ws";
import { terminalRoleList } from "@workspace/shared";
import { heavyTaskStatus, heavyTaskText } from "../team/heavy-job-status";
import { progressText, readProgress } from "../team/progress-text";
import {
  readStatus as claudeSurumDurumu,
  versionFolder,
  versionText,
} from "../team/claude-version";
import { readStatus, awarenessPath, type StatusView } from "../team/awareness-run";
import {
  SHUTDOWN_WAIT_MS,
  SHUTDOWN_PROGRESS_FILE,
  SHUTDOWN_CANCEL_FILE,
  ShutdownError,
  shutdownNotificationText,
  shutdownText,
  shutDown,
  type ShutdownStage,
  type ShutdownOutput,
  type ShutdownProgress,
  type ShutdownResult,
} from "../team/shutdown-command";
import { processAlive } from "../team/throttle-queue";
import {
  chatMessages,
  getTeamActivity,
  openDatabase,
  type TeamDelivered,
  type TeamOpenTask,
  type TeamWaiting,
} from "@workspace/db";
import { answerBody } from "../team/worker-question";
import { isHandoverNoteWritten, dirtyWorks, roleWorks } from "../team/dirty-worktree";
import { MARK_FILE, writeAtomic, readJson, serverIdentity } from "../shutdown";
import { SHUTDOWN_PROGRESS_KEYS, type KeyTable } from "@workspace/shared";

/** kapanis-iptal.json: arayüzün Vazgeç düğmesi yazar; `zaman` ya da `time`. */
const CANCEL_KEYS: KeyTable = { zaman: "time" };
import { TOKEN_TITLE, readInfo } from "../team/terminal-server";

export { dirtyWorks as kirliCalismalar };
import { loadEnv } from "../env";

const HELP =
  "team status [--json]\nteam reset <role|all> [--json]\nteam shutdown [--wait <s>] [--json]\n" +
  "team answer <role> <option no | text | submit | skip>";
const STATUS: Record<StatusView["uyeler"][number]["durum"], string> = {
  calisiyor: "working",
  onay: "AWAITING APPROVAL",
  cevap: "AWAITING ANSWER (asked in plain text)",
  waiting: "waiting (turn ended, work not finished; not idle)",
  bosta: "idle",
  kapali: "closed",
};

/** Rolün worktree'lerindeki (eski uzman adlı klasörler dahil) en yeni commit: dal, sha, konu, ne zaman. */
export function sonCommit(root: string, role: string): string | null {
  const paths = roleWorks(root, role);
  let en: { t: number; metin: string } | null = null;
  for (const path of paths) {
    const name = basename(path);
    try {
      const out = execFileSync("git", ["log", "-1", "--format=%ct%x09%h%x09%s%x09%cr", "HEAD"], {
        cwd: path,
        windowsHide: true,
        timeout: 5_000,
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim();
      const branch = execFileSync("git", ["branch", "--show-current"], {
        cwd: path,
        windowsHide: true,
        timeout: 5_000,
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim();
      const [t, h, s, cr] = out.split("\t");
      const n = Number(t);
      if (!en || n > en.t) en = { t: n, metin: `${branch || name} ${h} ${s} (${cr})` };
    } catch {
      // git deposu değil
    }
  }
  return en?.metin ?? null;
}

const hour = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "—";

/** Bekleme satırı: "heavy job running: test · vitest · 4 min" (saf). */
export function waitingText(w: TeamWaiting, now = Date.now()): string {
  const head = Date.parse(w.since);
  const minutes = Number.isFinite(head) ? Math.max(0, Math.round((now - head) / 60_000)) : null;
  const what =
    w.kind === "heavy"
      ? w.queued
        ? "heavy job queued"
        : "heavy job running"
      : w.kind === "background"
        ? w.job === "helper"
          ? "subagents running"
          : "background job running"
        : w.task === "question"
          ? "asked the coordinator a question"
          : "open task not yet submitted";
  const job = w.kind !== "task" && w.job !== "other" && w.job !== "helper" ? w.job : "";
  const body = [job, w.detail].filter(Boolean).join(" · ");
  return `${what}${body ? `: ${body}` : ""}${minutes !== null ? ` · ${minutes} min` : ""}`;
}

/** Boştaki üyenin açık görev ibaresi: "open task #244 not started (0/5), not submitted" (saf). */
export function openTaskText(o: TeamOpenTask): string {
  const steps = o.total ? ` (${o.done ?? 0}/${o.total})` : "";
  return `open task #${o.no} ${o.started ? "stalled" : "not started"}${steps}, not submitted`;
}

/** Boştaki üyenin teslim ibaresi: "delivered #12, awaiting review" (saf). */
export function deliveredText(d: TeamDelivered): string {
  return `delivered #${d.no}, ${d.card ? "approval card open, awaiting approval" : "awaiting review"}`;
}

export function statusText(d: StatusView, commit: (role: string) => string | null): string {
  const lines: string[] = [];
  const age = Math.round((Date.now() - Date.parse(d.guncellendi)) / 1000);
  lines.push(
    `Team status (${hour(d.guncellendi)}, ${age} s ago)${d.bagli ? "" : " · NOT CONNECTED TO THE TERMINAL SERVER"}`,
  );
  for (const u of d.uyeler) {
    lines.push(
      `- ${u.label} (@${u.id}): ${STATUS[u.durum]}${u.delivered ? ` · ${deliveredText(u.delivered)}` : ""}${u.openTask ? ` · ${openTaskText(u.openTask)}` : ""}${u.eylem ? ` · ${u.eylem}` : ""} · last activity ${hour(u.sonEtkinlik)}`,
    );
    if (u.waiting) lines.push(`    waiting: ${waitingText(u.waiting)}`);
    for (const i of u.isler)
      lines.push(
        `    task: ${i.ozet || "(no summary)"} · ${i.proje ?? "general"} · ${hour(i.verildi)}`,
      );
    const c = commit(u.id);
    if (c) lines.push(`    last commit: ${c}`);
  }
  lines.push(
    d.uyarilar.length ? `Warnings:\n${d.uyarilar.map((x) => `- ${x}`).join("\n")}` : "No warnings.",
  );
  const g = d.sonGuncelleme as StatusView["sonGuncelleme"] | null;
  lines.push(
    g
      ? `Last live update: ${g.status} · ${hour(g.time)}${g.message ? ` · ${g.message}` : ""}`
      : "Last live update: no record",
  );
  if (d.sonOlaylar.length)
    lines.push(
      `Recent events:\n${d.sonOlaylar
        .slice(-10)
        .map((o) => `- ${hour(o.zaman)} ${o.metin}`)
        .join("\n")}`,
    );
  return lines.join("\n");
}

type Member = StatusView["uyeler"][number];

export type ResetDecision =
  { tur: "sifirla" } | { tur: "devir"; neden: string } | { tur: "reddet"; neden: string };

/** Devir isteğinden sonra bu süre dolmadan devir tamam sayılmaz (iletinin yankısı son etkinliği tazeler). */
export const HANDOVER_MIN_MS = 8_000;

/**
 * Saf karar. `handoverRequested`: bu üyeden en son devir notu istenen zaman (yoksa null).
 * Çalışan ya da elinde iş olan üye: önce devir notu; not istendikten sonra turu bitmişse sıfırlanır.
 * Açık görevi süren üye ("waiting", kind "task") turunu bitirmiş sayılır: görev teslim edilmeden
 * durumu hiç boşa düşmez, devirden sonra son etkinliği yeniyse sıfırlanır (2026-12-07).
 */
export function resetDecision(
  u: Member,
  o: { kirli: string[]; handoverRequested: string | null; now?: number },
): ResetDecision {
  if (u.durum === "kapali") return { tur: "reddet", neden: "terminal closed" };
  // Ağır/arka plan işi süren üye sıfırlanmaz: oturum kapanınca işi de kapanır.
  if (u.durum === "waiting" && u.waiting && u.waiting.kind !== "task")
    return {
      tur: "reddet",
      neden: `its job is still running (${waitingText(u.waiting)}); run again once it finishes`,
    };
  // Cevap bekleyen üye de sıfırlanmaz: soru kaybolur. Açık görevi bekleyen üyeden devir notu istenir.
  const busy =
    u.durum === "calisiyor" || u.durum === "onay" || u.durum === "cevap" || u.durum === "waiting";
  const turnEnded = !busy || (u.durum === "waiting" && u.waiting?.kind === "task");
  const requestedAt = o.handoverRequested === null ? NaN : Date.parse(o.handoverRequested);
  const handoverDone =
    o.handoverRequested !== null &&
    turnEnded &&
    (u.sonEtkinlik ?? "") > o.handoverRequested &&
    !((o.now ?? Date.now()) - requestedAt < HANDOVER_MIN_MS);
  // Turu bitmiş açık görev (boşta) da devir notu ister: defterde iş var, oturumla bağlamı gider.
  if ((busy || u.isler.length > 0 || u.openTask) && !handoverDone) {
    if (o.handoverRequested === null)
      return { tur: "devir", neden: busy ? "working" : "has an open task" };
    return {
      tur: "reddet",
      neden:
        "waiting for the handover note (run again once the note is written and the member's turn has ended)",
    };
  }
  if (o.kirli.length) return { tur: "reddet", neden: `uncommitted changes: ${o.kirli.join(", ")}` };
  return { tur: "sifirla" };
}

export const HANDOVER_MESSAGE =
  "[Mensyn] Your session is about to be reset (the context will be cleared). Bring your work to a safe " +
  "stopping point and write a 3-5 line handover note (what was done, what is left, which branch/files). " +
  "Work in a repository: write the note into the repository's .memory\\status.md in your own worktree and " +
  "commit everything (leave no uncommitted changes). Work outside a repository (research, documents, " +
  'deliverables): record the note with task progress "handover: <note>"; if you have no open task, put the ' +
  "note in your message to the coordinator. Then tell the coordinator 'handover ready' and end your turn. " +
  "Do not start new work.";

const handoverFile = (stateDir: string) => stateFile(stateDir, "sifirla.json");

function readHandovers(stateDir: string): Record<string, string> {
  try {
    return JSON.parse(readFileSync(handoverFile(stateDir), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Terminal sunucusuna bağlanıp gönderir: devir notu kontrol kanalından, sıfırlama rolün penceresinden. */
async function sendToServer(stateDir: string, path: string, message: object): Promise<boolean> {
  const b = readInfo(stateDir);
  if (!b) return false;
  return new Promise<boolean>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${b.port}${path}`, {
      headers: { [TOKEN_TITLE]: b.anahtar },
    });
    const time = setTimeout(() => {
      ws.terminate();
      resolve(false);
    }, 5_000);
    ws.on("open", () => {
      ws.send(JSON.stringify(message), () => {
        clearTimeout(time);
        // ileti işlensin diye kısa bekleyip kapat
        setTimeout(() => {
          ws.close();
          resolve(true);
        }, 300);
      });
    });
    ws.on("error", () => {
      clearTimeout(time);
      resolve(false);
    });
  });
}

/** Üye başına sonuç (`--json`; arayüzdeki "Tümünü yenile" düğmesi okur). */
export interface ResetResult {
  id: string;
  sonuc: "sifirlandi" | "devir" | "atlandi";
  neden?: string;
}

export async function reset(
  target: string | undefined,
  env: { DB_PATH: string; WORKSPACE_ROOT: string },
  opts: { json?: boolean; now?: () => number } = {},
): Promise<number> {
  const results: ResetResult[] = [];
  const write = (s: ResetResult, text: string) => {
    results.push(s);
    if (!opts.json) console.log(text);
  };
  const writeError = (text: string) =>
    opts.json ? console.log(JSON.stringify({ hata: text })) : console.error(text);
  const roles = terminalRoleList().map((r) => r.id);
  const targets = target === "hepsi" ? roles : target && roles.includes(target) ? [target] : null;
  if (!targets) {
    writeError(`Usage: team reset <${roles.join("|")}|all>`);
    return 1;
  }
  const stateDir = dataPlaceResolve(dirname(env.DB_PATH), "ekip");
  const d = readStatus(awarenessPath(stateDir));
  if (!d?.bagli) {
    writeError("No team status, or not connected to the terminal server; nothing was reset.");
    return 1;
  }
  const handovers = readHandovers(stateDir);
  let error = 0;
  for (const id of targets) {
    const u = d.uyeler.find((x) => x.id === id);
    if (!u) {
      write(
        { id, sonuc: "atlandi", neden: "not in the status" },
        `${id}: not in the status, skipped`,
      );
      error++;
      continue;
    }
    const k = resetDecision(u, {
      kirli: dirtyWorks(env.WORKSPACE_ROOT, id),
      handoverRequested: handovers[id] ?? null,
      now: (opts.now ?? Date.now)(),
    });
    if (k.tur === "reddet") {
      write({ id, sonuc: "atlandi", neden: k.neden }, `${id}: not reset — ${k.neden}`);
      error++;
    } else if (k.tur === "devir") {
      const ok = await sendToServer(stateDir, "/kontrol", {
        t: "gonder",
        id,
        metin: HANDOVER_MESSAGE,
      });
      if (ok) handovers[id] = new Date().toISOString();
      write(
        ok
          ? { id, sonuc: "devir", neden: k.neden }
          : { id, sonuc: "atlandi", neden: "could not send the handover request" },
        ok
          ? `${id}: ${k.neden}; handover note requested. Run again once the note is written and the member's turn has ended.`
          : `${id}: could not send the handover request (no terminal server)`,
      );
      error++;
    } else {
      const ok = await sendToServer(stateDir, `/terminal/${id}`, {
        t: "yeni",
        kaynak: "ekip_sifirla",
      });
      if (ok) delete handovers[id];
      write(
        ok ? { id, sonuc: "sifirlandi" } : { id, sonuc: "atlandi", neden: "no terminal server" },
        ok ? `${id}: session reset (new session)` : `${id}: could not reset (no terminal server)`,
      );
      if (!ok) error++;
    }
  }
  writeFileSync(handoverFile(stateDir), JSON.stringify(handovers, null, 2));
  if (opts.json) console.log(JSON.stringify({ sonuclar: results }));
  return error ? 2 : 0;
}

/** Kapanış hazırlığı: çalışan üyelere devir mesajı, bekleme, düzgün kapanış işareti (kapanis-komutu.ts). */
export async function closing(
  env: { DB_PATH: string; WORKSPACE_ROOT: string },
  opts: { json?: boolean; bekleMs?: number } = {},
): Promise<number> {
  const stateDir = dataPlaceResolve(dirname(env.DB_PATH), "ekip");
  const progressPath = join(stateDir, SHUTDOWN_PROGRESS_FILE);
  const cancelPath = join(stateDir, SHUTDOWN_CANCEL_FILE);
  const running = readJson<ShutdownProgress>(progressPath, SHUTDOWN_PROGRESS_KEYS);
  if (
    running?.asama === "suruyor" &&
    running.pid > 0 &&
    running.pid !== process.pid &&
    processAlive(running.pid)
  ) {
    const m = "Shutdown preparation is already in progress.";
    console.log(opts.json ? JSON.stringify({ hata: m }) : m);
    return 1;
  }
  // Eski iptal silinir; arayüzün başlattığı bu hazırlık için (pid 0 kaydından sonra) basılan Vazgeç kalır.
  const cancel = readJson<{ zaman?: number }>(cancelPath, CANCEL_KEYS);
  if (!(running?.pid === 0 && (cancel?.zaman ?? 0) >= running.basladi))
    rmSync(cancelPath, { force: true });
  const started = running?.pid === 0 ? running.basladi : Date.now();
  const waitMs = opts.bekleMs ?? SHUTDOWN_WAIT_MS;
  const write = (members: ShutdownResult[], stage: ShutdownStage, error?: string) =>
    writeAtomic(
      progressPath,
      {
        surum: 1,
        pid: process.pid,
        basladi: started,
        guncellendi: Date.now(),
        asama: stage,
        bekleMs: waitMs,
        uyeler: members,
        ...(error ? { hata: error } : {}),
      } satisfies ShutdownProgress,
      SHUTDOWN_PROGRESS_KEYS,
    );
  write([], "suruyor");
  try {
    const c = await shutDown({
      durum: () => readStatus(awarenessPath(stateDir)),
      sunucu: () => {
        const b = readInfo(stateDir);
        return b ? serverIdentity(b) : null;
      },
      gonder: (id, text) => sendToServer(stateDir, "/kontrol", { t: "gonder", id, metin: text }),
      devirNotu: (id, since) => isHandoverNoteWritten(env.WORKSPACE_ROOT, id, since),
      workExists: (id) => roleWorks(env.WORKSPACE_ROOT, id).length > 0,
      kirli: (id) => dirtyWorks(env.WORKSPACE_ROOT, id).length > 0,
      markPath: join(stateDir, MARK_FILE),
      bekleMs: waitMs,
      ilerleme: write,
      iptal: () => existsSync(cancelPath),
    });
    rmSync(cancelPath, { force: true });
    if (!c.vazgecildi) closingNotification(env.DB_PATH, c);
    console.log(opts.json ? JSON.stringify(c) : shutdownText(c));
    return c.vazgecildi || c.sonuclar.every((s) => s.hazir) ? 0 : 2;
  } catch (error) {
    if (!(error instanceof ShutdownError)) throw error;
    write([], "hata", error.message);
    console.log(opts.json ? JSON.stringify({ hata: error.message }) : error.message);
    return 1;
  }
}

/** Hazırlık bitince sohbete bildirim satırı (telefona push.ts gönderir; sessiz saatte de gider). */
function closingNotification(dbPath: string, c: ShutdownOutput): void {
  try {
    const { db, sqlite } = openDatabase({ path: dbPath });
    try {
      db.insert(chatMessages)
        .values({
          role: "bildirim",
          status: "tamam",
          actions: [],
          content: shutdownNotificationText(c),
        })
        .run();
    } finally {
      sqlite.close();
    }
  } catch {
    // bildirim yazılamadı: kapanış sonucu yine de arayüzde ve çıktıda
  }
}

/**
 * `team answer <rol> <cevap…>`: çalışanın ekrandaki soru kartını koordinatör cevaplar (2026-12-07).
 * Cevap Toplantı sayfasının yolundan (/api/meeting/answer) gider: soru hâlâ aynıysa tuşlar terminale
 * yazılır. Düz metin soru SendMessage ile cevaplanır (terminale yazmak kullanıcı yazmış gibi görünür).
 */
export async function answer(
  role: string | undefined,
  args: string[],
  env: { DB_PATH: string; WEB_PORT: number },
  post: (url: string, body: object) => Promise<{ ok: boolean; text: string }> = postJson,
): Promise<number> {
  const roles = terminalRoleList().map((r) => r.id);
  if (!role || !roles.includes(role)) {
    console.error(`Usage: team answer <${roles.join("|")}> <option no | text | submit | skip>`);
    return 1;
  }
  const { db, sqlite } = openDatabase({ path: env.DB_PATH });
  let action;
  try {
    action = getTeamActivity(db)?.members[role]?.action;
  } finally {
    sqlite.close();
  }
  if (action?.kind !== "cevap") {
    console.error(`${role} is not waiting for an answer.`);
    return 1;
  }
  let body;
  try {
    body = answerBody(action.pending, args);
  } catch (err) {
    console.error(`${role}: ${(err as Error).message}`);
    return 1;
  }
  const r = await post(`http://127.0.0.1:${env.WEB_PORT}/api/meeting/answer`, {
    ...body,
    role,
    time: action.time,
  });
  if (!r.ok) {
    console.error(`${role}: answer not delivered (${r.text})`);
    return 1;
  }
  console.log(`${role}: answer delivered.`);
  return 0;
}

async function postJson(url: string, body: object): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    return { ok: res.ok, text: res.ok ? "" : (await res.text()).slice(0, 300) };
  } catch (err) {
    return { ok: false, text: (err as Error).message };
  }
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "kapanis") {
    const i = rest.indexOf("--bekle");
    const seconds = i >= 0 ? Number(rest[i + 1]) : NaN;
    return closing(loadEnv(), {
      json: rest.includes("--json"),
      ...(Number.isFinite(seconds) && seconds >= 0 ? { bekleMs: seconds * 1000 } : {}),
    });
  }
  if (command === "sifirla") return reset(rest[0], loadEnv(), { json: rest.includes("--json") });
  if (command === "cevapla") return answer(rest[0], rest.slice(1), loadEnv());
  if (command !== "durum") {
    console.log(HELP);
    return command ? 1 : 0;
  }
  const env = loadEnv();
  const file = awarenessPath(dataPlaceResolve(dirname(env.DB_PATH), "ekip"));
  const d = readStatus(file);
  if (!d) {
    console.error(`No status file: ${file} (is the coordinator running?)`);
    return 1;
  }
  if (rest.includes("--json")) {
    const root = versionFolder();
    const claude = root ? claudeSurumDurumu(root) : null;
    console.log(
      JSON.stringify(
        {
          ...d,
          kalici: undefined,
          agirIs: heavyTaskStatus(),
          claude,
          gidisat: readProgress(env, dirname(file)),
          limit: readLimit(stateFile(dirname(file), LIMIT_FILE)),
        },
        null,
        2,
      ),
    );
    return 0;
  }
  console.log(statusText(d, (role) => sonCommit(env.WORKSPACE_ROOT, role)));
  const limit = limitText(readLimit(stateFile(dirname(file), LIMIT_FILE)));
  if (limit) console.log(limit);
  console.log(versionText(versionFolder()));
  console.log(heavyTaskText(heavyTaskStatus()));
  console.log(progressText(readProgress(env, dirname(file))));
  return 0;
}

if (process.argv[1] && /[\\/]team\.ts$/.test(process.argv[1]))
  void main(commandArgv("ekip", process.argv.slice(2))).then((code) => process.exit(code));
