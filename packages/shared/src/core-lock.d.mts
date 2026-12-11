export function nativePath(p: string): string;
export function lockedDirs(root: string): string[];
export function isLocked(root: string): boolean;
export function isLockedPath(root: string, p: string, cwd?: string): boolean;
export function lockDenyRules(root: string): string[];
export const LOCK_REASON: string;
export function commandWritesLocked(root: string, command: string, cwd?: string): string | null;
export function lockDecision(
  input: unknown,
  root: string,
): {
  hookSpecificOutput: {
    hookEventName: "PreToolUse";
    permissionDecision: "deny";
    permissionDecisionReason: string;
  };
} | null;
export { setTrackedReadOnly, trackedFiles } from "./core-version.mjs";
