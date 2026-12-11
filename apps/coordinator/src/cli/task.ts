// is: iş defteri komutu (team/task-ledger.ts). Çalışan durumunu deftere yazar ve SendMessage için
// doğru adres + etiketi hazırlar; koordinatör teslimi onaylar.
// Kullanım:
//   is teslim [--no <n>] [--dosya <yol>] [--json] [<teslim bloğu>]   (blok yoksa stdin'den)
//   is ara "<ne bitti, sırada ne var>" [--adim <n>] [--no <n>] [--json]  (--adim: biten adımın numarası; yoksa sıradaki adıma geçer)
//   is soru "<tek net soru>" [--no <n>] [--json]
//   is onay <no> [--json]                                         (koordinatör)
//   is kapat <no> "<neden>" [--json]                              (koordinatör; Direktör'ün onayıyla)
//   is durum [--hepsi] [--json]
// Rol: WORKSPACE_ROLE ya da --rol <rol>. teslim/soru çıktısındaki to ve message SendMessage'a
// aynen verilir (ara yalnız deftere ve sohbetteki adımlara yazılır, mesaj gönderilmez: 2026-12-02); mesaj [<proje>] [#<no>] etiketiyle başlar, çalışan kancası iş numarasından işi veren
// koordinatörü bulur.
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { commandArgv } from "@workspace/shared/komut-adlari";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { envValue, roleIdentity } from "@workspace/shared";
import {
  type WorkerStatus,
  LedgerError,
  type TaskRecord,
  OPEN_STATES,
  readLedger,
  writeStatus,
  approve,
  closeTask,
} from "../team/task-ledger";
import { coordinatorProject } from "../team/task-owner";
import { loadEnv } from "../env";
import { scanDeliverables, taskDeliverablesDir, warningText } from "../team/deliverables-check";

export const HELP = `task submit [--id <n>] [--file <path>] [--json] [<delivery block>]  (stdin if no block)
task progress "<what is done, what is next>" [--step <n>] [--id <n>] [--json]  (ledger only; no message)
task ask "<one clear question>" [--id <n>] [--json]
task approve <no> [--json]
task close <no> "<reason>" [--json]  (coordinator; only with the user's approval: closes an undelivered task, keeps the record)
task status [--all] [--json]
Role: WORKSPACE_ROLE or --role <role>.
(The old Turkish command and flag names still work.)`;

/**
 * Teslim bloğunda bulunması şart satırlar (rol isteminin teslim bloğu biçimi). İki dil de geçer:
 * İngilizce istem Done/Evidence/Self-score, eski Türkçe biçim Bitti/Kanıt/Öz puan (dil geçişi #142).
 */
const REQUIRED: { ad: string; pattern: RegExp }[] = [
  // Değer aynı satırda olmalı ([ \t], \s değil): boş "Kanıt:" alt satırı değer saymasın.
  { ad: "Done:", pattern: /^[ \t]*(?:Bitti|Done)[ \t]*:[ \t]*\S/im },
  { ad: "Evidence:", pattern: /^[ \t]*(?:Kan[ıi]t|Evidence)[ \t]*:[ \t]*\S/im },
  {
    ad: "Self-score: <n>/5",
    pattern: /(?:Öz[ \t]*puan|Self[ \t-]*score)[ \t]*:[ \t]*[0-5](?:[.,]\d)?[ \t]*\/[ \t]*5\b/i,
  },
];

/**
 * Teslim bloğu ve ara sonuç üst sınırı (karakter). Koordinatörün
 * bağlamı dolmasın: ayrıntı dosyada kalır, mesajda yolu verilir.
 */
export const MESSAGE_MAX = 1_200;

/** Sınırı aşan metin için hata; sığıyorsa null. */
export function lengthError(text: string, command: "teslim" | "ara"): string | null {
  const n = [...text].length;
  if (n <= MESSAGE_MAX) return null;
  const name = command === "teslim" ? "Delivery block" : "Progress update";
  return `${name} is too long: ${n} characters (limit ${MESSAGE_MAX}). Shorten it: put the details in a file and give only its path in the message.`;
}

/** Eksik zorunlu satırlar (boş dizi: blok geçerli). */
export function auditSubmitBlock(text: string): string[] {
  if (!text.trim()) return REQUIRED.map((z) => z.ad);
  return REQUIRED.filter((z) => !z.pattern.test(text)).map((z) => z.ad);
}

/** Baştaki `[proje]` / `[#n]` etiketlerini atar (araç kendisi ekler; çift etiket olmasın). */
export function unlabeled(text: string): string {
  return text.replace(/^\s*(?:\[[^\]\n]*\]\s*)+/, "").trim();
}

export interface Submission {
  no: number;
  to: string;
  message: string;
}

/** SendMessage girdisi: işi veren koordinatör, `[<proje>] [#<no>]` etiketi. */
export function createSubmission(is: TaskRecord, body: string): Submission {
  const project = is.project ?? coordinatorProject(is.coordinator);
  const label = `${project ? `[${project}] ` : ""}[#${is.no}]`;
  return { no: is.no, to: is.coordinator, message: `${label} ${body}` };
}

const PREFIX: Record<Exclude<WorkerStatus, "teslim">, string> = {
  calisiyor: "Progress:",
  bekliyor: "Question:",
};

const hour = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });

const STATUS_NAME: Record<TaskRecord["status"], string> = {
  verildi: "assigned",
  calisiyor: "working",
  bekliyor: "waiting (question)",
  teslim: "delivered",
  onay: "approved",
  yarida: "interrupted",
  kapatildi: "closed",
};

export function taskLine(i: TaskRecord): string {
  const who = [i.project, i.topic].filter(Boolean).join(" · ");
  const result =
    (i.status === "teslim" ||
      i.status === "onay" ||
      i.status === "yarida" ||
      i.status === "kapatildi") &&
    i.result
      ? ` — ${i.result.split(/\r?\n/)[0]!.slice(0, 120)}`
      : i.interimStatus && OPEN_STATES.has(i.status)
        ? ` — ${i.interimStatus.split(/\r?\n/)[0]!.slice(0, 120)}`
        : "";
  return `#${i.no} ${i.role} · ${STATUS_NAME[i.status]} · from ${i.coordinator}${who ? ` · ${who}` : ""} · ${hour(i.updatedAt)}${result}`;
}

export interface Environment {
  stateDir: string;
  rol: string | null;
  now: () => number;
  stdin: () => string;
  out: (s: string) => void;
  err: (s: string) => void;
  /** Workspace kökü; varsa teslimde işin teslim klasörü denetlenir. */
  root?: string | null;
}

/** İş verildiğinden beri teslim klasörüne düşen ara malzeme için uyarı (yoksa null; hata uyarı vermez). */
export function deliverablesWarning(
  root: string | null | undefined,
  is: TaskRecord,
): string | null {
  if (!root) return null;
  try {
    const dir = taskDeliverablesDir(root, is.project, is.repo);
    return dir ? warningText(scanDeliverables(dir, is.givenAt), dir) : null;
  } catch {
    return null;
  }
}

interface Options {
  location: string[];
  no?: number;
  adim?: number;
  dosya?: string;
  rol?: string;
  json: boolean;
  hepsi: boolean;
}

function parse(argv: string[]): Options {
  const s: Options = { location: [], json: false, hepsi: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--json") s.json = true;
    else if (a === "--hepsi") s.hepsi = true;
    else if (a === "--no" || a === "--dosya" || a === "--rol" || a === "--adim") {
      const v = argv[++i];
      if (v === undefined) throw new LedgerError(`${a} needs a value`);
      if (a === "--no") {
        const n = Number(v.replace(/^#/, ""));
        if (!Number.isInteger(n) || n < 1) throw new LedgerError(`invalid task number: ${v}`);
        s.no = n;
      } else if (a === "--adim") {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0) throw new LedgerError(`invalid step number: ${v}`);
        s.adim = n;
      } else if (a === "--dosya") s.dosya = v;
      else s.rol = v;
    } else if (a === "--") {
      s.location.push(...argv.slice(i + 1));
      break;
    } else s.location.push(a);
  }
  return s;
}

function writeSubmission(o: Environment, json: boolean, g: Submission, title: string): void {
  if (json) {
    o.out(JSON.stringify(g));
    return;
  }
  o.out(title);
  o.out("Now send it with SendMessage (to and message exactly as given):");
  o.out(JSON.stringify({ to: g.to, message: g.message }));
}

/** Komutu çalıştırır; çıkış kodu döner (0 tamam, 1 kullanım, 2 defter hatası). */
export function run(argv: string[], o: Environment): number {
  const [command, ...remaining] = argv;
  let s: Options;
  try {
    s = parse(remaining);
  } catch (err) {
    o.err((err as Error).message);
    return 1;
  }
  const role = s.rol ? roleIdentity(s.rol) : o.rol ? roleIdentity(o.rol) : null;
  try {
    if (command === "teslim" || command === "ara" || command === "soru") {
      if (!role) {
        o.err("Unknown role: the WORKSPACE_ROLE environment variable or --role is required");
        return 1;
      }
      let text = s.dosya ? readFileSync(s.dosya, "utf8") : s.location.join(" ");
      if (!text.trim() && command === "teslim") text = o.stdin();
      text = unlabeled(text);
      if (command === "teslim") {
        const missing = auditSubmitBlock(text);
        if (missing.length) {
          o.err(
            `Delivery block incomplete: ${missing.join(", ")}. Format: the delivery block in the role prompt.`,
          );
          return 1;
        }
        const long = lengthError(text, "teslim");
        if (long) {
          o.err(long);
          return 1;
        }
        const is = writeStatus(o.stateDir, {
          role: role,
          no: s.no,
          status: "teslim",
          text: text,
          time: o.now(),
        });
        // Teslim klasörüne ara malzeme düştüyse uyar (teslimi durdurmaz; ortak kural "Files").
        const warning = deliverablesWarning(o.root, is);
        if (warning) o.err(warning);
        writeSubmission(
          o,
          s.json,
          createSubmission(is, text),
          `Task #${is.no} recorded in the ledger as delivered.`,
        );
        return 0;
      }
      if (!text.trim()) {
        o.err(`task ${command === "ara" ? "progress" : "ask"} needs a text`);
        return 1;
      }
      const long = command === "ara" ? lengthError(text, "ara") : null;
      if (long) {
        o.err(long);
        return 1;
      }
      const status: WorkerStatus = command === "ara" ? "calisiyor" : "bekliyor";
      const is = writeStatus(o.stateDir, {
        role: role,
        no: s.no,
        status: status,
        text: text,
        time: o.now(),
        ...(command === "ara" ? { step: s.adim } : {}),
      });
      if (command === "ara") {
        // Koordinatöre gitmez: her mesaj ona bir tur harcatır; ilerleme sohbetteki adımlarda görünür.
        o.out(
          s.json
            ? JSON.stringify({ no: is.no, status: is.status, send: false })
            : `Task #${is.no} progress update written to the ledger and the steps in the chat. Do not message the coordinator.`,
        );
        return 0;
      }
      writeSubmission(
        o,
        s.json,
        createSubmission(is, `${PREFIX[status]} ${text}`),
        `Task #${is.no} recorded in the ledger as ${STATUS_NAME[status]}.`,
      );
      return 0;
    }
    if (command === "onay") {
      const no = Number((s.location[0] ?? "").replace(/^#/, ""));
      if (!Number.isInteger(no) || no < 1) {
        o.err("usage: task approve <no>");
        return 1;
      }
      const is = approve(o.stateDir, no, o.now());
      o.out(s.json ? JSON.stringify(is) : `Task #${is.no} approved and closed.`);
      return 0;
    }
    if (command === "kapat") {
      const [first, ...rest] = s.location;
      const no = Number((first ?? "").replace(/^#/, ""));
      const reason = rest.join(" ").trim();
      if (!Number.isInteger(no) || no < 1 || !reason) {
        o.err('usage: task close <no> "<reason>"');
        return 1;
      }
      const is = closeTask(o.stateDir, no, reason, o.now());
      o.out(s.json ? JSON.stringify(is) : `Task #${is.no} closed without delivery: ${reason}`);
      return 0;
    }
    if (command === "durum") {
      const d = readLedger(o.stateDir);
      const tasks = d.tasks
        .filter((i) => s.hepsi || OPEN_STATES.has(i.status) || i.status === "teslim")
        .filter((i) => !role || !s.rol || i.role === role)
        .sort((a, b) => b.no - a.no);
      if (s.json) o.out(JSON.stringify({ lastNo: d.lastNo, tasks: tasks }, null, 2));
      else if (!tasks.length)
        o.out(s.hepsi ? "Ledger is empty." : "No open tasks or tasks awaiting approval.");
      else for (const i of tasks) o.out(taskLine(i));
      return 0;
    }
  } catch (err) {
    if (err instanceof LedgerError) {
      o.err(err.message);
      return 2;
    }
    throw err;
  }
  o.out(HELP);
  return command ? 1 : 0;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("cli/task.ts")) {
  const env = loadEnv();
  process.exitCode = run(commandArgv("is", process.argv.slice(2)), {
    stateDir: dataPlaceResolve(dirname(env.DB_PATH), "ekip"),
    rol: envValue("WORKSPACE_ROLE", "WORKSPACE_ROL") ?? null,
    root: envValue("WORKSPACE_ROOT", "WORKSPACE_KOK") ?? null,
    now: Date.now,
    stdin: () => (process.stdin.isTTY ? "" : readFileSync(0, "utf8")),
    out: (m) => console.log(m),
    err: (m) => console.error(m),
  });
}
