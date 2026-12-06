// yapilacak: kullanıcının Yapılacaklar panosuna terminalden kart ekleme/taşıma (koordinatör; 2026-11-14).
// Ayrıntı ve kullanım: ../todo-command.ts. Migrasyonlar açılışta uygulanır (tablo yoksa kurulur).
import { commandArgv } from "@workspace/shared/komut-adlari";
import { TodoError, openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { loadEnv } from "../env";
import { TODO_HELP, todoCommand } from "../todo-command";

const argv = commandArgv("yapilacak", process.argv.slice(2));
if (!argv[0] || argv[0] === "--help" || argv[0] === "yardim") {
  console.log(TODO_HELP);
  process.exit(0);
}

const env = loadEnv();
const { db, sqlite } = openDatabase({
  path: env.DB_PATH,
  migrationsFolder: defaultMigrationsFolder(),
  skipBreaking: true,
});
try {
  console.log(todoCommand(db, argv));
} catch (e) {
  if (!(e instanceof TodoError)) throw e;
  console.error(`todo: ${e.message}`);
  process.exitCode = 1;
} finally {
  sqlite.close();
}
