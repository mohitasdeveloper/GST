import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parsePurchaseRequest } from './purchase-request';
import { idProofDisplay, idProofError } from './purchase-meta';

/** Minimal chainable stand-in for Supabase: customers -> .single(); purchases (same-day cash) -> awaited. */
function fake(customer: Record<string, unknown> | null, sameDay: { cash_paise: number }[] = []) {
  const calls: { table: string; neq?: unknown[] }[] = [];
  const client = {
    from: (table: string) => {
      const c: { table: string; neq?: unknown[] } = { table }; calls.push(c);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = { select: () => q, eq: () => q, neq: (...a: unknown[]) => { c.neq = a; return q; },
        single: async () => ({ data: customer }), then: (res: (v: unknown) => unknown) => res({ data: sameDay }) };
      return q;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}
const cust = (o = {}) => ({ id: 'c1', name: 'SELLER', address: 'Kalyan', phone: '98200', pan: null, gstin: null, state_code: '27', ...o });
const it1 = (o = {}) => ({ name: 'RING', metal: 'gold', purityBp: 9160, grossWtMg: 5220, lessWtMg: 0, rateBasis: 'purity', ratePaise: 1_050_000, ...o });
const body = (o = {}) => ({ customerId: 'c1', purchaseDate: '2026-12-11', idProofType: 'aadhaar', idProofNo: '4821', paymentMode: 'upi_bank', items: [it1()], ...o });
const ok = async (b: object, c = cust(), day: { cash_paise: number }[] = []) => {
  const p = await parsePurchaseRequest(fake(c, day).client, b);
  if ('error' in p) throw new Error(p.error);
  return p;
};
const rejects = async (b: object, re: RegExp, c = cust(), day: { cash_paise: number }[] = []) =>
  expect(await parsePurchaseRequest(fake(c, day).client, b)).toMatchObject({ error: expect.stringMatching(re) });

describe('purchase request: happy path', () => {
  it('recalculates everything on the server and snapshots the seller', async () => {
    const p = await ok(body({ paymentRef: ' UTR 99 ' }));
    expect(p.purchase).toMatchObject({ seller_name: 'SELLER', seller_phone: '98200', id_proof_type: 'aadhaar', id_proof_no: '4821',
      subtotal_paise: 5_481_000, total_paise: 5_481_000, roundoff_paise: 0, payment_mode: 'upi_bank', cash_paise: 0, payment_ref: 'UTR 99' });
    expect(p.items[0]).toMatchObject({ sr: 1, net_wt_mg: 5220, fine_wt_mg: 4782, amount_paise: 5_481_000, purity_bp: 9160, rate_basis: 'purity' });
  });
  it('ignores any totals the browser sends', async () => {
    const p = await ok(body({ totalPaise: 1, subtotalPaise: 1, items: [{ ...it1(), amountPaise: 1 }] }));
    expect(p.purchase.total_paise).toBe(5_481_000);
  });
  it('cash mode: the whole total is cash', async () => expect((await ok(body({ paymentMode: 'cash' }))).purchase.cash_paise).toBe(5_481_000));
});

describe('purchase request: deduction', () => {
  it('is recalculated on the server and stored with its name', async () => {
    const p = await ok(body({ deductionPaise: 100_000, deductionLabel: ' Melting loss ' }));
    expect(p.purchase).toMatchObject({ subtotal_paise: 5_481_000, deduction_paise: 100_000, deduction_label: 'Melting loss', total_paise: 5_381_000, roundoff_paise: 0 });
  });
  it('gets the default name when none is given, and none at all when there is no deduction', async () => {
    expect((await ok(body({ deductionPaise: 50_000 }))).purchase.deduction_label).toBe('Melting / testing charges');
    expect((await ok(body({ deductionLabel: 'ignored' }))).purchase).toMatchObject({ deduction_paise: 0, deduction_label: '' });
  });
  it('rejects a deduction that is invalid or as big as the items', async () => {
    await rejects(body({ deductionPaise: 5_481_000 }), /deduction must be less/);
    await rejects(body({ deductionPaise: -5 }), /Invalid deduction/);
    await rejects(body({ deductionPaise: 'lots' }), /Invalid deduction/);
  });
  it('the PAN and cash rules use what is actually paid (after the deduction)', async () => {
    const items = [it1({ grossWtMg: 20_000, ratePaise: 1_050_000 })]; // Rs 2,10,000 before deduction
    await rejects(body({ items, paymentMode: 'upi_bank' }), /PAN is mandatory/);
    await ok(body({ items, paymentMode: 'upi_bank', deductionPaise: 1_100_000 })); // less Rs 11,000 -> Rs 1,99,000: PAN not needed
    await rejects(body({ items, paymentMode: 'cash', pan: 'ABCDE1234F', deductionPaise: 100_000 }), /269ST/); // still Rs 2,09,000 cash
    await ok(body({ items, paymentMode: 'cash', pan: 'ABCDE1234F', deductionPaise: 1_100_000 }));          // Rs 1,99,000 cash is allowed
  });
});

describe('purchase request: ID proof', () => {
  it('Aadhaar: only the last 4 digits are accepted (the full number is never stored)', async () => {
    await rejects(body({ idProofNo: '123456789012' }), /only the last 4 digits/);
    await rejects(body({ idProofNo: '12' }), /last 4 digits/);
    expect(idProofError('aadhaar', '4821')).toBeNull();
  });
  it('other ID types', async () => {
    await rejects(body({ idProofType: 'pan', idProofNo: 'BAD' }), /PAN should look like/);
    await rejects(body({ idProofType: 'voter', idProofNo: '' }), /Enter the ID proof number/);
    await rejects(body({ idProofType: 'ration', idProofNo: 'X1234' }), /Choose the seller/);
    expect((await ok(body({ idProofType: 'voter', idProofNo: 'abc1234567' }))).purchase.id_proof_no).toBe('ABC1234567');
  });
  it('prints Aadhaar masked', () => expect(idProofDisplay('aadhaar', '4821')).toBe('Aadhaar: XXXX XXXX 4821'));
});

describe('purchase request: PAN above Rs 2,00,000', () => {
  const big = (rate: number) => body({ items: [it1({ grossWtMg: 20_000, ratePaise: rate })] }); // 20 g
  it('is required, and the bill is refused without it', async () => rejects(big(1_050_000), /PAN is mandatory/)); // ~Rs 2.1 lakh
  it('is accepted when given (and is remembered for the customer by the route)', async () => {
    const p = await ok({ ...big(1_050_000), pan: 'abcde1234f' }); expect(p.pan).toBe('ABCDE1234F');
  });
  it('a registered seller\'s PAN is taken from the GSTIN', async () => {
    const p = await ok(big(1_050_000), cust({ gstin: '29AAGCR4375J1ZU', state_code: '29' })); expect(p.pan).toBe('AAGCR4375J');
  });
  it('is not required at or below Rs 2,00,000', async () => { await ok(body({ items: [it1({ grossWtMg: 19_047, ratePaise: 1_050_000 })] })); });
  it('rejects a malformed PAN', async () => rejects({ ...body(), pan: 'XYZ' }, /PAN format/));
});

describe('purchase request: cash rules (Sec 269ST / 40A(3))', () => {
  const cashBody = (rupees: number, extra = {}) => body({ paymentMode: 'cash', pan: 'ABCDE1234F', items: [it1({ grossWtMg: Math.round((rupees / 10500) * 1000), ratePaise: 1_050_000 })], ...extra });
  it('Rs 1,99,000 cash is allowed', async () => { await ok(cashBody(199_000)); });
  it('Rs 2,00,000 or more in cash is refused', async () => rejects(cashBody(210_000), /269ST/));
  it('part cash: only the cash part counts', async () => {
    const b = { ...cashBody(500_000), paymentMode: 'mixed' };
    await ok({ ...b, cashPaise: 15_000_000 });
    await rejects({ ...b, cashPaise: 20_000_000 }, /269ST/);
    await rejects({ ...b, cashPaise: null }, /cash amount/);
  });
  it('cash already paid to the same seller the same day is added up', async () => {
    await rejects(cashBody(61_000), /269ST/, cust(), [{ cash_paise: 14_000_000 }]); // 1.4 lakh earlier + ~61k = over 2 lakh
    await ok(cashBody(50_000), cust(), [{ cash_paise: 14_000_000 }]);              // 1.4 lakh + ~50k = 1.9 lakh, still allowed
    await ok(cashBody(59_000), cust(), [{ cash_paise: 14_000_000 }]);              // 1.4 lakh + ~59k = 1.99 lakh, still allowed
  });
  it('editing a bill does not count itself twice', async () => {
    const { client, calls } = fake(cust(), []);
    await parsePurchaseRequest(client, cashBody(50_000), 'edit-id');
    expect(calls.find((c) => c.table === 'purchases')?.neq).toEqual(['id', 'edit-id']);
  });
  it('bank / UPI / cheque / adjusted never trigger the cash check', async () => {
    for (const m of ['upi_bank', 'cheque', 'adjusted']) await ok(body({ paymentMode: m, pan: 'ABCDE1234F', items: [it1({ grossWtMg: 100_000 })] }), cust(), [{ cash_paise: 19_900_000 }]);
  });
});

describe('purchase request: bad input', () => {
  it('seller / date / items / payment / item fields', async () => {
    await rejects(body(), /Seller not found/, null as never);
    await rejects(body({ purchaseDate: '11-12-2026' }), /Invalid purchase date/);
    await rejects(body({ items: [] }), /Add between 1 and 40/);
    await rejects(body({ paymentMode: 'barter' }), /how the seller was paid/);
    await rejects(body({ items: [it1({ metal: 'brass' })] }), /Invalid item/);
    await rejects(body({ items: [it1({ rateBasis: 'weird' })] }), /Invalid item/);
    await rejects(body({ items: [it1({ lessWtMg: -5 })] }), /Invalid stone/);
    await rejects(body({ items: [it1({ lessWtMg: 5220 })] }), /less than the gross/);
    await rejects(body({ items: [it1({ purityBp: 10_001 })] }), /purity/);
    await rejects(body({ items: [it1({ name: '' })] }), /item name/);
  });
});
