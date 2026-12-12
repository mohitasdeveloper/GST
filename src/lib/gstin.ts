import { isStateCode } from '../config/states';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The 15th character of a GSTIN is a check digit (mod-36 over the first 14 characters). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

/** Format + known state code + check digit. Returns an error message, or null when the GSTIN is valid. */
export function gstinError(raw: string): string | null {
  const g = raw.trim().toUpperCase();
  if (!GSTIN_REGEX.test(g)) return 'GSTIN should be 15 characters, like 27ABCDE1234F1Z5';
  if (!isStateCode(g.slice(0, 2))) return 'GSTIN has an unknown state code';
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return 'GSTIN check digit is wrong - please re-check it';
  return null;
}

export const panFromGstin = (gstin: string): string => gstin.slice(2, 12);
export const stateCodeFromGstin = (gstin: string): string => gstin.slice(0, 2);
