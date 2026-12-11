export interface FolderDefinition {
  yeni: string;
  ertelendi?: string;
  not?: string;
  wave?: number;
}
type FileSystem = { var: (p: string) => boolean };
export const FOLDERS: Record<string, FolderDefinition>;
export function isNewLayout(root: string, fs?: FileSystem): boolean;
export function placeResolve(root: string, ...parts: string[]): string;
export function placeResolveFs(fs: FileSystem, root: string, ...parts: string[]): string;
export function projectPlaceResolve(
  repo: string,
  parts: string[] | string,
  o?: { kok?: string; fs?: FileSystem },
): string;
export function dataFolder(root: string): string;
export function dataPlaceResolve(data: string, ...parts: string[]): string;
export function dataPlaceResolveFs(fs: FileSystem, data: string, ...parts: string[]): string;
export function keyedResolve(base: string, key: string, ...parts: string[]): string;
export function keyedResolveFs(
  fs: FileSystem,
  base: string,
  key: string,
  ...parts: string[]
): string;
export function registeredPathResolve(path: string, root: string, fs?: FileSystem): string;
export function movingMappings(): {
  anahtar: string;
  eski: string[];
  yeni: string;
  proje: boolean;
  wave: number;
}[];
/** Soğuk açılış veri göçü bitti işareti: <veri>\migrations\data-migrate.done */
export const DATA_MIGRATED_MARKER: readonly string[];
export const NAME_PATTERNS: readonly {
  parent: string;
  oldPrefix?: string;
  oldSuffix?: string;
  newPrefix?: string;
  newSuffix?: string;
  wave: number;
}[];
export function patternMatch(parent: string, name: string): { yeni: string; wave: number } | null;
export const MEMORY_DIR: ".memory";
export const OLD_MEMORY_DIR: ".hafiza";
export const MEMORY_FILES: Readonly<{
  identity: "identity.md";
  status: "status.md";
  technical: "technical.md";
  decisions: "decisions.md";
  notes: "notes.md";
  chatSummary: "chat-summary.md";
  assets: "assets.md";
}>;
export const OLD_MEMORY_FILES: Readonly<Record<string, string>>;
export function memoryPath(repo: string, file?: string, fs?: FileSystem): string;
export function memoryPathspecs(file?: string): string[];
export function isMemoryPath(relative: string): boolean;
export function stateFile(stateDir: string, oldName: string): string;
export function logFile(logDir: string, oldName: string): string;
export const EXTENSIONS_DIR: "extensions";
export const LOCK_FILE: "mensyn.lock.json";
export const ENV_CONFIG_PARTS: readonly string[];
export const LAYERS: readonly string[];
export function extensionsFolder(root: string): string;
export function envFileCandidates(
  systemDir: string,
  fs?: FileSystem,
): { yeni: string; eski: string; veri: string };
export function envFileFor(systemDir: string, fs?: FileSystem): string;
export const CORE_DIR: "core";
export function logicalSystemDir(systemDir: string, fs?: FileSystem): string;
export function enabledPlugins(root: string, read?: (p: string) => string | null): string[];
export interface RuleLayerOptions {
  systemDir?: string;
  fs?: FileSystem;
  read?: (p: string) => string | null;
}
export function ruleLayers(
  root: string,
  o?: RuleLayerOptions,
): { layer: string; id?: string; dir: string }[];
export function layeredRuleFile(
  root: string,
  sub: string,
  file: string,
  o?: RuleLayerOptions,
): { path: string; layer: string; id?: string } | null;
