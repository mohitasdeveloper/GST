import { DEFAULT_HSN } from '../config/shop';
import type { Mode } from './calc';
import type { Metal } from './invoice-calc';
import { formatUnits } from './num';

export interface FormItem {
  key: string; name: string; metal: Metal; purity: string; hsn: string; gross: string;
  mode: Mode; net: string; rate: string; amount: string;
}
export interface InitialForm { customerId: string | null; items: FormItem[]; date?: string; pan?: string }

let seq = 0;
export const blankItem = (): FormItem => ({
  key: `i${++seq}-${Date.now()}`, name: '', metal: 'gold', purity: '91.6', hsn: DEFAULT_HSN, gross: '',
  mode: 'total_weight', net: '', rate: '', amount: '',
});

/** Saved invoice_items row -> form item. Uses the originally typed inputs so re-saving never shifts a paisa. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rowToFormItem(r: any, key: string): FormItem {
  const typed = (r.inputs ?? {}) as { netWtMg?: number | null; ratePaise?: number | null; amountPaise?: number | null };
  const mode = r.input_mode as Mode;
  return {
    key, name: r.item_name, metal: r.metal, purity: r.purity ?? '', hsn: r.hsn, mode,
    gross: r.gross_wt_mg === r.net_wt_mg ? '' : formatUnits(r.gross_wt_mg, 3),
    net: mode === 'total_rate' ? '' : formatUnits(typed.netWtMg ?? r.net_wt_mg, 3),
    rate: mode === 'total_weight' ? '' : formatUnits(typed.ratePaise ?? r.rate_paise, 2),
    amount: mode === 'weight_rate' ? '' : formatUnits(typed.amountPaise ?? r.amount_paise, 2),
  };
}
