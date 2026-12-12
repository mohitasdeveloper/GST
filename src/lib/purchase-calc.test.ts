import { describe, it, expect } from 'vitest';
import {
  CASH_LIMIT_PAISE, CASH_WARN_PAISE, cashPartOf, computePurchase, formatPurity, lineOfPurchase, purityToBp, roundToRupee,
  type PurchaseItemInput,
} from './purchase-calc';

const item = (o: Partial<PurchaseItemInput> = {}): PurchaseItemInput => ({
  name: 'RING', metal: 'gold', purityBp: 9160, grossWtMg: 5220, lessWtMg: 0, rateBasis: 'purity', ratePaise: 1_050_000, ...o,
});

describe('purity', () => {
  it('parses percent to basis points exactly', () => {
    expect(purityToBp('91.6')).toBe(9160); expect(purityToBp('75')).toBe(7500); expect(purityToBp('99.9')).toBe(9990);
    expect(purityToBp('87.35')).toBe(8735); expect(purityToBp('100')).toBe(10000);
  });
  it('rejects blank, zero, over 100 and junk', () => {
    for (const bad of ['', '0', '0.00', '100.01', '101', 'abc', '.']) expect(purityToBp(bad), bad).toBeNull();
  });
  it('formats back without trailing zeros', () => {
    expect(formatPurity(9160)).toBe('91.6'); expect(formatPurity(7500)).toBe('75'); expect(formatPurity(10000)).toBe('100'); expect(formatPurity(8735)).toBe('87.35');
  });
});

describe('purchase line maths (checked by hand)', () => {
  it('rate for this purity: net wt x rate', () => {
    // 5.220 g x Rs 10,500 = Rs 54,810.00 ; fine = 5.220 x 91.6% = 4.782 g
    expect(lineOfPurchase(item())).toEqual({ netWtMg: 5220, fineWtMg: 4782, amountPaise: 5_481_000 });
  });
  it('rate for pure metal: fine wt x rate, after deducting stones', () => {
    // net 12.480 - 0.640 = 11.840 ; fine = 11.840 x 87.3% = 10.336 ; 10.336 x Rs 11,800 = Rs 1,21,964.80
    const l = lineOfPurchase(item({ purityBp: 8730, grossWtMg: 12_480, lessWtMg: 640, rateBasis: 'pure', ratePaise: 1_180_000 }));
    expect(l).toEqual({ netWtMg: 11_840, fineWtMg: 10_336, amountPaise: 12_196_480 });
  });
  it('silver: 38.900 g x 92.5% fine, Rs 98/g on net weight', () => {
    expect(lineOfPurchase(item({ metal: 'silver', purityBp: 9250, grossWtMg: 38_900, ratePaise: 9_800 })))
      .toEqual({ netWtMg: 38_900, fineWtMg: 35_983, amountPaise: 381_220 }); // 35.9825 g rounds half-up to 35.983
  });
  it('the amount can always be re-checked from the printed columns (pure basis uses the PRINTED fine weight)', () => {
    const l = lineOfPurchase(item({ purityBp: 8733, grossWtMg: 7777, rateBasis: 'pure', ratePaise: 1_234_567 }))!;
    expect(l.amountPaise).toBe(Math.floor((2 * l.fineWtMg * 1_234_567 + 1000) / 2000));
  });
});

describe('purchase totals', () => {
  it('rounds the bill to the nearest rupee, half up', () => {
    expect(roundToRupee(1_234_567)).toBe(1_234_600); expect(roundToRupee(1_234_550)).toBe(1_234_600); expect(roundToRupee(1_234_549)).toBe(1_234_500);
  });
  it('sums the three sample items to Rs 1,80,587.00 with no round-off', () => {
    const r = computePurchase([
      item(),
      item({ name: 'BANGLE', purityBp: 8730, grossWtMg: 12_480, lessWtMg: 640, rateBasis: 'pure', ratePaise: 1_180_000 }),
      item({ name: 'ANKLET', metal: 'silver', purityBp: 9250, grossWtMg: 38_900, ratePaise: 9_800 }),
    ]);
    if ('error' in r) throw new Error(r.error);
    expect(r.totals).toEqual({ subtotalPaise: 18_058_700, deductionPaise: 0, roundOffPaise: 0, totalPaise: 18_058_700 });
  });
  it('round-off keeps total = subtotal + roundoff and the total a whole rupee', () => {
    const r = computePurchase([item({ grossWtMg: 3333, ratePaise: 1_000_033 })]);
    if ('error' in r) throw new Error(r.error);
    expect(r.totals.totalPaise % 100).toBe(0); expect(r.totals.totalPaise).toBe(r.totals.subtotalPaise + r.totals.roundOffPaise);
    expect(Math.abs(r.totals.roundOffPaise)).toBeLessThanOrEqual(50);
  });
});

describe('deduction (melting / testing charges)', () => {
  const two = [item(), item({ name: 'CHAIN', grossWtMg: 1000 })]; // 54,810.00 + 10,500.00 = 65,310.00
  it('is taken off the item total: total = subtotal - deduction + round off', () => {
    const r = computePurchase(two, 100_000); // less Rs 1,000
    if ('error' in r) throw new Error(r.error);
    expect(r.totals).toEqual({ subtotalPaise: 6_531_000, deductionPaise: 100_000, roundOffPaise: 0, totalPaise: 6_431_000 });
  });
  it('rounds AFTER the deduction, and the maths always re-adds', () => {
    const r = computePurchase(two, 12_345); // less Rs 123.45 -> payable 65,186.55 -> total 65,187.00, round off +0.45
    if ('error' in r) throw new Error(r.error);
    expect(r.totals).toEqual({ subtotalPaise: 6_531_000, deductionPaise: 12_345, roundOffPaise: 45, totalPaise: 6_518_700 });
    expect(r.totals.subtotalPaise - r.totals.deductionPaise + r.totals.roundOffPaise).toBe(r.totals.totalPaise);
  });
  it('no deduction behaves exactly as before', () => {
    expect(computePurchase(two)).toEqual(computePurchase(two, 0));
  });
  it('must be a sensible amount: not negative, fractional, or as big as the items', () => {
    for (const bad of [-1, 6_531_000, 7_000_000, 1.5]) expect(computePurchase(two, bad), String(bad)).toMatchObject({ error: expect.stringMatching(/deduction/) });
  });
  it('refuses a bill that would round down to nothing', () => {
    expect(computePurchase([item({ grossWtMg: 1, ratePaise: 100_000 })], 99_999)).toMatchObject({ error: expect.stringMatching(/too small|zero|deduction/) });
  });
});

describe('purchase validation', () => {
  const err = (i: Partial<PurchaseItemInput>) => { const r = computePurchase([item(i)]); return 'error' in r ? r.error : null; };
  it('says what is wrong, item by item', () => {
    expect(computePurchase([])).toMatchObject({ error: /at least one item/ });
    expect(err({ name: ' ' })).toMatch(/item name/); expect(err({ purityBp: null })).toMatch(/purity/);
    expect(err({ grossWtMg: null })).toMatch(/gross weight/); expect(err({ ratePaise: null })).toMatch(/rate/);
    expect(err({ lessWtMg: 5220 })).toMatch(/less than the gross/); expect(err({ lessWtMg: 6000 })).toMatch(/less than the gross/);
  });
  it('refuses absurd amounts instead of overflowing', () => {
    expect(err({ grossWtMg: 10_000_000, ratePaise: 100_000_000 })).toMatch(/too large/);
  });
  it('refuses a zero amount', () => expect(err({ grossWtMg: 1, ratePaise: 1 })).toMatch(/zero/));
});

describe('payment cash part', () => {
  it('cash = all, bank-type = none, part cash needs a sensible amount', () => {
    expect(cashPartOf('cash', 500_000, null)).toBe(500_000);
    for (const m of ['upi_bank', 'cheque', 'adjusted']) expect(cashPartOf(m, 500_000, 123)).toBe(0);
    expect(cashPartOf('mixed', 500_000, 200_000)).toBe(200_000);
    for (const bad of [null, 0, 500_000, 600_000]) expect(cashPartOf('mixed', 500_000, bad)).toMatchObject({ error: expect.stringMatching(/cash amount/) });
    expect(cashPartOf('barter', 1, null)).toMatchObject({ error: expect.any(String) });
  });
  it('limit constants: Rs 10,000 warning, Rs 2,00,000 hard stop', () => {
    expect(CASH_WARN_PAISE).toBe(1_000_000); expect(CASH_LIMIT_PAISE).toBe(20_000_000);
  });
});
