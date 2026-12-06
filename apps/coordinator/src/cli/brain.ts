// beyin: taşınabilir beyin klasörü (<kök>\veri\beyin, 2026-10-20). Ayrıntı: beyin\BEYIN-NASIL.md
// Kullanım:
//   beyin kur [--kurallari-yenile]   klasörü kurar/onarır (bağlantılar, Claude hafıza junction'ı, git) ve commit'ler
//   beyin kaydet ["mesaj"]           beyindeki değişiklikleri commit'ler
//   beyin durum                      kural klasörü, bağlantılar, son commit, not bağlantıları (kopuk/bağlantısız),
//                                    sağlık uyarıları (profil bağlantısı kopuk, N gündür kaydedilmemiş değişiklik; çıkış 2)
//   beyin ara "<sorgu>" [--proje <ad>] [--gun N] [--rol user|assistant] [--limit N] [--json]
//                                    geçmiş sohbet kayıtlarında yerel arama (dışarıya veri gitmez)
import { commandArgv } from "@workspace/shared/komut-adlari";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { brainNetwork } from "@workspace/shared/beyin-ag";
import { searchBrain } from "../brain-search";
import { saveBrain, setupBrain, brainHealth, brainPaths, git } from "../brain";
import { repoRoot } from "../env";
import { ruleFolder, workspaceRoot } from "../team/terminals";

const HELP = 'beyin kur [--kurallari-yenile]\nbeyin kaydet ["mesaj"]\nbeyin durum';

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const root = workspaceRoot();
  const y = brainPaths(root, repoRoot);
  switch (command) {
    case "kur": {
      for (const s of setupBrain(y, { refreshRules: rest.includes("--kurallari-yenile") }))
        console.log(s);
      const c = saveBrain(y.beyin, "Update brain");
      console.log(c ? `commit: ${c}` : "no changes");
      console.log(`prompt rules: ${ruleFolder(root)}`);
      return 0;
    }
    case "kaydet": {
      const c = saveBrain(y.beyin, rest[0] || "Update brain");
      console.log(c ? `commit: ${c}` : "no changes");
      return 0;
    }
    case "durum": {
      console.log(`beyin: ${y.beyin}${existsSync(y.beyin) ? "" : " (missing — beyin kur)"}`);
      console.log(`prompt rules: ${ruleFolder(root)}`);
      console.log(`Claude memory: ${y.claudeMemory}`);
      if (existsSync(join(y.beyin, ".git")))
        console.log(`last commit: ${git(y.beyin, "log", "-1", "--format=%h %s (%cr)")}`);
      if (existsSync(y.beyin)) {
        const network = brainNetwork(y.beyin);
        console.log(
          `links: ${network.dugumler.length} notes, ${network.kenarlar.length} links, ${network.kopuk.length} broken, ${network.baglantisiz.length} unlinked notes`,
        );
        for (const k of network.kopuk) console.log(`  broken: ${k.kaynak} → [[${k.yazilan}]]`);
        const warnings = brainHealth(y);
        for (const u of warnings) console.log(`WARNING: ${u}`);
        if (!warnings.length && !network.kopuk.length) console.log("health: no problems");
        return warnings.length ? 2 : 0;
      }
      return 0;
    }
    case "ara": {
      const value = (name: string) => {
        const i = rest.indexOf(name);
        return i >= 0 ? rest[i + 1] : undefined;
      };
      const flags = new Set(["--proje", "--gun", "--rol", "--limit"]);
      const query = rest
        .filter((a, i) => !a.startsWith("--") && !flags.has(rest[i - 1] ?? ""))
        .join(" ");
      if (!query) {
        console.log(HELP);
        return 1;
      }
      const role = value("--rol");
      const result = await searchBrain(query, {
        proje: value("--proje"),
        gun: value("--gun") ? Number(value("--gun")) : undefined,
        rol: role === "user" || role === "assistant" ? role : undefined,
        limit: value("--limit") ? Number(value("--limit")) : undefined,
      });
      if (rest.includes("--json")) console.log(JSON.stringify(result, null, 2));
      else if (!result.length) console.log("no results");
      else
        for (const r of result) {
          const who = r.rol === "user" ? "user" : "claude";
          console.log(
            `${r.zaman.slice(0, 16).replace("T", " ")} · ${r.proje} · ${who} · ${r.oturum.slice(0, 8)}`,
          );
          console.log(`  ${r.parca}`);
        }
      return 0;
    }
    default:
      console.log(HELP);
      return command ? 1 : 0;
  }
}

process.exitCode = await main(commandArgv("beyin", process.argv.slice(2)));
