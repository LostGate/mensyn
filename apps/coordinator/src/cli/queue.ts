// kuyruk: iş kuyruğunu terminalden yönetir (koordinatör ve Direktör).
// Kullanım:
//   kuyruk ekle "<görev>" [--proje <slug>]
//   kuyruk liste [--hepsi]
//   kuyruk bitti <no> "<özet>"     kuyruk takildi <no> "<neden>"     kuyruk onay <no> "<ne onaylanmalı>"
//   kuyruk iptal <no>
//   kuyruk otomatik ac|kapat
import { commandArgv } from "@workspace/shared/komut-adlari";
import {
  FINAL_STATUSES,
  addQueueItem,
  cancelQueueItem,
  findQueueItem,
  finishQueueItem,
  getAutoRun,
  listQueue,
  openDatabase,
  setAutoRun,
  type QueueItem,
} from "@workspace/db";
import { loadEnv } from "../env";

const HELP = `queue add "<task>" [--project <slug>]
queue list [--all]
queue done <no> "<summary>" | block <no> "<reason>" | request-approval <no> "<what needs approval>"
queue cancel <no>
queue auto on|off
(The old Turkish command names still work.)`;

function parse(argv: string[]): { args: string[]; flags: Map<string, string | true> } {
  const flags = new Map<string, string | true>();
  const args: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags.set(a.slice(2), next);
        i++;
      } else flags.set(a.slice(2), true);
    } else args.push(a);
  }
  return { args, flags };
}

function line(i: QueueItem): string {
  const project = i.projectId ? ` [${i.projectId}]` : "";
  const summary = i.summary ? ` — ${i.summary}` : "";
  return `#${i.no} ${i.status.padEnd(13)}${project} ${i.text}${summary}`;
}

function fail(message: string): never {
  console.error(`queue: ${message}`);
  process.exit(1);
}

const [command, ...rest] = commandArgv("kuyruk", process.argv.slice(2));
const { args, flags } = parse(rest);
if (!command || command === "--help" || command === "yardim") {
  console.log(HELP);
  process.exit(0);
}

const env = loadEnv();
const { db, sqlite } = openDatabase({ path: env.DB_PATH });
try {
  switch (command) {
    case "ekle": {
      const text = args.join(" ");
      if (!text.trim()) fail('task text required: queue add "<task>"');
      const project = flags.get("proje");
      const item = addQueueItem(db, {
        text,
        projectId: typeof project === "string" ? project : null,
      });
      console.log(`Added: #${item.no}`);
      break;
    }
    case "liste": {
      const all = flags.has("hepsi");
      const items = listQueue(db).filter((i) => all || !FINAL_STATUSES.includes(i.status));
      console.log(`Auto-run: ${getAutoRun(db) ? "on" : "off"}`);
      console.log(items.length ? items.map(line).join("\n") : "(queue is empty)");
      break;
    }
    case "bitti":
    case "takildi":
    case "onay": {
      const [ref, ...words] = args;
      if (!ref) fail(`queue number required: queue ${command} <no> "<text>"`);
      const status = command === "onay" ? "onay_bekliyor" : command;
      const item = finishQueueItem(db, ref, status, words.join(" "));
      if (!item) fail(`#${ref} not found or already closed`);
      console.log(`#${item.no} → ${item.status}`);
      break;
    }
    case "iptal": {
      const item = args[0] ? findQueueItem(db, args[0]) : undefined;
      if (!item) fail("task not found");
      if (!cancelQueueItem(db, item.id)) fail(`#${item.no} cannot be cancelled (${item.status})`);
      console.log(`#${item.no} cancelled`);
      break;
    }
    case "otomatik": {
      const on = args[0] === "ac" ? true : args[0] === "kapat" ? false : fail("on or off");
      setAutoRun(db, on);
      console.log(`Auto-run ${on ? "on" : "off"}`);
      break;
    }
    default:
      fail(`unknown command: ${command}\n${HELP}`);
  }
} finally {
  sqlite.close();
}
