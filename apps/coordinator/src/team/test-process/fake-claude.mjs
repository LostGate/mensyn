// Uçtan uca testte claude.exe yerine çalışır: rolünü ve PID'ini yazar, gelen satırları yankılar.
// FAKE_CLAUDE_PROJECTS verilirse Enter'la gelen istemi Claude Code gibi oturum kaydına
// (<klasör>/<cwd güvenli adı>/<oturum>.jsonl) yazar; dosya ilk istemle oluşur.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const arg = (name) =>
  process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : "";
const name = arg("--name");
const fresh = process.argv.includes("--session-id");
const session = arg("--session-id") || arg("--resume");
const projects = process.env.FAKE_CLAUDE_PROJECTS;
process.stdout.write(
  `SAHTE-CLAUDE ${name} pid=${process.pid} ${fresh ? "yeni" : "surdurulen"}\r\n`,
);
// FAKE_CLAUDE_ARGS verilirse her açılışın argümanları satır satır (JSON) bu dosyaya eklenir.
if (process.env.FAKE_CLAUDE_ARGS)
  appendFileSync(process.env.FAKE_CLAUDE_ARGS, `${JSON.stringify(process.argv.slice(2))}\n`);
// FAKE_CLAUDE_BOX=1: Claude Code 2.1.x gibi giriş kutusu çizer (düz çizgi, "❯ <yazılan>", düz çizgi);
// "/context" gelince Claude Code'un yerel komut kayıtlarını yazar (model çağrısı yok, asistan kaydı yok).
const box = process.env.FAKE_CLAUDE_BOX === "1";
// Claude Code gibi ham mod: tuşlar Enter'ı beklemeden gelir, terminal yankılamaz (kutuyu kendisi çizer).
if (box && process.stdin.isTTY) process.stdin.setRawMode(true);
const RULE = "─".repeat(40);
let typed = "";
const drawBox = () => {
  if (box) process.stdout.write(`\r\n${RULE}\r\n❯ ${typed}\r\n${RULE}\r\n`);
};
drawBox();
let prompt = "";
let lastTool = null;
process.stdin.on("data", (d) => {
  const s = String(d);
  process.stdout.write(`YANKI:${s.trim()}\r\n`);
  typed = s.includes("\r") ? "" : typed + s;
  drawBox();
  if (!projects || !session) return;
  prompt += s.replace(/\r/g, "");
  if (!s.includes("\r") || !prompt.trim()) return;
  const folder = join(projects, process.cwd().replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(folder, { recursive: true });
  const z = () => new Date().toISOString();
  const record = (o) => {
    // Kutu modunda asistan kaydı kullanım da taşır (kart halkası bağlamı gösterebilsin).
    if (box && o.type === "assistant")
      o.message.usage = {
        input_tokens: 3,
        cache_read_input_tokens: 52_000,
        cache_creation_input_tokens: 2_900,
        output_tokens: 40,
      };
    appendFileSync(join(folder, `${session}.jsonl`), `${JSON.stringify(o)}\n`);
  };
  if (box && prompt.trim() === "/context") {
    const here = dirname(fileURLToPath(import.meta.url));
    const sample = readFileSync(join(here, "..", "context-output.sample.txt"), "utf8");
    record({
      type: "system",
      subtype: "local_command",
      timestamp: z(),
      content: "<command-name>/context</command-name>\n<command-message>context</command-message>",
    });
    record({
      type: "system",
      subtype: "local_command",
      timestamp: z(),
      content: `<local-command-stdout>${sample}</local-command-stdout>`,
    });
    record({
      type: "user",
      isMeta: true,
      timestamp: z(),
      message: { content: "## Context Usage\n\n**Tokens:** 54.9k / 400k (14%)" },
    });
    prompt = "";
    return;
  }
  record({ type: "user", timestamp: z(), message: { content: prompt.trim() } });
  // eski kayıtlar/oturumlar Türkçe işaret gönderebilir
  if (prompt.includes("[shutdown]") || prompt.includes("[kapanis]")) {
    // Kapanış mesajı (ekip kapanis testi): süren aracı bitirir, turu "hazır" diyerek kapatır.
    if (lastTool)
      record({
        type: "user",
        timestamp: z(),
        message: { content: [{ type: "tool_result", tool_use_id: lastTool, content: "ok" }] },
      });
    lastTool = null;
    record({
      type: "assistant",
      timestamp: z(),
      message: { content: [{ type: "text", text: "ready" }], stop_reason: "end_turn" },
    });
  } else {
    lastTool = `t-${Date.now()}`;
    record({
      type: "assistant",
      timestamp: z(),
      message: {
        content: [{ type: "tool_use", id: lastTool, name: "Grep", input: { pattern: "durum" } }],
        stop_reason: "tool_use",
      },
    });
  }
  prompt = "";
});
