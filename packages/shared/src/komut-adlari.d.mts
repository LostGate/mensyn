export interface CommandDefinition {
  yeni: string;
  alt?: Record<string, string>;
  alt2?: Record<string, Record<string, string>>;
  bayrak?: Record<string, string>;
  bayrakDegeri?: Record<string, Record<string, string>>;
  konumDegeri?: Record<string, Record<string, string>>;
  rolBayraklari?: string[];
  rolKonumu?: string[];
}
export const COMMANDS: Record<string, CommandDefinition>;
export const COMMAND_NAMES: Readonly<Record<string, string>>;
export const NEW_COMMAND_NAMES: Readonly<Record<string, string>>;
export function oldCommandName(name: string): string | null;
export function roleResolve(name: string): string;
export function newRoleName(name: string): string;
export function commandArgv(command: string, argv: readonly string[]): string[];
export function commandPattern(old: string, oldSubcommand?: string): string;
