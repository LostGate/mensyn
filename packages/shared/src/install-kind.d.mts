export type InstallKind = "user" | "developer" | "maintainer";
export function releaseKeyPath(env?: NodeJS.ProcessEnv): string;
export function releaseKey(systemDir: string, env?: NodeJS.ProcessEnv): string | null;
export function installKind(root: string, o?: { env?: NodeJS.ProcessEnv }): InstallKind;
