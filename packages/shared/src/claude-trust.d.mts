export const TRUST_CONSENT_KEY: "WORKSPACE_CLAUDE_TRUST";
export function trustConsent(env?: Record<string, string | undefined>): boolean;
export function claudeConfigFile(env?: Record<string, string | undefined>): string;
export function trustKey(dir: string): string;
export interface TrustStatus {
  root: string;
  /** Claude Code'un bu kök için kullandığı anahtar (`C:/Mensyn`). */
  key: string;
  /** Kök ya da üst klasörlerinden biri güvenilir. */
  trusted: boolean;
  trustedBy: string | null;
  /** Kullanıcı kurulumda onay verdi (.env WORKSPACE_CLAUDE_TRUST). */
  consent: boolean;
  configFile: string;
  /** Ayar dosyası okunabildi (yoksa da true; bozuksa false). */
  readable: boolean;
}
export function trustStatus(
  root: string,
  opts?: { configFile?: string; env?: Record<string, string | undefined> },
): TrustStatus;
export function grantTrust(
  root: string,
  opts?: { configFile?: string; env?: Record<string, string | undefined> },
): { changed: boolean; key: string; configFile: string; backup: string | null };
export function recordConsent(envFile: string): boolean;
