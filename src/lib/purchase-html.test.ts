import { describe, it, expect } from 'vitest';
import { PURCHASE, SHOP } from '../config/shop';
import { computePurchase, type PurchaseItemInput } from './purchase-calc';
import { ALL_PURCHASE_COPIES, renderPurchaseHtml, type PdfPurchase } from './purchase-html';
import { rowToPdfPurchase, type PurchaseRow } from './purchase-pdf';

const items: PurchaseItemInput[] = [
  { name: 'RING', metal: 'gold', purityBp: 9160, grossWtMg: 5220, lessWtMg: 0, rateBasis: 'purity', ratePaise: 1_050_000 },
  { name: 'BANGLE (STONE STUDDED)', metal: 'gold', purityBp: 8730, grossWtMg: 12_480, lessWtMg: 640, rateBasis: 'pure', ratePaise: 1_180_000 },
];
const r = computePurchase(items);
if ('error' in r) throw new Error(r.error);
const base: PdfPurchase = {
  purchaseNo: 'PB-007', purchaseDate: '2026-12-11', sellerName: 'KAVITA VIJAY PRASAD', sellerAddress: 'Shivaji Nagar, Waldhuni\nKalyan - 421306',
  sellerPhone: '9820012345', sellerPan: null, idProofType: 'aadhaar', idProofNo: '4821',
  items: items.map((it, i) => ({ name: it.name, metal: it.metal, purityBp: it.purityBp!, grossWtMg: it.grossWtMg!, lessWtMg: it.lessWtMg ?? 0,
    netWtMg: r.lines[i].netWtMg, fineWtMg: r.lines[i].fineWtMg, rateBasis: it.rateBasis, ratePaise: it.ratePaise!, amountPaise: r.lines[i].amountPaise })),
  subtotalPaise: r.totals.subtotalPaise, deductionPaise: 0, deductionLabel: '', roundOffPaise: r.totals.roundOffPaise, totalPaise: r.totals.totalPaise,
  paymentMode: 'upi_bank', cashPaise: 0, paymentRef: 'UTR 4182', cancelled: false,
};
const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('purchase bill: what it must and must not say', () => {
  const out = text(renderPurchaseHtml(base));
  it('is a PURCHASE BILL, not a tax invoice, and shows no GST', () => {
    expect(out).toContain('PURCHASE BILL'); expect(out).not.toContain('TAX INVOICE');
    for (const gst of ['CGST', 'SGST', 'IGST', 'HSN', 'Reverse Charge', 'Place of Supply']) expect(out, gst).not.toContain(gst);
    expect(out).toContain(PURCHASE.notice);
  });
  it('has the shop details, bill number and date', () => {
    expect(out).toContain(`GSTIN: ${SHOP.gstin}`); expect(out).toContain('Purchase Bill No.: PB-007'); expect(out).toContain('Date: 11/12/2026');
  });
  it('seller details with the Aadhaar masked to the last 4 digits', () => {
    expect(out).toContain('KAVITA VIJAY PRASAD'); expect(out).toContain('Mob.: 9820012345');
    expect(out).toContain('Aadhaar: XXXX XXXX 4821'); expect(out).not.toMatch(/\d{12}/);
  });
  it('item columns: gross, less, net, purity, fine, rate with its basis, amount', () => {
    for (const h of ['Gross Wt', 'Less (stone / other)', 'Net Wt', 'Purity', 'Fine Wt', 'Rate per GMS', 'Amount']) expect(out).toContain(h);
    expect(out).toContain('12.480 GMS'); expect(out).toContain('0.640 GMS'); expect(out).toContain('11.840 GMS');
    expect(out).toContain('87.3%'); expect(out).toContain('10.336 GMS'); expect(out).toContain('on fine wt'); expect(out).toContain('on net wt');
    expect(out).toContain('54,810.00'); expect(out).toContain('1,21,964.80');
  });
  it('total, round off and amount in words', () => {
    expect(54_810_00 + 121_964_80 + 20).toBe(r.totals.totalPaise); // the printed column really adds up: 54,810.00 + 1,21,964.80 + 0.20
    expect(out).toContain('Total Purchase Value (In Figure): ₹ 1,76,775.00');
    expect(out).toContain('One Lakh Seventy Six Thousand Seven Hundred Seventy Five Rupees Only.');
    expect(out).toContain('0.20'); // round off
  });
  it('seller declaration, both signatures, and NO QR / public link', () => {
    expect(out).toContain("Seller's Declaration"); expect(out).toContain(PURCHASE.declaration);
    expect(out).toContain("Seller's Signature / Thumb Impression"); expect(out).toMatch(/For LAXMI JEWELLERS.*Authorised Signatory/);
    const html = renderPurchaseHtml(base);
    expect(html).not.toContain('<svg'); expect(html).not.toContain('Scan to view'); expect(html).not.toContain('/b/');
  });
});

describe('purchase bill: deduction line', () => {
  const withDed = (o: Partial<PdfPurchase> = {}) => text(renderPurchaseHtml({ ...base, deductionPaise: 100_000, deductionLabel: 'Melting / testing charges', roundOffPaise: 20, totalPaise: base.subtotalPaise - 100_000 + 20, ...o }));
  it('prints its own line, as a minus, between the items and the round off', () => {
    const out = withDed();
    expect(out).toContain('Less: Melting / testing charges'); expect(out).toContain('-1,000.00');
    expect(out.indexOf('Less: Melting')).toBeGreaterThan(out.indexOf('1,21,964.80'));
    expect(out.indexOf('Less: Melting')).toBeLessThan(out.indexOf('Round off'));
  });
  it('the printed column adds up: items - deduction + round off = total', () => {
    const out = withDed(); const total = base.subtotalPaise - 100_000 + 20;
    expect(54_810_00 + 121_964_80 - 100_000 + 20).toBe(total);
    expect(out).toContain('Total Purchase Value (In Figure): ₹ 1,75,775.00');
    expect(out).toContain('One Lakh Seventy Five Thousand Seven Hundred Seventy Five Rupees Only.');
  });
  it('uses the default name if the stored one is empty, and prints nothing when there is no deduction', () => {
    expect(withDed({ deductionLabel: '' })).toContain('Less: Melting / testing charges');
    expect(text(renderPurchaseHtml(base))).not.toContain('Less:');
  });
  it('the name is escaped', () => expect(renderPurchaseHtml({ ...base, deductionPaise: 100, deductionLabel: '<b>x</b>' })).not.toContain('<b>x</b>'));
  it('database row without the 0006 columns still prints (older database)', () => {
    const row = { purchase_no: 'PB-1', purchase_date: '2026-12-11', status: 'active', seller_name: 'S', seller_address: 'K', seller_phone: null, seller_pan: null,
      id_proof_type: 'other', id_proof_no: 'XYZ123', subtotal_paise: 100_000, roundoff_paise: 0, total_paise: 100_000, payment_mode: 'upi_bank', cash_paise: 0, payment_ref: null,
      purchase_items: [{ sr: 1, item_name: 'A', metal: 'gold', purity_bp: 9160, gross_wt_mg: 1000, less_wt_mg: 0, net_wt_mg: 1000, fine_wt_mg: 916, rate_basis: 'purity', rate_paise: 100_000, amount_paise: 100_000 }] } as PurchaseRow;
    expect(rowToPdfPurchase(row)).toMatchObject({ deductionPaise: 0, deductionLabel: '' });
    expect(rowToPdfPurchase({ ...row, deduction_paise: 5_000, deduction_label: 'Testing' })).toMatchObject({ deductionPaise: 5_000, deductionLabel: 'Testing' });
  });
});

describe('purchase bill: payment lines', () => {
  const pay = (o: Partial<PdfPurchase>) => text(renderPurchaseHtml({ ...base, ...o }));
  it('each payment mode reads correctly', () => {
    expect(pay({ paymentMode: 'cash', cashPaise: base.totalPaise, paymentRef: null })).toContain('Paid in cash: ₹ 1,76,775.00');
    expect(pay({})).toContain('Paid by UPI / bank transfer: ₹ 1,76,775.00 Reference: UTR 4182');
    expect(pay({ paymentMode: 'cheque', paymentRef: '000123' })).toContain('Paid by cheque: ₹ 1,76,775.00 Cheque no.: 000123');
    expect(pay({ paymentMode: 'adjusted', paymentRef: 'Q4-030' })).toContain('Adjusted against purchase of new jewellery: ₹ 1,76,775.00 New invoice no.: Q4-030');
    const m = pay({ paymentMode: 'mixed', cashPaise: 1_000_000, paymentRef: 'UPI 77' });
    expect(m).toContain('Paid in cash: ₹ 10,000.00'); expect(m).toContain('Balance by UPI / bank / cheque: ₹ 1,66,775.00');
  });
});

describe('purchase bill: copies, cancellation, safety, database rows', () => {
  it("Seller's copy by default; both copies on request", () => {
    const one = renderPurchaseHtml(base);
    expect(one).toContain("SELLER'S COPY"); expect(one).not.toContain('SHOP COPY');
    const both = renderPurchaseHtml(base, ALL_PURCHASE_COPIES);
    expect(both).toContain("SELLER'S COPY"); expect(both).toContain('SHOP COPY'); expect(both.match(/class="copy"/g)?.length).toBe(2);
  });
  it('CANCELLED watermark on every copy', () => {
    expect(renderPurchaseHtml({ ...base, cancelled: true }, ALL_PURCHASE_COPIES).match(/class="wm"/g)?.length).toBe(2);
    expect(renderPurchaseHtml(base)).not.toContain('class="wm"');
  });
  it('escapes everything typed by a person', () => {
    const html = renderPurchaseHtml({ ...base, sellerName: '<img src=x onerror=alert(1)>', paymentRef: '"><script>1</script>', idProofNo: '<b>' });
    expect(html).not.toContain('<img src=x'); expect(html).not.toContain('<script>1</script>'); expect(html).toContain('&lt;img src=x');
  });
  it('maps a stored database row to the printed bill', () => {
    const row: PurchaseRow = {
      purchase_no: 'PB-002', purchase_date: '2026-12-11', status: 'cancelled', seller_name: 'S', seller_address: 'K', seller_phone: null, seller_pan: 'ABCDE1234F',
      id_proof_type: 'voter', id_proof_no: 'ABC1234567', subtotal_paise: 200_000, roundoff_paise: 0, total_paise: 200_000, payment_mode: 'mixed', cash_paise: 50_000, payment_ref: null,
      purchase_items: [{ sr: 2, item_name: 'B', metal: 'silver', purity_bp: 9250, gross_wt_mg: 2000, less_wt_mg: 0, net_wt_mg: 2000, fine_wt_mg: 1850, rate_basis: 'pure', rate_paise: 100_000, amount_paise: 185_000 },
                        { sr: 1, item_name: 'A', metal: 'gold', purity_bp: 9160, gross_wt_mg: 1000, less_wt_mg: 0, net_wt_mg: 1000, fine_wt_mg: 916, rate_basis: 'purity', rate_paise: 15_000, amount_paise: 15_000 }],
    };
    const p = rowToPdfPurchase(row);
    expect(p.items.map((i) => i.name)).toEqual(['A', 'B']); // sorted by serial
    expect(p).toMatchObject({ cancelled: true, sellerPhone: null, sellerPan: 'ABCDE1234F', paymentMode: 'mixed', cashPaise: 50_000, paymentRef: null });
    expect(p.items[1].rateBasis).toBe('pure');
  });
});
