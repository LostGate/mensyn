// Ekip terminallerinin PreToolUse kancası (Bash|PowerShell): ağır komut nazik'ten geçmiyorsa reddeder
// ve doğru komutu söyler (heavy.mjs). Girdi stdin'den Claude Code kanca JSON'u. Hata ya da anlaşılmayan
// girdi komutu engellemez (kanca oturumu bozmasın).
import { hookDecision } from "./heavy.mjs";

try {
  let input = "";
  for await (const part of process.stdin) input += part;
  const k = hookDecision(JSON.parse(input));
  if (k) process.stdout.write(JSON.stringify(k));
} catch {
  // sessiz geç
}
