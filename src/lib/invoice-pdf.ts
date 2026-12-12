import { ALL_COPIES, renderInvoiceHtml, type CopyKind, type PdfInvoice } from './invoice-html';
import { htmlToPdf } from './pdf';
import { publicInvoiceUrl } from './public-token';
import { qrSvg } from './qr';

/** An invoice as stored in the database (select('*, invoice_items(*)')) or returned by get_invoice_by_token(). */
export interface InvoiceRow {
  invoice_no: string; invoice_date: string; status: string;
  customer_name: string; customer_address: string; customer_pan: string | null;
  customer_gstin?: string | null; customer_state_code?: string | null;
  taxable_paise: number; cgst_paise: number; sgst_paise: number; roundoff_paise: number; total_paise: number;
  public_token?: string | null;
  invoice_items: {
    sr: number; particulars: string; hsn: string; gross_wt_mg: number; net_wt_mg: number; rate_paise: number;
    taxable_paise: number; cgst_paise: number; sgst_paise: number; amount_paise: number;
  }[];
}

export function rowToPdfInvoice(row: InvoiceRow): PdfInvoice {
  const items = [...row.invoice_items].sort((a, b) => a.sr - b.sr);
  return {
    invoiceNo: row.invoice_no, invoiceDate: row.invoice_date, customerName: row.customer_name,
    customerAddress: row.customer_address, customerPan: row.customer_pan || null,
    customerGstin: row.customer_gstin || null, customerStateCode: row.customer_state_code || '27',
    cancelled: row.status === 'cancelled',
    items: items.map((i) => ({
      particulars: i.particulars, hsn: i.hsn, grossWtMg: i.gross_wt_mg, netWtMg: i.net_wt_mg, ratePaise: i.rate_paise,
      taxablePaise: i.taxable_paise, cgstPaise: i.cgst_paise, sgstPaise: i.sgst_paise, amountPaise: i.amount_paise,
    })),
    taxablePaise: row.taxable_paise, cgstPaise: row.cgst_paise, sgstPaise: row.sgst_paise,
    roundOffPaise: row.roundoff_paise, totalPaise: row.total_paise,
  };
}

/** The one place that turns a stored invoice into the PDF (used by the signed-in route and the public QR route). */
export async function buildInvoicePdf(row: InvoiceRow, opts: { baseUrl: string; copies?: CopyKind[] }): Promise<Uint8Array> {
  const inv = rowToPdfInvoice(row);
  const qrUrl = row.public_token ? publicInvoiceUrl(opts.baseUrl, row.public_token) : null;
  const html = renderInvoiceHtml(inv, { copies: opts.copies ?? ['original'], qrSvg: qrUrl ? await qrSvg(qrUrl) : null, qrUrl });
  return htmlToPdf(html, { footerLabel: `Invoice ${inv.invoiceNo}${inv.cancelled ? ' (CANCELLED)' : ''}` });
}

export const parseCopies = (v: string | null): CopyKind[] => (v === 'all' ? ALL_COPIES : ['original']);
