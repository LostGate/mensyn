// Claude Max kullanım verisini bir kez alır ve yazdırır (tanılama; veritabanına yazmaz).
// Kullanım: npm run kullanim -w apps/coordinator
import { usageView } from "@workspace/shared";
import { configureClaudeAuth } from "../claude/client";
import { loadEnv, repoRoot } from "../env";
import { fetchPlanUsage } from "../usage";

const env = loadEnv();
configureClaudeAuth(env.CLAUDE_AUTH);
const started = Date.now();
const snapshot = await fetchPlanUsage(repoRoot);
console.log(
  JSON.stringify({ snapshot, view: usageView(snapshot), ms: Date.now() - started }, null, 2),
);
