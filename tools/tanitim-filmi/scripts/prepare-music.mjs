// Film müziğini (çok kısık zemin) hazırlar: Mixkit "Relaxation 05" (Lily J, ambient piyano, davulsuz)
// indirilir, 7,5 sn'den itibaren 46 sn kesilir, 6 kHz üstü yumuşatılır (parçadaki tiz süpürmeler
// seslendirmenin üstüne çıkmasın), başı 1,5 sn açılır, -14 LUFS'a getirilir ve public/music/bed.wav'a yazılır.
// Filmdeki seviye ve seslendirme altında kısılma src/music.tsx'te. Müzik dosyası depoya girmez
// (Mixkit Stock Music Free License: web/sosyal/YouTube serbest, tek başına dağıtım yok). Gerekli: ffmpeg.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ID = 749;
const START = 7.5;
const LEN = 46;
const TARGET = -14;

const outDir = path.resolve("public/music");
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, "bed.wav");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mensyn-muzik-"));
const mp3 = path.join(tmp, `${ID}.mp3`);
const raw = path.join(tmp, "raw.wav");

const res = await fetch(`https://assets.mixkit.co/music/${ID}/${ID}.mp3`, { headers: { "User-Agent": "Mozilla/5.0" } });
if (!res.ok) throw new Error(`İndirme başarısız: ${res.status}`);
fs.writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));

const ff = (args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "pipe" });
ff([
  "-ss", String(START), "-t", String(LEN), "-i", mp3,
  "-af", "lowpass=f=6000:p=1,afade=t=in:d=1.5,aresample=48000",
  "-ac", "2", "-c:a", "pcm_s16le", raw,
]);

// ebur128 özetindeki "I: -xx.x LUFS" satırı stderr'de.
const { stderr } = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", raw, "-af", "ebur128", "-f", "null", "-"], {
  encoding: "utf8",
});
const m = [...stderr.matchAll(/^\s+I:\s+(-?[\d.]+) LUFS/gm)].pop();
if (!m) throw new Error("Ses yüksekliği ölçülemedi");
const gain = (TARGET - Number(m[1])).toFixed(2);
ff(["-i", raw, "-af", `volume=${gain}dB`, "-ar", "48000", "-c:a", "pcm_s16le", out]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Hazır: ${out} (ölçülen ${m[1]} LUFS, kazanç ${gain} dB)`);
