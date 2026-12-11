export type TeamPermissionMode = "default" | "acceptEdits" | "auto";
export const REMOTE_ACCESS_KEY: "WORKSPACE_REMOTE_ACCESS";
export const PERMISSION_MODE_KEY: "WORKSPACE_PERMISSION_MODE";
export const PERMISSION_MODES: readonly TeamPermissionMode[];
export const SAFE_DEFAULTS: Record<"WORKSPACE_REMOTE_ACCESS" | "WORKSPACE_PERMISSION_MODE", string>;
export const LEGACY_DEFAULTS: Record<
  "WORKSPACE_REMOTE_ACCESS" | "WORKSPACE_PERMISSION_MODE",
  string
>;
export function remoteAccessEnabled(env?: Record<string, string | undefined>): boolean;
export const UPDATE_CHECK_KEY: "WORKSPACE_UPDATE_CHECK";
export function updateCheckEnabled(env?: Record<string, string | undefined>): boolean;
export function teamPermissionMode(env?: Record<string, string | undefined>): TeamPermissionMode;
export function pinSecurityDefaults(
  envPath: string,
  opts?: { legacy?: boolean },
): Record<string, string>;
