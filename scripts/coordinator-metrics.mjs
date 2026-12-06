// Koordinatör haftalık ölçümü (Fable 5.2 denemesi, 2026-11-24): koordinatör oturumlarının token
// kullanımı, modeli ve çalışana geri gönderilen iş sayısı. Kaynak: Claude Code konuşma kayıtları
// (~/.claude/projects/<workspace>/*.jsonl). Koordinatör oturumu = kayıttaki oturum adı (agentName)
// "koordinator" (genel) ya da "koordinator-<proje>" (proje koordinatörü).
// Geri gönderme = çalışanın teslim mesajından (`[#n] Bitti:` / teslim bloğu) sonra koordinatörün
// aynı çalışana `[devam]` etiketli mesajı (düzelt notu). Yaklaşık sayımdır.
// Kullanım: node scripts/coordinator-metrics.mjs <başlangıç YYYY-MM-DD> <bitiş YYYY-MM-DD (hariç)> [kayıt klasörü]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const [bas, bit, folderArg] = process.argv.slice(2);
if (!bas || !bit) {
  console.error("kullanım: coordinator-metrics.mjs <başlangıç> <bitiş> [klasör]");
  process.exit(2);
}
const t0 = Date.parse(`${bas}T00:00:00`);
const t1 = Date.parse(`${bit}T00:00:00`);
const folder = folderArg ?? join(homedir(), ".claude", "projects", "C--workspace");

const empty = () => ({
  oturum: 0,
  tur: 0,
  girdi: 0,
  onbellekOku: 0,
  onbellekYaz: 0,
  cikti: 0,
  geri: 0,
  modeller: {},
});
const groups = { genel: empty(), proje: empty() };
for (const name of readdirSync(folder)) {
  if (!name.endsWith(".jsonl")) continue;
  const path = join(folder, name);
  if (statSync(path).mtimeMs < t0) continue;
  const lines = readFileSync(path, "utf8").split("\n");
  const nameLine = lines.find((s) => s.includes('"agentName":"koordinator'));
  const sessionName = nameLine?.match(/"agentName":"(koordinator[^"]*)"/)?.[1];
  if (!sessionName) continue;
  const toplam = sessionName === "koordinator" ? groups.genel : groups.proje;
  const models = toplam.modeller;
  let counted = false;
  const submitter = new Set();
  const seen = new Set();
  for (const s of lines) {
    if (!s) continue;
    let g;
    try {
      g = JSON.parse(s);
    } catch {
      continue;
    }
    const z = Date.parse(g.timestamp ?? "");
    if (!(z >= t0 && z < t1) || g.isSidechain) continue;
    const content = g.message?.content;
    if (g.type === "user") {
      const text = typeof content === "string" ? content : JSON.stringify(content ?? "");
      for (const m of text.matchAll(/from-name=\\?"(calisan\d)\\?"[^]*?Bitti:/g))
        submitter.add(m[1]);
    }
    if (g.type !== "assistant") continue;
    const u = g.message?.usage;
    const mid = g.message?.id;
    if (u && mid && !seen.has(mid) && g.message.model !== "<synthetic>") {
      seen.add(mid);
      counted = true;
      toplam.tur++;
      toplam.girdi += u.input_tokens ?? 0;
      toplam.onbellekOku += u.cache_read_input_tokens ?? 0;
      toplam.onbellekYaz += u.cache_creation_input_tokens ?? 0;
      toplam.cikti += u.output_tokens ?? 0;
      models[g.message.model] = (models[g.message.model] ?? 0) + 1;
    }
    for (const b of Array.isArray(content) ? content : []) {
      if (b?.type !== "tool_use" || b.name !== "SendMessage") continue;
      const recipient = String(b.input?.to ?? "").replace(/^.*?(calisan\d).*$/, "$1");
      if (/\[devam\]/.test(String(b.input?.message ?? "")) && submitter.has(recipient)) {
        toplam.geri++;
        submitter.delete(recipient);
      }
    }
  }
  if (counted) toplam.oturum++;
}
console.log(JSON.stringify({ aralik: [bas, bit], ...groups }, null, 2));
