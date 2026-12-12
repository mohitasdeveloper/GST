import type { SupabaseClient } from '@supabase/supabase-js';
import { isStateCode } from '../config/states';
import { PAN_REGEX, requiresPan, type Mode } from './calc';
import { gstinError, panFromGstin } from './gstin';
import { LIMITS, computeInvoice, particulars, type ItemInput, type Metal } from './invoice-calc';

const METALS = ['gold', 'silver', 'other'], MODES = ['weight_rate', 'total_weight', 'total_rate'];
const int = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null;

export type ParsedRequest =
  | { error: string; status: number }
  | { date: string; customer: { id: string; pan: string | null }; pan: string; invoice: Record<string, unknown>; items: Record<string, unknown>[] };

/** Validates a create/edit request and recalculates EVERYTHING on the server (the browser's numbers are never trusted). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function parseInvoiceRequest(supabase: SupabaseClient, body: any): Promise<ParsedRequest> {
  const fail = (error: string, status = 400) => ({ error, status });
  const date = String(body?.invoiceDate ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return fail('Invalid invoice date');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 40) return fail('Add between 1 and 40 items');

  const items: ItemInput[] = [];
  for (const x of body.items) {
    if (!METALS.includes(x?.metal) || !MODES.includes(x?.mode)) return fail('Invalid item');
    if (!/^\d{4,8}$/.test(String(x.hsn ?? ''))) return fail('HSN must be 4-8 digits');
    items.push({
      name: String(x.name ?? '').trim().slice(0, 80), metal: x.metal as Metal, purity: String(x.purity ?? '').trim().slice(0, 10),
      hsn: String(x.hsn), grossWtMg: int(x.grossWtMg, LIMITS.weightMg), mode: x.mode as Mode,
      netWtMg: int(x.netWtMg, LIMITS.weightMg), ratePaise: int(x.ratePaise, LIMITS.ratePaise), amountPaise: int(x.amountPaise, LIMITS.amountPaise),
    });
  }
  const result = computeInvoice(items);
  if ('error' in result) return fail(result.error);
  const { lines, grossMg, totals } = result;

  const { data: customer } = await supabase.from('customers').select('*').eq('id', String(body.customerId ?? '')).single();
  if (!customer) return fail('Customer not found');

  // Rule 46(d)/(e): the bill prints the buyer's GSTIN (if registered) and State + State code (always)
  const gstin = String(customer.gstin ?? '').trim().toUpperCase();
  if (gstin) { const g = gstinError(gstin); if (g) return fail(`Customer GSTIN: ${g}`); }
  const stateCode = String(customer.state_code ?? '27');
  if (!isStateCode(stateCode)) return fail('Customer state is invalid - open the customer and choose a state');
  if (gstin && gstin.slice(0, 2) !== stateCode) return fail('Customer state does not match the first two digits of the GSTIN');

  // a registered buyer's PAN is part of the GSTIN, so it is filled in automatically
  const pan = String(body.pan ?? customer.pan ?? (gstin ? panFromGstin(gstin) : '')).trim().toUpperCase();
  if (requiresPan(totals.totalPaise) && !PAN_REGEX.test(pan)) return fail('PAN is mandatory for invoices above ₹2,00,000');
  if (pan && !PAN_REGEX.test(pan)) return fail('PAN format is invalid');
  if (gstin && pan && pan !== panFromGstin(gstin)) return fail('PAN does not match the customer GSTIN');

  return {
    date, customer: { id: customer.id, pan: customer.pan }, pan,
    invoice: {
      invoice_date: date, customer_id: customer.id, customer_name: customer.name, customer_address: customer.address,
      customer_phone: customer.phone ?? '', customer_pan: pan, customer_gstin: gstin, customer_state_code: stateCode, taxable_paise: totals.taxablePaise, cgst_paise: totals.cgstPaise,
      sgst_paise: totals.sgstPaise, roundoff_paise: totals.roundOffPaise, total_paise: totals.totalPaise,
    },
    items: items.map((it, i) => ({
      sr: i + 1, item_name: it.name, particulars: particulars(it), metal: it.metal, purity: it.purity, hsn: it.hsn,
      gross_wt_mg: grossMg[i], net_wt_mg: lines[i].netWtMg, rate_paise: lines[i].ratePaise, taxable_paise: lines[i].taxablePaise,
      cgst_paise: lines[i].cgstPaise, sgst_paise: lines[i].sgstPaise, amount_paise: lines[i].amountPaise, input_mode: it.mode,
      inputs: { netWtMg: it.netWtMg, ratePaise: it.ratePaise, amountPaise: it.amountPaise }, // exactly what was typed, so edits re-calculate identically
    })),
  };
}
