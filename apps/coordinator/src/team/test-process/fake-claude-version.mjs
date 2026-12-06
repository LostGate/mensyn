// Sürüm senaryosunun sahte Claude Code'u: "claude.exe" node.exe'nin bağıdır; sürüm, exe'nin durduğu
// veri\claude-surumleri\<sürüm>\ klasöründen okunur. Davranış:
//   --version            → "2.1.N (Claude Code)"
//   0.3.902 (bozuk)      → açılışta çıkış kodu 1
//   FAKE_ERROR_ROLE rolü  → gerçek biçimde "bu modeli desteklemiyor" hatası, sonra bekler
//   diğerleri            → "SAHTE-CLAUDE surum=<sdk> pid=<pid>" yazar ve bekler
//   FAKE_BEHAVIOR klasöründeki <rol>.json ({ acilis: [kod…], cik: kod }): açılışta sıradaki kodla hemen
//   çıkar; açıkken "cik" yazılınca o kodla çıkar (toplu konsol kapanması / 0xC0000142 senaryosu).
//   Dosya rol başınadır: tek ortak dosyayı iki terminal aynı anda oku-değiştir-yaz yapınca biri
//   ötekinin tükettiği kodu geri yazıyordu (yük altında fazladan çıkış, senaryo kararsızdı).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const m = /[\\/](\d+\.\d+\.(\d+))(?:\.kur)?[\\/]node_modules/.exec(process.execPath);
const sdk = m?.[1] ?? "0.0.0";
const cli = `2.1.${m?.[2] ?? "0"}`;
if (process.argv.includes("--version")) {
  console.log(`${cli} (Claude Code)`);
  process.exit(0);
}
if (sdk === "0.3.902") process.exit(1);
const role = process.env.WORKSPACE_ROLE;
const behaviorPath =
  process.env.FAKE_BEHAVIOR && role ? join(process.env.FAKE_BEHAVIOR, `${role}.json`) : null;
function behavior(fn) {
  if (!behaviorPath) return undefined;
  let r;
  try {
    r = JSON.parse(readFileSync(behaviorPath, "utf8"));
  } catch {
    return undefined;
  }
  const code = fn(r);
  if (code !== undefined) writeFileSync(behaviorPath, JSON.stringify(r));
  return code;
}
const startCode = behavior((r) => (r.acilis?.length ? r.acilis.shift() : undefined));
if (startCode !== undefined) process.exit(startCode);
if (
  process.env.WORKSPACE_ROLE === process.env.FAKE_ERROR_ROLE &&
  sdk === process.env.FAKE_ERROR_VERSION
) {
  const next = `2.1.${Number(m?.[2] ?? 0) + 1}`;
  process.stdout.write(
    `\x1b[31m  ⎿  API Error: 400 Claude Code ${cli} does not support this model; version ${next} or newer is required. Run 'claude update', or update the Claude desktop app, then try again.\x1b[0m\r\n`,
  );
} else {
  process.stdout.write(`SAHTE-CLAUDE surum=${sdk} pid=${process.pid}\r\n`);
}
setInterval(() => {
  const code = behavior((r) => {
    const k = r.cik;
    delete r.cik;
    return k;
  });
  if (code !== undefined) process.exit(code);
}, 100);
