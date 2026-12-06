// Ekip terminallerinin çekirdek kilidi kancası (PreToolUse: Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell).
// Kullanım: node core-lock-hook.mjs <kök>. Girdi stdin'den Claude Code kanca JSON'u; karar core-lock.mjs.
// Kilitliyken kanca bozulursa (anlaşılmayan girdi) yazma reddedilir; düzen yoksa hiçbir şey yapmaz.
import { lockDecision, isLocked } from "./core-lock.mjs";

const root = process.argv[2] ?? "";
let input = "";
try {
  for await (const part of process.stdin) input += part;
  const d = root ? lockDecision(JSON.parse(input), root) : null;
  if (d) process.stdout.write(JSON.stringify(d));
} catch (e) {
  if (root && isLocked(root)) {
    process.stderr.write(`core lock hook failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2); // 2 = engelle (Claude Code)
  }
}
