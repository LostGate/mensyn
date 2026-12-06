// Abonelik kimliğiyle basit bir Claude çağrısı testi (M2 kabul): `npm run claude:test -w apps/coordinator`
import { z } from "zod";
import { loadEnv, repoRoot } from "../env";
import { configureClaudeAuth, runStructured } from "./client";

const env = loadEnv();
configureClaudeAuth(env.CLAUDE_AUTH);
if (env.CLAUDE_AUTH === "subscription" && process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY is set; the test does not run in subscription mode.");
  process.exit(1);
}

const schema = z.object({
  greeting: z.string().describe("One-sentence greeting"),
  number: z.number().int().describe("A number between 1 and 10"),
});

const started = Date.now();
try {
  const result = await runStructured({
    systemPrompt: "You are Mensyn's identity test. Give only the requested structured output.",
    prompt: "Give a short greeting and pick a number from 1 to 10.",
    schema,
    cwd: repoRoot,
    model: env.MODEL_COORDINATOR || undefined,
    maxTurns: 2,
    onEvent: (e) => console.log(`[${e.kind}] ${e.message}`),
  });
  console.log("output:", result.output);
  console.log("model:", result.model);
  console.log("session:", result.sessionId);
  console.log("usage:", result.usage);
  console.log(
    "turns:",
    result.numTurns,
    "duration:",
    `${Math.round((Date.now() - started) / 1000)} s`,
  );
  console.log("RESULT: call with the subscription identity succeeded");
} catch (error) {
  console.error("RESULT: call failed");
  console.error(error);
  process.exit(1);
}
