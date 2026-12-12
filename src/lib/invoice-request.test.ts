import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseInvoiceRequest } from './invoice-request';

const fake = (customer: Record<string, unknown> | null) =>
  ({ from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: customer }) }) }) }) }) as unknown as SupabaseClient;
const item = (amountPaise: number) => ({ metal: 'gold', mode: 'total_weight', hsn: '7113', name: 'RING', purity: '91.6', grossWtMg: 5220, netWtMg: 5220, ratePaise: null, amountPaise });
const body = (amountPaise: number, extra = {}) => ({ customerId: 'c1', invoiceDate: '2026-02-01', items: [item(amountPaise)], ...extra });
const cust = (over = {}) => ({ id: 'c1', name: 'A', address: 'Kalyan', phone: null, pan: null, gstin: null, state_code: '27', ...over });

describe('invoice request: recipient GST details', () => {
  it('unregistered buyer: snapshot has State code 27 and no GSTIN', async () => {
    const p = await parseInvoiceRequest(fake(cust()), body(6_000_000));
    if ('error' in p) throw new Error(p.error);
    expect(p.invoice).toMatchObject({ customer_gstin: '', customer_state_code: '27' });
  });
  it('registered buyer: GSTIN + state stored, PAN taken from the GSTIN (so a 3 lakh bill needs nothing extra)', async () => {
    const p = await parseInvoiceRequest(fake(cust({ gstin: '29AAGCR4375J1ZU', state_code: '29' })), body(30_000_000));
    if ('error' in p) throw new Error(p.error);
    expect(p.invoice).toMatchObject({ customer_gstin: '29AAGCR4375J1ZU', customer_state_code: '29', customer_pan: 'AAGCR4375J' });
  });
  it('still demands PAN above Rs 2,00,000 for an unregistered buyer', async () => {
    const p = await parseInvoiceRequest(fake(cust()), body(30_000_000));
    expect(p).toMatchObject({ error: expect.stringMatching(/PAN is mandatory/) });
  });
  it('rejects bad GSTIN, state/GSTIN mismatch and PAN/GSTIN mismatch', async () => {
    expect(await parseInvoiceRequest(fake(cust({ gstin: '29AAGCR4375J1ZX', state_code: '29' })), body(6_000_000))).toMatchObject({ error: expect.stringMatching(/check digit/) });
    expect(await parseInvoiceRequest(fake(cust({ gstin: '29AAGCR4375J1ZU', state_code: '27' })), body(6_000_000))).toMatchObject({ error: expect.stringMatching(/does not match the first two digits/) });
    expect(await parseInvoiceRequest(fake(cust({ gstin: '29AAGCR4375J1ZU', state_code: '29' })), body(6_000_000, { pan: 'ABCDE1234F' }))).toMatchObject({ error: expect.stringMatching(/PAN does not match/) });
  });
  it('rejects an unknown state code', async () => {
    expect(await parseInvoiceRequest(fake(cust({ state_code: '99' })), body(6_000_000))).toMatchObject({ error: expect.stringMatching(/state is invalid/) });
  });
});
