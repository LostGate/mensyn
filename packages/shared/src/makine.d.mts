type FileSystem = { var?: (p: string) => boolean; listele?: (d: string) => string[] };
export const WORKER_THREAD_CEILING: number;
/** Test/derleme/render iş parçacığı sınırı: WORKSPACE_IS_PARCACIGI ya da min(çekirdek, 6). */
export function workerThreadLimit(env?: NodeJS.ProcessEnv, core?: number): number;
export function versionCompare(a: string, b: string): number;
export function versionedSetup(
  bases: string[],
  pattern: RegExp,
  file: string,
  fs?: FileSystem,
): string | null;
export function programRoots(env?: NodeJS.ProcessEnv): string[];
export function blenderPath(env?: NodeJS.ProcessEnv, fs?: FileSystem): string | null;
export function kicadBinPath(env?: NodeJS.ProcessEnv, fs?: FileSystem): string | null;
