// Purchase bills (old jewellery bought from the public). Same exact-integer rules as invoices:
// money = paise, weight = milligrams, purity = basis points (91.6% = 9160). No floats anywhere.
// No GST: an individual selling old jewellery is not making a supply in the course of business.
import { divRound } from './calc';
import { LIMITS, type Metal } from './invoice-calc';
import { formatUnits, parseUnits } from './num';

/** 'purity' = the rate is for the item as tested (amount = net wt x rate)
 *  'pure'   = the rate is for 100% pure metal (amount = fine wt x rate, fine wt = net wt x purity) */
export type RateBasis = 'purity' | 'pure';

export interface PurchaseItemInput {
  name: string; metal: Metal; purityBp: number | null;
  grossWtMg: number | null; lessWtMg: number | null; rateBasis: RateBasis; ratePaise: number | null;
}
export interface PurchaseLine { netWtMg: number; fineWtMg: number; amountPaise: number }
/** subtotal = sum of the items; total = subtotal - deduction + round off (a whole number of rupees). */
export interface PurchaseTotals { subtotalPaise: number; deductionPaise: number; roundOffPaise: number; totalPaise: number }

/** Sec 269ST: nobody may receive Rs 2,00,000 or more in cash on a day / in a transaction. We refuse to record it. */
export const CASH_LIMIT_PAISE = 200_000 * 100;
/** Sec 40A(3): cash paid to one person above Rs 10,000 in a day can be disallowed as a business expense. We warn. */
export const CASH_WARN_PAISE = 10_000 * 100;

/** "91.6" -> 9160. null if blank, not a number, zero or above 100%. */
export function purityToBp(s: string): number | null {
  const v = parseUnits(s, 2);
  return v !== null && v > 0 && v <= 10_000 ? v : null;
}
/** 9160 -> "91.6", 7500 -> "75", 10000 -> "100" */
export const formatPurity = (bp: number): string => formatUnits(bp, 2).replace(/\.?0+$/, '');

export const roundToRupee = (paise: number) => Math.floor((paise + 50) / 100) * 100;

export function lineOfPurchase(i: PurchaseItemInput): PurchaseLine | null {
  if (!i.grossWtMg || !i.ratePaise || !i.purityBp) return null;
  const netWtMg = i.grossWtMg - (i.lessWtMg ?? 0);
  if (netWtMg <= 0) return null;
  const fineWtMg = divRound(netWtMg * i.purityBp, 10_000);
  const amountPaise = divRound((i.rateBasis === 'pure' ? fineWtMg : netWtMg) * i.ratePaise, 1000);
  return { netWtMg, fineWtMg, amountPaise };
}

export type PurchaseComputed = { error: string } | { lines: PurchaseLine[]; totals: PurchaseTotals };

/** `deductionPaise` = optional melting / testing / refining charges taken off the item total. */
export function computePurchase(items: PurchaseItemInput[], deductionPaise = 0): PurchaseComputed {
  if (!items.length) return { error: 'Add at least one item' };
  const lines: PurchaseLine[] = [];
  for (let k = 0; k < items.length; k++) {
    const it = items[k], n = k + 1;
    if (!it.name.trim()) return { error: `Item ${n}: enter the item name` };
    if (!it.purityBp) return { error: `Item ${n}: enter the purity (1 to 100)` };
    if (!it.grossWtMg) return { error: `Item ${n}: enter the gross weight` };
    if ((it.lessWtMg ?? 0) >= it.grossWtMg) return { error: `Item ${n}: stone / other weight must be less than the gross weight` };
    if (!it.ratePaise) return { error: `Item ${n}: enter the rate per gram` };
    const l = lineOfPurchase(it);
    if (!l || l.amountPaise <= 0) return { error: `Item ${n}: the amount works out to zero - check weight and rate` };
    if (l.amountPaise > LIMITS.amountPaise) return { error: `Item ${n}: amount is too large - check weight and rate` };
    lines.push(l);
  }
  const subtotalPaise = lines.reduce((s, l) => s + l.amountPaise, 0);
  if (!Number.isSafeInteger(deductionPaise) || deductionPaise < 0) return { error: 'The deduction must be an amount of 0 or more' };
  if (deductionPaise >= subtotalPaise) return { error: 'The deduction must be less than the total of the items' };
  const payablePaise = subtotalPaise - deductionPaise;
  const totalPaise = roundToRupee(payablePaise);
  if (totalPaise <= 0) return { error: 'The bill total is too small' };
  return { lines, totals: { subtotalPaise, deductionPaise, roundOffPaise: totalPaise - payablePaise, totalPaise } };
}

/** Cash part of a payment. 'mixed' needs an explicit cash amount strictly between 0 and the total. */
export function cashPartOf(mode: string, totalPaise: number, typedCashPaise: number | null): number | { error: string } {
  if (mode === 'cash') return totalPaise;
  if (mode === 'upi_bank' || mode === 'cheque' || mode === 'adjusted') return 0;
  if (mode === 'mixed') {
    if (!typedCashPaise || typedCashPaise <= 0 || typedCashPaise >= totalPaise) return { error: 'Part cash: enter the cash amount (more than 0 and less than the total)' };
    return typedCashPaise;
  }
  return { error: 'Choose how the seller was paid' };
}
