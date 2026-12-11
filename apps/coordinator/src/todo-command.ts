// `yapilacak` komutu (2026-11-14): koordinatör kullanıcının Yapılacaklar panosuna terminalden kart ekler,
// listeler, taşır. Pano web'de /yapilacaklar; ikisi aynı tabloyu yazar, sayfa canlı tazelenir.
import {
  TODO_COLUMNS,
  labelName,
  columnResolve,
  doneSplit,
  type TodoColumn,
} from "@workspace/shared";
import {
  TodoError,
  todoFind,
  todoFix,
  todoAdd,
  todoList,
  todoDelete,
  todoMove,
  projects,
  type Db,
  type Todo,
} from "@workspace/db";

export const TODO_HELP = `todo add "<title>" [--project <slug>] [--note "…"] [--due YYYY-MM-DD] [--column <column>]
todo list [--all] [--project <slug>]      (--all: also the folded old done cards)
todo move <no> <column> [--position <n>]   (n: place in the column starting from 1; top if omitted)
todo done <no>                             (= move <no> done)
todo edit <no> [--title "…"] [--note "…"] [--project <slug>] [--due YYYY-MM-DD|-]
todo delete <no>
columns: todo · in-progress · waiting · done
(The old Turkish command names still work.)`;

const COLUMN_NAME: Record<TodoColumn, string> = {
  yapilacak: "To do",
  suruyor: "In progress",
  bekliyor: "Waiting",
  yapildi: "Done",
};

const VALUABLE = new Set(["proje", "not", "tarih", "sutun", "sira", "baslik"]);

export function separateArgument(argv: string[]): {
  location: string[];
  bayrak: Map<string, string>;
} {
  const location: string[] = [];
  const flag = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const name = a.slice(2);
      if (VALUABLE.has(name)) {
        const v = argv[++i];
        if (v === undefined) throw new TodoError(`Value missing for --${name}.`);
        flag.set(name, v);
      } else flag.set(name, "");
    } else location.push(a);
  }
  return { location: location, bayrak: flag };
}

function line(k: Todo, names: Map<string, string>): string {
  const ek = [k.project ? (names.get(k.project) ?? labelName(k.project)) : null, k.date]
    .filter(Boolean)
    .join(" · ");
  return `  #${k.no} ${k.title}${ek ? `  [${ek}]` : ""}${k.note ? `\n      ${k.note}` : ""}`;
}

function columnRequired(text: string | undefined): TodoColumn {
  const s = text ? columnResolve(text) : null;
  if (!s) throw new TodoError(`column must be one of: ${TODO_COLUMNS.join(", ")}`);
  return s;
}

function cardRequired(db: Db, key: string | undefined): Todo {
  const k = key ? todoFind(db, key) : undefined;
  if (!k) throw new TodoError(key ? `#${key} not found.` : "card number missing.");
  return k;
}

/** Komutu çalıştırır, ekrana yazılacak metni döndürür; hatada YapilacakHatasi atar. */
export function todoCommand(db: Db, argv: string[], now = new Date()): string {
  const [command, ...back] = argv;
  const { location: konum, bayrak: flag } = separateArgument(back);
  switch (command) {
    case "ekle": {
      const title = konum.join(" ");
      const k = todoAdd(db, {
        title: title,
        project: flag.get("proje"),
        note: flag.get("not"),
        date: flag.get("tarih"),
        column: flag.has("sutun") ? columnRequired(flag.get("sutun")) : undefined,
      });
      return `Added: #${k.no} ${k.title} → ${COLUMN_NAME[k.column]}`;
    }
    case "liste": {
      const project = flag.get("proje");
      const all = todoList(db).filter((k) => !project || k.project === project);
      const names = new Map(
        db
          .select({ slug: projects.slug, ad: projects.name })
          .from(projects)
          .all()
          .map((p) => [p.slug, p.ad]),
      );
      const bloklar = TODO_COLUMNS.map((s) => {
        let cards = all.filter((k) => k.column === s);
        let oldNumber = 0;
        if (s === "yapildi" && !flag.has("hepsi")) {
          const b = doneSplit(cards, now);
          cards = b.yeni;
          oldNumber = b.eski.length;
        }
        const title = `${COLUMN_NAME[s]} (${cards.length + oldNumber})`;
        const ek = oldNumber ? `\n  … ${oldNumber} old cards folded (--all)` : "";
        return `${title}\n${cards.map((k) => line(k, names)).join("\n") || "  —"}${ek}`;
      });
      return bloklar.join("\n\n");
    }
    case "tasi":
    case "bitti": {
      const k = cardRequired(db, konum[0]);
      const column = command === "bitti" ? "yapildi" : columnRequired(konum[1]);
      const order = flag.get("sira");
      const place = order ? Number(order) - 1 : 0;
      if (!Number.isInteger(place) || place < 0)
        throw new TodoError("--position must be 1 or greater.");
      const t = todoMove(db, k.id, column, place);
      return `#${t.no} ${t.title} → ${COLUMN_NAME[t.column]}`;
    }
    case "duzelt": {
      const k = cardRequired(db, konum[0]);
      const date = flag.get("tarih");
      const t = todoFix(db, k.id, {
        title: flag.get("baslik"),
        note: flag.get("not"),
        project: flag.get("proje"),
        date: date === "-" ? null : date,
      });
      return `Edited: #${t.no} ${t.title}`;
    }
    case "sil": {
      const k = cardRequired(db, konum[0]);
      todoDelete(db, k.id);
      return `Deleted: #${k.no} ${k.title}`;
    }
    default:
      return TODO_HELP;
  }
}
