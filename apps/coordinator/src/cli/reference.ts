// referans: kullanıcının dış örneklerinden (veri\referanslar) işe uygun olanı bulur (2026-10-22).
// Kullanım:
//   referans bul "<iş tarifi>" [--limit N] [--json]   INDEX'ten en uygun 1–3 referans (görsel okumaz)
//     (ardından ilgili alanın çıta dosyası: cita\<alan>.md, örnekler ve canlı arama bağlantıları)
//   referans cita "<iş tarifi>" [--json]               yalnız ilgili çıta dosyası
//   referans etiketler                                INDEX'te kullanılan etiketler ve sayıları
import { commandArgv } from "@workspace/shared/komut-adlari";
import { envValue, teamPaths } from "@workspace/shared";
import { workspaceRoot } from "../team/terminals";
import {
  findBar,
  readBarFiles,
  barText,
  readIndexFile,
  findReference,
  resultText,
} from "../reference-find";

const HELP =
  'reference search "<job description>" [--limit N] [--json]\nreference bar "<job description>" [--json]\nreference tags';

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const root = envValue("REFERENCE_ROOT", "REFERANS_KOKU") || teamPaths(workspaceRoot()).references;
  const lines = readIndexFile(root);
  switch (command) {
    case "bul": {
      const li = rest.indexOf("--limit");
      const limit = li >= 0 ? Number(rest[li + 1]) || 3 : 3;
      const query = rest
        .filter((a, i) => !a.startsWith("--") && !(li >= 0 && i === li + 1))
        .join(" ")
        .trim();
      if (!query) {
        console.log(HELP);
        return 1;
      }
      const result = findReference(lines, query, root, { limit });
      if (rest.includes("--json")) {
        console.log(JSON.stringify(result, null, 2));
        return 0;
      }
      const cita = barText(findBar(readBarFiles(root), query));
      console.log([resultText(result), cita].filter(Boolean).join("\n"));
      return 0;
    }
    case "cita": {
      const query = rest
        .filter((a) => !a.startsWith("--"))
        .join(" ")
        .trim();
      if (!query) {
        console.log(HELP);
        return 1;
      }
      const bars = findBar(readBarFiles(root), query);
      console.log(
        rest.includes("--json")
          ? JSON.stringify(bars, null, 2)
          : barText(bars) || "no suitable bar",
      );
      return 0;
    }
    case "etiketler": {
      const counter = new Map<string, number>();
      for (const s of lines) for (const e of s.etiketler) counter.set(e, (counter.get(e) ?? 0) + 1);
      console.log(
        [...counter]
          .sort((a, b) => b[1] - a[1])
          .map(([e, n]) => `#${e} ${n}`)
          .join(" · ") || "no tags",
      );
      return 0;
    }
    default:
      console.log(HELP);
      return command ? 1 : 0;
  }
}

process.exitCode = main(commandArgv("referans", process.argv.slice(2)));
