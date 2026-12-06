// Seslendirmeyi ElevenLabs'ten alır: metnin tamamı tek istekte okunur (doğal tonlama), karakter zaman damgaları
// ile birlikte public/vo/<ad>.mp3 + <ad>.json yazılır. Film satırları bu damgalarla sahnelere yerleştirir.
// Ses dosyaları depoya girmez (.gitignore); aynı ses ve metinle yeniden üretilebilir ama birebir aynı çıkmaz.
// Kullanım: node scripts/voiceover.mjs <ad> <voice_id> [metin dosyası]  (anahtar: ELEVENLABS_API_KEY)
import fs from "node:fs";
import path from "node:path";

const [, , name, voiceId, textFile = "vo/script.txt"] = process.argv;
if (!name || !voiceId) throw new Error("Kullanım: node scripts/voiceover.mjs <ad> <voice_id> [metin]");
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error("ELEVENLABS_API_KEY yok");

const text = fs.readFileSync(textFile, "utf8").trim();
const body = {
  text,
  model_id: "eleven_multilingual_v2",
  // sakin ve düz okuma: yüksek kararlılık, stil abartısı yok
  voice_settings: { stability: 0.55, similarity_boost: 0.75, style: 0.05, use_speaker_boost: true, speed: 0.96 },
};
const res = await fetch(
  `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_192`,
  { method: "POST", headers: { "xi-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body) },
);
if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
const data = await res.json();
const outDir = path.resolve("public/vo");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${name}.mp3`), Buffer.from(data.audio_base64, "base64"));
fs.writeFileSync(
  path.join(outDir, `${name}.json`),
  JSON.stringify({ voiceId, text, settings: body.voice_settings, alignment: data.alignment }, null, 1),
);
console.log(`Hazır: public/vo/${name}.mp3 (${text.length} karakter)`);
