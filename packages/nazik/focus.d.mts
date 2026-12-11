// focus.mjs türleri (ekip durum ve web uç noktası için).
export interface OdakDurumu {
  acik: boolean;
  acildi?: string;
  bitis?: string;
  kalanMs?: number;
  acan?: string;
  doldu?: boolean;
}
export const FOCUS_FILE: () => string;
export const FOCUS_DEFAULT_MINUTES: number;
export const FOCUS_MAX_MINUTES: number;
export function readFocus(path?: string, now?: number): OdakDurumu;
export function isFocusOn(path?: string, now?: number): boolean;
export function focusMinutes(v: unknown): number;
export function openFocus(
  minutes: unknown,
  o?: { acan?: string; path?: string; now?: number },
): OdakDurumu;
export function closeFocus(o?: { path?: string; now?: number }): boolean;
export function durationText(ms: number): string;
export function focusText(o?: OdakDurumu): string;
