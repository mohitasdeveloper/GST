import type { SupabaseClient } from '@supabase/supabase-js';
import { PAN_REGEX, requiresPan } from './calc';
import { gstinError, panFromGstin } from './gstin';
import { LIMITS } from './invoice-calc';
import {
  CASH_LIMIT_PAISE, cashPartOf, computePurchase, type PurchaseItemInput, type RateBasis,
} from './purchase-calc';
import { DEFAULT_DEDUCTION_LABEL, idProofError, isPaymentMode } from './purchase-meta';

const METALS = ['gold', 'silver', 'other'];
const int = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export type ParsedPurchase =
  | { error: string; status: number }
  | { customer: { id: string; pan: string | null }; pan: string; purchase: Record<string, unknown>; items: Record<string, unknown>[] };

/** Validates a create/edit request and recalculates EVERYTHING on the server (the browser's numbers are never trusted).
 *  `excludeId` = the purchase being edited, so it is not counted twice in the same-day cash total. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function parsePurchaseRequest(supabase: SupabaseClient, body: any, excludeId?: string): Promise<ParsedPurchase> {
  const fail = (error: string, status = 400) => ({ error, status });
  const date = String(body?.purchaseDate ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return fail('Invalid purchase date');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 40) return fail('Add between 1 and 40 items');

  const items: PurchaseItemInput[] = [];
  for (const x of body.items) {
    if (!METALS.includes(x?.metal) || (x?.rateBasis !== 'purity' && x?.rateBasis !== 'pure')) return fail('Invalid item');
    const less = int(x.lessWtMg ?? 0, LIMITS.weightMg);
    if (less === null) return fail('Invalid stone / other weight');
    items.push({
      name: String(x.name ?? '').trim().slice(0, 80), metal: x.metal, purityBp: int(x.purityBp, 10_000) || null,
      grossWtMg: int(x.grossWtMg, LIMITS.weightMg), lessWtMg: less,
      rateBasis: x.rateBasis as RateBasis, ratePaise: int(x.ratePaise, LIMITS.ratePaise),
    });
  }
  const deduction = int(body.deductionPaise ?? 0, LIMITS.amountPaise);
  if (deduction === null) return fail('Invalid deduction');
  const result = computePurchase(items, deduction);
  if ('error' in result) return fail(result.error);
  const { lines, totals } = result;

  const { data: customer } = await supabase.from('customers').select('*').eq('id', String(body.customerId ?? '')).single();
  if (!customer) return fail('Seller not found - choose a customer');

  // ID proof of the seller (Aadhaar: last 4 digits only)
  const idType = String(body.idProofType ?? ''), idNo = String(body.idProofNo ?? '').trim().toUpperCase();
  const idErr = idProofError(idType, idNo);
  if (idErr) return fail(idErr);

  // PAN: the seller's PAN is mandatory above Rs 2,00,000 (Rule 114B). A GSTIN already contains the PAN.
  const gstin = String(customer.gstin ?? '').trim().toUpperCase();
  if (gstin && gstinError(gstin)) return fail('This customer\'s GSTIN is invalid - open the customer and correct it');
  const pan = String(body.pan ?? customer.pan ?? (gstin ? panFromGstin(gstin) : '')).trim().toUpperCase();
  if (requiresPan(totals.totalPaise) && !PAN_REGEX.test(pan)) return fail('Seller\'s PAN is mandatory above ₹2,00,000');
  if (pan && !PAN_REGEX.test(pan)) return fail('PAN format is invalid');

  // Payment, and the cash rules
  if (!isPaymentMode(body.paymentMode)) return fail('Choose how the seller was paid');
  const cash = cashPartOf(body.paymentMode, totals.totalPaise, int(body.cashPaise, LIMITS.amountPaise));
  if (typeof cash !== 'number') return fail(cash.error);
  if (cash > 0) {
    const { data: sameDay } = await supabase.from('purchases').select('cash_paise')
      .eq('customer_id', customer.id).eq('purchase_date', date).eq('status', 'active').neq('id', excludeId ?? NIL_UUID);
    const dayCash = cash + (sameDay ?? []).reduce((s: number, r: { cash_paise: number }) => s + Number(r.cash_paise), 0);
    if (dayCash >= CASH_LIMIT_PAISE) {
      return fail('Cash of ₹2,00,000 or more to one person in a day is not allowed (Section 269ST). Pay part or all by UPI / bank transfer / cheque.');
    }
  }

  return {
    customer: { id: customer.id, pan: customer.pan }, pan,
    purchase: {
      purchase_date: date, customer_id: customer.id, seller_name: customer.name, seller_address: customer.address,
      seller_phone: customer.phone ?? '', seller_pan: pan, id_proof_type: idType, id_proof_no: idNo,
      subtotal_paise: totals.subtotalPaise, deduction_paise: totals.deductionPaise,
      deduction_label: totals.deductionPaise > 0 ? String(body.deductionLabel ?? '').trim().slice(0, 40) || DEFAULT_DEDUCTION_LABEL : '',
      roundoff_paise: totals.roundOffPaise, total_paise: totals.totalPaise,
      payment_mode: body.paymentMode, cash_paise: cash, payment_ref: String(body.paymentRef ?? '').trim().slice(0, 60),
    },
    items: items.map((it, i) => ({
      sr: i + 1, item_name: it.name, metal: it.metal, purity_bp: it.purityBp, gross_wt_mg: it.grossWtMg, less_wt_mg: it.lessWtMg ?? 0,
      net_wt_mg: lines[i].netWtMg, fine_wt_mg: lines[i].fineWtMg, rate_basis: it.rateBasis, rate_paise: it.ratePaise,
      amount_paise: lines[i].amountPaise,
    })),
  };
}
