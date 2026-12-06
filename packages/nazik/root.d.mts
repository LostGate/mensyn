import type { CaseSuffix } from "../shared/src/tr-ek.mjs";
export function workspaceRoot(env?: NodeJS.ProcessEnv): string;
export function dataPath(...part: string[]): string;
export function salutation(patch?: CaseSuffix): string;
