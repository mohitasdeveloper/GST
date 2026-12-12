import { describe, it, expect } from 'vitest';
import { SHOP } from '../config/shop';
import { GST_STATES, isStateCode, stateName } from '../config/states';
import { gstinCheckChar, gstinError, panFromGstin, stateCodeFromGstin } from './gstin';

describe('GSTIN validation', () => {
  it("the shop's own GSTIN is valid and consistent with the shop's state and PAN", () => {
    expect(gstinError(SHOP.gstin)).toBeNull();
    expect(stateCodeFromGstin(SHOP.gstin)).toBe(SHOP.stateCode);
    expect(panFromGstin(SHOP.gstin)).toBe(SHOP.pan);
    expect(stateName(SHOP.stateCode)).toBe(SHOP.state);
  });
  it('accepts real GSTINs (check digit verified)', () => {
    expect(gstinError('29AAGCR4375J1ZU')).toBeNull();
    expect(gstinCheckChar('29AAGCR4375J1Z')).toBe('U');
  });
  it('rejects a wrong check digit, bad format and unknown state', () => {
    expect(gstinError('29AAGCR4375J1ZX')).toMatch(/check digit/);
    expect(gstinError('27AVAPM0937D1Z')).toMatch(/15 characters/);
    expect(gstinError('abc')).toMatch(/15 characters/);
    expect(gstinError('99AAGCR4375J1ZU')).toMatch(/unknown state/);
    expect(gstinError('25AAGCR4375J1ZU')).toMatch(/unknown state/); // 25 = retired Daman & Diu code
  });
  it('is case-insensitive and trims', () => expect(gstinError(' 27avapm0937d1zw ')).toBeNull());
  it('state table has no duplicates and uses current codes', () => {
    expect(new Set(GST_STATES.map((s) => s.code)).size).toBe(GST_STATES.length);
    expect(isStateCode('26') && isStateCode('37') && isStateCode('36') && isStateCode('38')).toBe(true);
    expect(isStateCode('25') || isStateCode('28')).toBe(false);
  });
});
