// output-log.mjs türleri (ağır iş çıktı günlüğü; "Arkada ne var" penceresi).
export const LOG_DIR: () => string;
export const MAX_BYTES: number;
export const KEPT_LOGS: number;
export function validLogName(name: unknown): name is string;
export function logPath(name: unknown, dir?: string): string | null;
export function deleteOldLogs(dir?: string, keepCount?: number): void;
export function openLog(
  pid: number,
  o?: { dir?: string; now?: number; sinir?: number },
): { ad: string; path: string; write(part: string | Buffer): void; close(): void } | null;
export function logSize(path: string): number;
