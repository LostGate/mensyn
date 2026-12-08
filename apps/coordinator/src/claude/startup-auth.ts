// Açılışta Claude kimliği ve arka uç kuralı (2026-12-07, sahip kararları #208):
// - Abonelik kipinde ANTHROPIC_API_KEY tanımlıysa: sahibin kurulumunda açılış durur (CLAUDE.md kuralı),
//   açık kaynak paketinde yalnız uyarı. Anahtar her iki durumda da Claude süreçlerine geçmez
//   (sdkEnvironment / cliEnvironment / terminal ortamı onu siler).
// - Açık kaynak paketinde SDK arka ucu (CLAUDE_BACKEND=sdk) yalnız CLAUDE_AUTH=apikey ile çalışır;
//   abonelik + SDK birleşimi kapalı, istek kurulu `claude` (cli) ile karşılanır. Sahibin kurulumunda
//   CLAUDE_BACKEND=sdk geri dönüş yolu olduğu gibi kalır.
import type { ClaudeBackend } from "./backend";

export interface StartupAuthInput {
  auth: "subscription" | "apikey";
  apiKeySet: boolean;
  backend: ClaudeBackend | null;
  openSourceEdition: boolean;
}

export interface StartupAuthResult {
  /** Doluysa açılış durur. */
  fatal: string | null;
  warnings: string[];
  /** configureClaudeBackend'e verilecek değer. */
  backend: ClaudeBackend | null;
}

export function startupAuth(input: StartupAuthInput): StartupAuthResult {
  const warnings: string[] = [];
  let fatal: string | null = null;
  let backend = input.backend;

  if (input.auth === "subscription" && input.apiKeySet) {
    const text =
      "ANTHROPIC_API_KEY is defined while CLAUDE_AUTH=subscription. Mensyn uses the Claude Code sign-in of your " +
      "Claude subscription and does not pass the key to Claude processes; remove the key from the environment " +
      "or set CLAUDE_AUTH=apikey in .env to use it.";
    if (input.openSourceEdition) warnings.push(text);
    else fatal = text;
  }

  if (input.openSourceEdition && backend === "sdk" && input.auth !== "apikey") {
    warnings.push(
      "CLAUDE_BACKEND=sdk works only with CLAUDE_AUTH=apikey; with a subscription sign-in Mensyn uses the " +
        "installed claude (cli) instead.",
    );
    backend = null;
  }

  return { fatal, warnings, backend };
}
