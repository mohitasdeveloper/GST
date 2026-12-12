import { calcInvoice, calcLine, type LineResult, type Mode } from './calc';

export type Metal = 'gold' | 'silver' | 'other';
export interface ItemInput {
  name: string; metal: Metal; purity: string; hsn: string;
  grossWtMg: number | null; mode: Mode;
  netWtMg: number | null; ratePaise: number | null; amountPaise: number | null;
}
// Hard caps keep every intermediate product below 2^53 (exact integer maths)
export const LIMITS = { weightMg: 10_000_000, ratePaise: 100_000_000, amountPaise: 100_000_000_000 };

export const particulars = (i: Pick<ItemInput, 'name' | 'metal' | 'purity'>) =>
  [i.metal === 'other' ? '' : i.metal, i.name.trim(), i.purity.trim()].filter(Boolean).join(' ').toUpperCase();

export const inputsReady = (i: ItemInput) =>
  i.mode === 'weight_rate' ? !!i.netWtMg && !!i.ratePaise
  : i.mode === 'total_weight' ? !!i.netWtMg && !!i.amountPaise
  : !!i.ratePaise && !!i.amountPaise;

export const lineOf = (i: ItemInput): LineResult =>
  calcLine({ mode: i.mode, netWtMg: i.netWtMg ?? 0, ratePaise: i.ratePaise ?? 0, amountPaise: i.amountPaise ?? 0 });

export type Computed =
  | { error: string }
  | { lines: LineResult[]; grossMg: number[]; totals: ReturnType<typeof calcInvoice> };

export function computeInvoice(items: ItemInput[]): Computed {
  if (!items.length) return { error: 'Add at least one item' };
  const lines: LineResult[] = [], grossMg: number[] = [];
  for (let k = 0; k < items.length; k++) {
    const it = items[k], n = k + 1;
    if (!it.name.trim()) return { error: `Item ${n}: enter the item name` };
    if (!inputsReady(it)) return { error: `Item ${n}: fill the two inputs for the selected calculation` };
    const l = lineOf(it);
    if (l.netWtMg <= 0 || l.ratePaise <= 0 || l.amountPaise <= 0) return { error: `Item ${n}: weight, rate and total must be above zero` };
    const g = it.grossWtMg ?? l.netWtMg;
    if (g < l.netWtMg) return { error: `Item ${n}: gross weight is less than net weight` };
    lines.push(l); grossMg.push(g);
  }
  return { lines, grossMg, totals: calcInvoice(lines) };
}
