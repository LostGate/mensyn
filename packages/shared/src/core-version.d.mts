export const CORE_DIR: "core";
export const REPO_DIR: "repo.git";
export const VERSION_TAG: RegExp;
export const TERMINAL_PHASES: readonly string[];
export const PRE_SWITCH_PHASES: readonly string[];

export interface CorePaths {
  root: string;
  core: string;
  repo: string;
  system: string;
  journal: string;
  state: string;
  lock: string;
  backups: string;
}
export function corePaths(root: string): CorePaths;
export function parseVersion(
  tag: string,
): { major: number; minor: number; patch: number; beta: number | null } | null;
export function compareVersions(a: string, b: string): number;
export function linkTarget(p: string): string | null;
export function isCoreLayout(root: string): boolean;
export function currentVersion(root: string): string | null;
export function installedVersions(root: string): string[];
export function git(args: string[], cwd: string): string;
export function fetchTags(root: string): void;
export function channelFor(current: string | null): "stable" | "beta";
export function availableVersions(root: string, channel?: "stable" | "beta"): string[];
export function newestAfter(available: string[], current: string | null): string | null;
export function newestVerified(
  root: string,
  available: string[],
  current: string | null,
  verify?: (tag: string) => { ok: boolean },
): string | null;
export function tagCommit(root: string, tag: string): string;
export function releaseBodies(root: string, from: string, to: string): string[];
export function verifyTarget(o: {
  current: string | null;
  target: string;
  allowDowngrade?: boolean;
  verifySignature?: (tag: string) => { ok: boolean; reason?: string };
}): { ok: true } | { ok: false; reason: string };

export interface SignatureResult {
  ok: boolean;
  reason?: string;
  principal?: string;
  /** Doğrulanan commit (yalnız ok iken). */
  commit?: string;
}
export const SIGNERS_FILE: "allowed_signers";
export const TRUSTED_SIGNERS: "trusted_signers";
export function trustedSignersPath(root: string): string;
export function signersAt(root: string, ref: string): string | null;
export function trustedSigners(root: string): string | null;
export function pinSigners(root: string, text: string): void;
export function verifyTagSignature(
  gitDir: string,
  tag: string,
  signersFile: string | null,
): SignatureResult;
export function verifyTag(root: string, tag: string): SignatureResult;
export function folderChanges(
  root: string,
  tag: string,
  commit?: string | null,
): { clean: boolean; changed: string[]; head: string | null };
export type IntegrityState = "clean" | "modified" | "unsigned" | "none";
export interface Integrity {
  state: IntegrityState;
  version: string | null;
  changed: string[];
  signature: SignatureResult | null;
  checkedAt: string;
}
export function checkIntegrity(root: string, o?: { signature?: boolean }): Integrity;
export function resetFolder(root: string, tag: string, commit?: string): void;
export function trackedFiles(dir: string): string[];
export function setTrackedReadOnly(dir: string, readOnly: boolean): number;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readJson(file: string): any;
export function writeJsonAtomic(file: string, value: unknown): void;

export interface Journal {
  id: string;
  kind: "update" | "rollback";
  from: string;
  to: string;
  phase: string;
  pid: number;
  startedAt: string;
  updatedAt?: string;
  snapshot?: { dir: string; db: string | null; migrations: number | null } | null;
  error?: string | null;
}
export function readJournal(root: string): Journal | null;
export function writeJournal(root: string, journal: Journal): void;

export interface VersionState {
  current: string | null;
  previous: string | null;
  history: { version: string; from: string | null; at: string; result: string }[];
}
export function readState(root: string): VersionState;
export function writeState(root: string, state: VersionState): void;
export function processAlive(pid: number): boolean;
export function isAbandoned(journal: Journal | null, alive?: (pid: number) => boolean): boolean;
export function addVersionFolder(root: string, tag: string, commit?: string): string;
export function removeVersionFolder(root: string, tag: string): void;
export function versionsToPrune(installed: string[], keep: (string | null)[]): string[];
