// Claude çağrılarının arka ucu: "sdk" (Agent SDK query()) ya da "cli" (kurulu, değiştirilmemiş
// `claude -p`). Varsayılan her alanda cli (2026-12-05, sahip kararı); .env'deki CLAUDE_BACKEND
// (sdk | cli) hepsini birden zorlar. Geri dönüş: CLAUDE_BACKEND=sdk.
export type ClaudeBackend = "sdk" | "cli";

/** Aşama aşama geçen çağrı alanları. */
export type BackendArea = "oneshot" | "voice" | "usage" | "structured" | "chat" | "coordinator";

/** Alanın canlıda kanıtlanmış varsayılanı. */
const DEFAULTS: Record<BackendArea, ClaudeBackend> = {
  oneshot: "cli",
  voice: "cli",
  usage: "cli",
  structured: "cli",
  chat: "cli",
  coordinator: "cli",
};

let forced: ClaudeBackend | null = null;

/** .env değeri: "sdk" ya da "cli" hepsini zorlar; boş ya da tanınmayan değer varsayılanları bırakır. */
export function backendFromEnv(value: string | undefined): ClaudeBackend | null {
  const v = value?.trim().toLowerCase();
  return v === "sdk" || v === "cli" ? v : null;
}

export function configureClaudeBackend(value: ClaudeBackend | null): void {
  forced = value;
}

export function claudeBackend(area: BackendArea): ClaudeBackend {
  return forced ?? DEFAULTS[area];
}
