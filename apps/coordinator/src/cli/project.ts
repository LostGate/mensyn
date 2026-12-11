// proje: Workspace proje kaydı. kaldir (2026-10-19); ad, ekle (2026-10-21).
// Kullanım: proje kaldir <slug> | proje ad <slug> "<ad>" | proje ekle <slug> "<ad>" [klasör]
// ad: yalnız görünen adı değiştirir (slug, oturum ve klasör aynı kalır).
// ekle: var olan git deposunu projeye ekler; proje oturumu DB'den okunduğu için ayrıca kurulum yok.
// kaldir: önce veritabanını veri\yedek'e yedekler; sonra DB satırlarını ve ekip durum dosyalarındaki
// proje kayıtlarını (oturumlar.json, farkindalik.json) siler. Proje klasörüne dokunmaz.
import { dataPlaceResolve, placeResolve, stateFile } from "@workspace/shared/yerlesim";
import { commandArgv } from "@workspace/shared/komut-adlari";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openDatabase, projectNameChange, projectAdd, projectRemove, type Db } from "@workspace/db";
import { loadEnv } from "../env";

const HELP = [
  "project remove <slug>",
  'project rename <slug> "<name>"            changes the display name',
  'project add <slug> "<name>" [folder]      adds an existing git repository (default projeler\\<slug>)',
].join("\n");

/** `ad` ve `ekle` alt komutları; çıkış kodu ve tek satır mesaj döner. */
export function nameOrAdd(
  db: Db,
  argv: string[],
  workspaceRoot: string,
): { kod: number; mesaj: string } {
  const [command, slug, raw, folder] = argv;
  const name = raw?.trim();
  if (!slug || !name) return { kod: 1, mesaj: HELP };
  if (command === "ad") {
    return projectNameChange(db, slug, name)
      ? { kod: 0, mesaj: `${slug} display name: ${name}` }
      : { kod: 1, mesaj: `Project not found: ${slug}` };
  }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
    return {
      kod: 1,
      mesaj: `Slug must contain only lowercase letters, digits and hyphens: ${slug}`,
    };
  const repoPath = folder ?? placeResolve(workspaceRoot, "projeler", slug);
  if (!existsSync(join(repoPath, ".git")))
    return { kod: 1, mesaj: `Not a git repository: ${repoPath}` };
  try {
    projectAdd(db, { slug, ad: name, repoPath });
  } catch (e) {
    return { kod: 1, mesaj: e instanceof Error ? e.message : String(e) };
  }
  return { kod: 0, mesaj: `${slug} added: ${name} (${repoPath})` };
}

/** JSON dosyasını okuyup değiştirir; değişiklik olduysa yazar. */
function editJson(path: string, f: (j: Record<string, unknown>) => boolean): boolean {
  if (!existsSync(path)) return false;
  const j = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  if (!f(j)) return false;
  writeFileSync(path, JSON.stringify(j, null, 2));
  return true;
}

/** Ekip durum dosyalarından projenin kayıtlarını siler; değişen dosya adlarını döner. */
export function removeFromTeamStatus(teamDir: string, slug: string): string[] {
  const changed: string[] = [];
  if (
    editJson(stateFile(teamDir, "oturumlar.json"), (j) => {
      const k = `koordinator@${slug}`;
      if (!(k in j)) return false;
      delete j[k];
      return true;
    })
  )
    changed.push("oturumlar.json");
  if (
    editJson(stateFile(teamDir, "farkindalik.json"), (j) => {
      const mains = (j.kalici as { mainler?: Record<string, unknown> } | undefined)?.mainler;
      if (!mains || !(slug in mains)) return false;
      delete mains[slug];
      return true;
    })
  )
    changed.push("farkindalik.json");
  return changed;
}

async function main(argv: string[]): Promise<number> {
  const [command, slug] = argv;
  if (command === "ad" || command === "ekle") {
    const env = loadEnv();
    const { db, sqlite } = openDatabase({ path: env.DB_PATH });
    try {
      const { kod: code, mesaj: message } = nameOrAdd(db, argv, env.WORKSPACE_ROOT);
      (code ? console.error : console.log)(message);
      return code;
    } finally {
      sqlite.close();
    }
  }
  if (command !== "kaldir" || !slug) {
    console.log(HELP);
    return command ? 1 : 0;
  }
  const env = loadEnv();
  const { db, sqlite } = openDatabase({ path: env.DB_PATH });
  try {
    const var_ = sqlite.prepare("select 1 from projects where slug = ?").get(slug);
    if (!var_) {
      console.error(`Project not found: ${slug}`);
      return 1;
    }
    const data = dirname(env.DB_PATH);
    const backupDir = dataPlaceResolve(data, "yedek");
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = join(backupDir, `workspace-${stamp}-once-${slug}-kaldir.db`);
    await sqlite.backup(backup);
    console.log(`Backup: ${backup}`);
    const result = projectRemove(db, slug) ?? {};
    for (const [t, n] of Object.entries(result)) console.log(`  ${t}: ${n} rows deleted`);
    for (const f of removeFromTeamStatus(dataPlaceResolve(data, "ekip"), slug))
      console.log(`  ${f}: record deleted`);
    console.log(`${slug} removed. Any open project terminal closes when the coordinator restarts.`);
    return 0;
  } finally {
    sqlite.close();
  }
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("cli/project.ts")) {
  main(commandArgv("proje", process.argv.slice(2))).then(
    (k) => process.exit(k),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
