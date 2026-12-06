// Seçilen seslendirmeyi filme hazırlar: public/vo/<ad>.mp3 → public/vo/<ad>.wav (80 Hz altı kesilir, hafif
// sıkıştırma, -16 LUFS) ve satır zamanları → src/vo-lines.ts (metindeki her satırın ilk/son harfi, sn).
// Kullanım: node scripts/vo-prepare.mjs <ad>   (önce scripts/voiceover.mjs). Gerekli: ffmpeg.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [, , name] = process.argv;
if (!name) throw new Error("Kullanım: node scripts/vo-prepare.mjs <ad>");
const dir = path.resolve("public/vo");
const meta = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
const { characters: ch, character_start_times_seconds: st, character_end_times_seconds: en } = meta.alignment;

const lines = [];
let i = 0;
for (const text of ch.join("").split("\n")) {
  const j = i + text.length;
  const idx = [];
  for (let k = i; k < j; k++) if (ch[k].trim()) idx.push(k);
  lines.push({ text: text.trim(), s: +st[idx[0]].toFixed(3), e: +en[idx.at(-1)].toFixed(3) });
  i = j + 1;
}

execFileSync("ffmpeg", [
  "-v", "error", "-y", "-i", path.join(dir, `${name}.mp3`),
  "-af", "highpass=f=80,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=120:makeup=2,loudnorm=I=-16:TP=-2:LRA=7",
  "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", path.join(dir, `${name}.wav`),
]);

const ts = `// Üreten: scripts/vo-prepare.mjs ${name}. Seslendirme satırları (sn, public/vo/${name}.wav içinde).
export const VO_FILE = "vo/${name}.wav";
export const VO_LINES: { text: string; s: number; e: number }[] = ${JSON.stringify(lines, null, 1)};
`;
fs.writeFileSync(path.resolve("src/vo-lines.ts"), ts);
console.log(lines.map((l) => `${l.s.toFixed(2)}–${l.e.toFixed(2)}  ${l.text}`).join("\n"));
