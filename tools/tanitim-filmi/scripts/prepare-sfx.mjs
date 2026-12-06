// Film ses efektlerini hazırlar: Mixkit'ten indirir (Mixkit Sound Effects Free License), baştaki
// sessizliği kırpar ve public/sfx/<ad>.wav olarak yazar. Efektler depoya girmez. Gerekli: ffmpeg.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SFX = {
  typing: 2531, // Typing on a laptop keyboard
  click: 2568, // Cool interface click tone
  check: 1120, // Modern click box check
  pop: 3005, // Explainer video pops whoosh light pop
  notif: 2356, // Dry pop up notification alert
  notif2: 2354, // Message pop alert
  confirm: 2867, // Confirmation tone
  air: 1489, // Air woosh (sahne geçişleri, yumuşak)
  sparkle: 2633, // Sweeping sparkle presentation intro (komutun ajanlara dağılması)
  tick: 3124, // Modern technology select (tema değişimi, arama sonucu)
  dot: 1124, // Plastic bubble click (logo noktaları)
  chime: 1107, // Page forward single chime (logo)
  swell: 2586, // Magical light sweep (logonun altında)
};

const outDir = path.resolve("public/sfx");
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mensyn-sfx-"));
for (const [name, id] of Object.entries(SFX)) {
  const res = await fetch(`https://assets.mixkit.co/active_storage/sfx/${id}/${id}-preview.mp3`);
  if (!res.ok) throw new Error(`${name} (${id}) indirilemedi: ${res.status}`);
  const mp3 = path.join(tmp, `${id}.mp3`);
  fs.writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
  // yazma sesi dışında baştaki sessizlik kırpılır; böylece efekt tam işaret karesinde başlar
  const af = name === "typing" ? "anull" : "silenceremove=start_periods=1:start_threshold=-50dB";
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", mp3, "-af", af, "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", path.join(outDir, `${name}.wav`)]);
  console.log(`${name} ← ${id}`);
}
fs.rmSync(tmp, { recursive: true, force: true });

// Oda tonu: konuşma aralarında ses dijital sıfıra düşmesin diye filmin altında duyulmayacak kadar kısık bir hava
// zemini (müzik değil). Sabit tohumlu kahverengi gürültü, 80 Hz–1,2 kHz, -50 LUFS.
execFileSync("ffmpeg", [
  "-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=color=brown:seed=7:amplitude=0.5:duration=50:sample_rate=48000",
  "-af", "highpass=f=80,lowpass=f=1200,loudnorm=I=-50:TP=-9:LRA=3",
  "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", path.join(outDir, "room.wav"),
]);
console.log("room ← üretildi");
