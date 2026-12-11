// calisma: ajan başına git worktree (her depoda çalışır). Rol, terminal ortamındaki WORKSPACE_ROLE'dan.
// Kullanım:
//   calisma ac <depo> <konu> [--kurulum-yok] [--alan <klasör>]…   worktree'yi <kök>\.calisma\<rol>\<depo> altında aç/güncelle
//                                              (--alan: dokunulacak klasör; başka çalışanın açık işiyle örtüşürse çıkış 5)
//   calisma alanlar                            açık alan kayıtları (kim, hangi depo, hangi klasörler)
//   calisma teslim [--kontrol-yok] [--onayli <commit>]   dalı main üzerine kur, kontrol et, main'e ff birleştir
//                                              (--onayli: onay kartındaki HEAD; sonrasında commit varsa çıkış 4)
//                                              (--dal: worktree'de açık dal yerine bu dalı teslim et)
//   calisma durum [--hepsi]                    açık worktree'ler
//   calisma kapat <depo> [--zorla]             worktree'yi ve dalını kaldır
//   calisma supur [--kuru]                     kayıtsız kalıntı klasörleri sil (--kuru: yalnız listele)
import { commandArgv } from "@workspace/shared/komut-adlari";
import { dirname } from "node:path";
import {
  WorkError,
  open,
  readFields,
  mainCheckout,
  status,
  sweepRemnants,
  close,
  submit,
  type Environment,
} from "../work";
import { repoRoot } from "../env";

const HELP = `work open <repo> <topic> [--no-install] [--scope <folder>]…
work scopes
work land [--skip-checks] [--approved <commit>] [--branch <branch>]
work status [--all]
work close <repo> [--force]
work prune [--dry-run]
<repo>: system, a project name (projeler\\<name>) or a path. Role: WORKSPACE_ROLE or --role <role>.
(The old Turkish command and flag names still work.)`;

const argv = commandArgv("calisma", process.argv.slice(2));
const flags = new Map<string, string | true>();
const args: string[] = [];
const fields: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  if (a === "--alan" && argv[i + 1]) fields.push(...argv[++i]!.split(",").filter(Boolean));
  else if ((a === "--rol" || a === "--onayli" || a === "--dal") && argv[i + 1])
    flags.set(a.slice(2), argv[++i]!);
  else if (a.startsWith("--")) flags.set(a.slice(2), true);
  else args.push(a);
}

const o: Environment = {
  // Kök: sistem ana checkout'unun üstü (komut bir worktree kopyasından çalışsa da <kök>).
  kok: process.env.WORKSPACE_ROOT ?? process.env.WORKSPACE_KOK ?? dirname(mainCheckout(repoRoot)),
  rol:
    (flags.get("rol") as string | undefined) ??
    process.env.WORKSPACE_ROLE ??
    process.env.WORKSPACE_ROL,
  log: (s) => console.log(s),
};

try {
  const [command, ...rest] = args;
  switch (command) {
    case "ac": {
      if (rest.length < 2) throw new WorkError(HELP);
      const r = open(o, rest[0]!, rest[1]!, { kurulum: !flags.has("kurulum-yok"), alan: fields });
      console.log(
        `Work folder: ${r.yol}\nBranch: ${r.dal}\nWork in this folder from now on; when finished: work land`,
      );
      break;
    }
    case "alanlar": {
      const k = readFields(o.kok);
      if (!k.length) console.log("No open scope records.");
      for (const x of k)
        console.log(
          `${x.rol}  ${x.ana}  ${x.dal}  ${x.alanlar.map((a) => a || "(whole repo)").join(", ")}`,
        );
      break;
    }
    case "teslim": {
      const approved = flags.get("onayli");
      const branch = flags.get("dal");
      const r = submit({ ...o, heavyOrder: true }, process.cwd(), {
        kontrol: !flags.has("kontrol-yok"),
        ...(typeof approved === "string" ? { onayli: approved } : {}),
        ...(typeof branch === "string" ? { dal: branch } : {}),
      });
      if (r.merged) console.log(r.commits.map((c) => `  ${c}`).join("\n"));
      break;
    }
    case "durum": {
      const l = status(o, { hepsi: flags.has("hepsi") });
      if (!l.length) console.log("No open worktrees.");
      for (const w of l) {
        console.log(
          `${w.rol}/${w.depo}  ${w.dal}  +${w.ileride} -${w.behind}${w.degisik ? `  ${w.degisik} changes` : ""}  ${w.yol}`,
        );
      }
      break;
    }
    case "kapat":
      if (!rest[0]) throw new WorkError(HELP);
      console.log(close(o, rest[0], { zorla: flags.has("zorla") }));
      break;
    case "supur": {
      const dry = flags.has("kuru");
      const r = await sweepRemnants(o.kok, { kuru: dry, minAgeMs: 5 * 60_000, log: o.log });
      console.log(
        `${dry ? "To delete" : "Deleted"}: ${r.deleted.length}${r.remaining.length ? `, could not delete (locked): ${r.remaining.length}` : ""}`,
      );
      if (dry) for (const y of r.deleted) console.log(`  ${y}`);
      break;
    }
    default:
      console.log(HELP);
      process.exitCode = command ? 1 : 0;
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = e instanceof WorkError ? e.code : 1;
}
