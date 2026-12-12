import { PURITIES } from '../config/shop';
import type { Metal } from './invoice-calc';
import { formatUnits } from './num';
import { formatPurity, type RateBasis } from './purchase-calc';
import type { IdType, PaymentMode } from './purchase-meta';

export interface PurchaseFormItem {
  key: string; name: string; metal: Metal; purity: string; gross: string; less: string; basis: RateBasis; rate: string;
}
export interface PurchaseInitial {
  customerId: string | null; date?: string; pan?: string; idType?: IdType; idNo?: string;
  mode?: PaymentMode; cash?: string; ref?: string; deduction?: string; deductionLabel?: string; items: PurchaseFormItem[];
}

let seq = 0;
export const blankPurchaseItem = (): PurchaseFormItem => ({
  key: `p${++seq}-${Date.now()}`, name: '', metal: 'gold', purity: PURITIES.gold[0], gross: '', less: '', basis: 'purity', rate: '',
});

/** Saved purchase_items row -> form item (every field is a typed input, so re-saving never shifts a paisa). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function purchaseRowToFormItem(r: any, key: string): PurchaseFormItem {
  return {
    key, name: r.item_name, metal: r.metal, purity: formatPurity(r.purity_bp), gross: formatUnits(r.gross_wt_mg, 3),
    less: r.less_wt_mg ? formatUnits(r.less_wt_mg, 3) : '', basis: r.rate_basis === 'pure' ? 'pure' : 'purity', rate: formatUnits(r.rate_paise, 2),
  };
}
