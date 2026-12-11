// video: Workspace video kütüphanesi (2026-11-16).
// Kullanım:
//   video sec "<iş tarifi>" [--haric stil1,stil2] [--json]
//       veri\video-kutuphanesi\INDEX.md'den tarif, motor, stil adayları, bileşenler, zorunlu
//       kontroller; ardından `referans bul` çıktısı (kullanıcının referansları + çıta)
//   video kontrol <mp4> [--tur video-projesi|ornek-proje-reel|ornek-proje-film|uygulama-tanitim|genel]
//       [--altyazi <srt|json>] [--kaynak <txt>] [--plan <json>] [--cikti <klasör>] [--json]
//       çıta maddelerini ölçer; tabloyu <cikti>\cita.md'ye yazar. "kaldı" varsa çıkış kodu 1.
//   video turler
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { commandArgv } from "@workspace/shared/komut-adlari";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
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
import { barTable, summaryLine, KINDS } from "../video/check";
import { readLibrary, selectionText, videoSec } from "../video/library";
import { ffmpegVar, videoCheck } from "../video/measure";

const HELP = [
  'video suggest "<job description>" [--exclude style1,style2] [--json]',
  "video check <mp4> [--type <type>] [--subtitles <srt|json>] [--source <txt>] [--plan <json>] [--output <folder>] [--json]",
  "video types",
].join("\n");

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function positional(args: string[], valuable: string[]): string[] {
  return args.filter((a, i) => !a.startsWith("--") && !valuable.includes(args[i - 1] ?? ""));
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const refRoot =
    envValue("REFERENCE_ROOT", "REFERANS_KOKU") || teamPaths(workspaceRoot()).references;
  const data = dirname(refRoot);
  const libraryRoot =
    envValue("VIDEO_LIBRARY", "VIDEO_KUTUPHANESI") || dataPlaceResolve(data, "video-kutuphanesi");
  switch (command) {
    case "sec": {
      const query = positional(rest, ["--haric"]).join(" ").trim();
      if (!query) {
        console.log(HELP);
        return 1;
      }
      const excluded = (option(rest, "--haric") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const selection = videoSec(readLibrary(libraryRoot), query, { excluded: excluded });
      const refs = findReference(readIndexFile(refRoot), query, refRoot);
      const bars = findBar(readBarFiles(refRoot), `video ${query}`);
      if (rest.includes("--json")) {
        console.log(JSON.stringify({ ...selection, referanslar: refs, cita: bars }, null, 2));
        return 0;
      }
      console.log(
        [selectionText(selection, libraryRoot), "", "Referanslar:", resultText(refs), barText(bars)]
          .filter((s) => s !== undefined && s !== null)
          .join("\n"),
      );
      return 0;
    }
    case "kontrol": {
      const valuable = ["--tur", "--altyazi", "--kaynak", "--plan", "--cikti"];
      const [file] = positional(rest, valuable);
      if (!file) {
        console.log(HELP);
        return 1;
      }
      const tur = option(rest, "--tur") ?? "genel";
      const profile = KINDS[tur];
      if (!profile) {
        console.error(`unknown type: ${tur} (video types)`);
        return 1;
      }
      if (!ffmpegVar()) {
        console.error("ffmpeg/ffprobe not found (PATH or FFMPEG/FFPROBE)");
        return 2;
      }
      const name = basename(file, extname(file));
      const exit = resolve(
        option(rest, "--cikti") ?? dataPlaceResolve(data, "gecici", "video-kontrol", name),
      );
      const items = videoCheck({
        dosya: resolve(file),
        profil: profile,
        outputDir: exit,
        altyazi: option(rest, "--altyazi"),
        kaynak: option(rest, "--kaynak"),
        plan: option(rest, "--plan"),
      });
      mkdirSync(exit, { recursive: true });
      const table = barTable(`${basename(file)} (${tur})`, items);
      writeFileSync(join(exit, "cita.md"), table, "utf8");
      if (rest.includes("--json"))
        console.log(JSON.stringify({ tur, cikis: exit, maddeler: items }, null, 2));
      else console.log(`${table}\n→ ${join(exit, "cita.md")}`);
      console.error(`video check: ${summaryLine(items)}`);
      return items.some((m) => m.sonuc === "kaldı") ? 1 : 0;
    }
    case "turler":
      for (const [name, p] of Object.entries(KINDS))
        console.log(
          `${name}: ${p.width}×${p.height}, ${p.fps ?? "≥24"} fps, static ≤ ${p.staticSeconds} s, ${p.lufs} LUFS, ≥ ${p.minBitRate / 1e6} Mbps`,
        );
      return 0;
    default:
      console.log(HELP);
      return command ? 1 : 0;
  }
}

process.exitCode = main(commandArgv("video", process.argv.slice(2)));
