import { ALL_PURCHASE_COPIES, renderPurchaseHtml, type PdfPurchase, type PurchaseCopy } from './purchase-html';
import { htmlToPdf } from './pdf';
import type { PaymentMode } from './purchase-meta';

/** A purchase as stored in the database: select('*, purchase_items(*)'). */
export interface PurchaseRow {
  purchase_no: string; purchase_date: string; status: string;
  seller_name: string; seller_address: string; seller_phone: string | null; seller_pan: string | null;
  id_proof_type: string; id_proof_no: string;
  subtotal_paise: number; roundoff_paise: number; total_paise: number;
  deduction_paise?: number | null; deduction_label?: string | null; // 0006 (absent on a database that has not run it yet)
  payment_mode: string; cash_paise: number; payment_ref: string | null;
  purchase_items: {
    sr: number; item_name: string; metal: string; purity_bp: number; gross_wt_mg: number; less_wt_mg: number; net_wt_mg: number;
    fine_wt_mg: number; rate_basis: string; rate_paise: number; amount_paise: number;
  }[];
}

export function rowToPdfPurchase(row: PurchaseRow): PdfPurchase {
  const items = [...row.purchase_items].sort((a, b) => a.sr - b.sr);
  return {
    purchaseNo: row.purchase_no, purchaseDate: row.purchase_date, sellerName: row.seller_name, sellerAddress: row.seller_address,
    sellerPhone: row.seller_phone || null, sellerPan: row.seller_pan || null, idProofType: row.id_proof_type, idProofNo: row.id_proof_no,
    items: items.map((i) => ({
      name: i.item_name, metal: i.metal, purityBp: i.purity_bp, grossWtMg: i.gross_wt_mg, lessWtMg: i.less_wt_mg, netWtMg: i.net_wt_mg,
      fineWtMg: i.fine_wt_mg, rateBasis: i.rate_basis === 'pure' ? 'pure' : 'purity', ratePaise: i.rate_paise, amountPaise: i.amount_paise,
    })),
    subtotalPaise: row.subtotal_paise, deductionPaise: row.deduction_paise ?? 0, deductionLabel: row.deduction_label ?? '',
    roundOffPaise: row.roundoff_paise, totalPaise: row.total_paise,
    paymentMode: row.payment_mode as PaymentMode, cashPaise: row.cash_paise, paymentRef: row.payment_ref || null,
    cancelled: row.status === 'cancelled',
  };
}

export async function buildPurchasePdf(row: PurchaseRow, opts: { copies?: PurchaseCopy[] } = {}): Promise<Uint8Array> {
  const p = rowToPdfPurchase(row);
  return htmlToPdf(renderPurchaseHtml(p, opts.copies ?? ['seller']), { footerLabel: `Purchase Bill ${p.purchaseNo}${p.cancelled ? ' (CANCELLED)' : ''}` });
}

export const parsePurchaseCopies = (v: string | null): PurchaseCopy[] => (v === 'all' ? ALL_PURCHASE_COPIES : ['seller']);
