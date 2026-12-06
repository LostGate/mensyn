// yol: projenin yol haritasını gösterir ve günceller (Gündem komuta merkezi, 2026-12-03).
// İlerleme = kapanan madde / toplam madde. Kullanım: yol yardim
import { commandArgv } from "@workspace/shared/komut-adlari";
import {
  PathError,
  stageMove,
  entryOpen,
  entryClose,
  openDatabase,
  pathMaps,
  pathMap,
  pathRecordAdd,
  pathRecordClose,
  pathSummary,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { loadEnv } from "../env";

export const PATH_HELP = `roadmap show [project]
roadmap item <project> <p.i> done|undo [--task <no>]
roadmap phase <project> <p> start|hold|finish
roadmap block <project> "<text>" [--phase p]
roadmap decision <project> "<question>"
roadmap close <record-id>
(The old Turkish command names still work.)`;

const VALUABLE = new Set(["is", "asama"]);

export function pathArguments(argv: string[]): { location: string[]; bayrak: Map<string, string> } {
  const location: string[] = [];
  const flag = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const name = a.slice(2);
      if (!VALUABLE.has(name)) throw new PathError(`Unknown option: ${a}`);
      const v = argv[++i];
      if (v === undefined) throw new PathError(`Value missing for --${name}.`);
      flag.set(name, v);
    } else location.push(a);
  }
  return { location: location, bayrak: flag };
}

function number(s: string | undefined, name: string): number {
  if (!s || !/^\d+$/.test(s)) throw new PathError(`${name} must be a number: ${s ?? "(none)"}`);
  return Number(s);
}

const STATUS: Record<string, string> = {
  sirada: "queued",
  suruyor: "in progress",
  beklemede: "on hold",
  done: "done",
};

function goster(db: Db, project: string): string {
  const h = pathMap(db, project);
  if (!h) throw new PathError(`No roadmap: ${project}`);
  const o = pathSummary(h);
  const s = [
    `${h.project}: ${h.hedef}`,
    `Progress: ${o.kapanan}/${o.total} (${Math.round(o.ratio * 100)}%)`,
    o.suAnki
      ? `Now: ${o.suAnki.sira}. ${o.suAnki.name} (${o.suAnki.kapanan}/${o.suAnki.total})`
      : "Now: no phase in progress",
  ];
  for (const a of h.asamalar) {
    s.push(
      "",
      `${a.sira}. ${a.name} [${STATUS[a.status]}]${a.sahip === "yonetici" ? " (yonetici)" : ""}`,
    );
    if (a.olcut) s.push(`   criterion: ${a.olcut}`);
    for (const m of a.items)
      s.push(
        `   [${m.kapali ? "x" : " "}] ${a.sira}.${m.sira} ${m.text}${m.isNo ? ` (#${m.isNo})` : ""}`,
      );
  }
  return s.join("\n");
}

/** Komutu çalıştırır, çıktı metnini döndürür; kullanım hatasında YolHatasi atar. */
export function pathCommand(db: Db, argv: string[]): string {
  const [alt, ...rest] = argv;
  const { location: konum, bayrak: flag } = pathArguments(rest);
  switch (alt) {
    case "goster": {
      if (konum[0]) return goster(db, konum[0]);
      const all = pathMaps(db);
      return all.length
        ? all.map((h) => goster(db, h.project)).join("\n\n")
        : "No roadmap.";
    }
    case "madde": {
      const [project, no, action] = konum;
      const m = /^(\d+)\.(\d+)$/.exec(no ?? "");
      if (!project || !m || (action !== "bitti" && action !== "geri"))
        throw new PathError("Usage: roadmap item <project> <p.i> done|undo [--task <no>]");
      const [a, mi] = [Number(m[1]), Number(m[2])];
      if (action === "bitti") {
        const isNo = flag.has("is") ? number(flag.get("is"), "--is") : undefined;
        entryClose(db, project, a, mi, isNo === undefined ? {} : { isNo });
        return `${project} ${no} closed.`;
      }
      entryOpen(db, project, a, mi);
      return `${project} ${no} reopened.`;
    }
    case "asama": {
      const [project, a, action] = konum;
      if (!project || (action !== "basla" && action !== "beklet" && action !== "bitir"))
        throw new PathError("Usage: roadmap phase <project> <p> start|hold|finish");
      const r = stageMove(db, project, number(a, "Phase"), action);
      return r.warning ? `Warning: ${r.warning}` : `${project} phase ${a}: ${action}.`;
    }
    case "takildi":
    case "karar": {
      const [project, text] = konum;
      if (!project || !text)
        throw new PathError(
          `Usage: roadmap ${alt === "takildi" ? "block" : "decision"} <project> "<text>"${alt === "takildi" ? " [--phase p]" : ""}`,
        );
      const stageOrder = flag.has("asama") ? number(flag.get("asama"), "--asama") : undefined;
      const id = pathRecordAdd(db, {
        project: project,
        kind: alt,
        text: text,
        kaynak: "yol komutu",
        ...(stageOrder === undefined ? {} : { asamaSira: stageOrder }),
      });
      return `Record added: ${id}`;
    }
    case "kapat": {
      if (!konum[0]) throw new PathError("Usage: roadmap close <record-id>");
      pathRecordClose(db, konum[0]);
      return `Record closed: ${konum[0]}`;
    }
    default:
      throw new PathError(PATH_HELP);
  }
}

// Yalnız doğrudan çalıştırılınca (testte içe aktarılınca değil).
if (/[\\/]roadmap\.ts$/.test(process.argv[1] ?? "")) {
  const argv = commandArgv("yol", process.argv.slice(2));
  if (!argv[0] || argv[0] === "--help" || argv[0] === "yardim") {
    console.log(PATH_HELP);
  } else {
    const env = loadEnv();
    const { db, sqlite } = openDatabase({
      path: env.DB_PATH,
      migrationsFolder: defaultMigrationsFolder(),
      skipBreaking: true,
    });
    try {
      console.log(pathCommand(db, argv));
    } catch (e) {
      if (!(e instanceof PathError)) throw e;
      console.error(`roadmap: ${e.message}`);
      process.exitCode = 1;
    } finally {
      sqlite.close();
    }
  }
}
