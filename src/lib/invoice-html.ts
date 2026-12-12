import { PLACE_OF_SUPPLY, SHOP } from '../config/shop';
import { stateName } from '../config/states';
import { BRAND } from './brand.generated';
import { GST_PER_MILLE, fmtINR } from './calc';
import { FONT_CSS } from './fonts.generated';
import { formatUnits } from './num';
import { rupeesInWords } from './words';

export interface PdfItem {
  particulars: string; hsn: string; grossWtMg: number; netWtMg: number; ratePaise: number;
  taxablePaise: number; cgstPaise: number; sgstPaise: number; amountPaise: number;
}
export interface PdfInvoice {
  invoiceNo: string; invoiceDate: string; // YYYY-MM-DD
  customerName: string; customerAddress: string; customerPan: string | null;
  customerGstin: string | null; customerStateCode: string;
  cancelled: boolean; items: PdfItem[];
  taxablePaise: number; cgstPaise: number; sgstPaise: number; roundOffPaise: number; totalPaise: number;
}

/** Rule 48(1) CGST Rules: invoices for goods are made in triplicate and each copy is marked. */
export type CopyKind = 'original' | 'duplicate' | 'triplicate';
export const COPY_LABEL: Record<CopyKind, string> = {
  original: 'ORIGINAL FOR RECIPIENT',
  duplicate: 'DUPLICATE FOR TRANSPORTER',
  triplicate: 'TRIPLICATE FOR SUPPLIER',
};
export const ALL_COPIES: CopyKind[] = ['original', 'duplicate', 'triplicate'];

export interface RenderOptions {
  /** Which copies to print, one page-set each. Default: the original only. */
  copies?: CopyKind[];
  /** Inline SVG of the QR code (see qr.ts). Omitted -> no QR block. */
  qrSvg?: string | null;
  /** The address the QR code opens; makes the QR and its caption tappable when the PDF is read on a phone. */
  qrUrl?: string | null;
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const br = (s: string) => esc(s.trim()).replace(/\r?\n/g, '<br>');
const dmy = (iso: string) => iso.split('-').reverse().join('/');
const wt = (mg: number) => formatUnits(mg, 3);
const GST_RATE_LABEL = `${(GST_PER_MILLE / 10).toFixed(2)}%`; // 1.50% (CGST and SGST each)

// Look of the owner's original bill (fonts, bordered tables, grey header cells, off-white page) with A4 page rules.
// Server Linux has no Arial, so Arimo (same character widths as Arial) is embedded.
export const CSS = `
${FONT_CSS}
@page { size: A4; margin: 48px; background: #f9f9f9; }
html, body { margin: 0; }
body { font-family: Arimo, Arial, sans-serif; font-size: 12.5px; line-height: 1.35; padding: 0; color: #000; background-color: #f9f9f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.copy:not(:last-child) { break-after: page; page-break-after: always; }
.header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; }
.header img.logo { max-height: 80px; vertical-align: middle; }
.header img.name { height: 93px; width: auto; vertical-align: middle; }
.header img.bis { height: 81.27px; width: 97.2px; vertical-align: middle; }
.header .line { margin-top: 4px; }
.titlebar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin: 8px 0 2px; }
.titlebar h3 { margin: 0; font-size: 16px; letter-spacing: 1px; text-align: center; }
.titlebar .copy-label { text-align: right; font-weight: bold; font-size: 11px; }
table { border-collapse: collapse; width: 100%; }
.details, .product-table, .foot { margin-top: 10px; }
.details td, .foot td, .product-table th, .product-table td { border: 1px solid #000; padding: 4px 5px; vertical-align: top; background-color: #fff; }
.product-table th { background-color: #eee; text-align: center; font-size: 11.5px; }
.product-table td { font-size: 12px; }
.product-table thead { display: table-header-group; }
.product-table tr, .details tr, .foot tr { page-break-inside: avoid; break-inside: avoid; }
.product-table th:nth-child(2) { width: 20%; }
.product-table .c { text-align: center; }
.product-table .r { text-align: right; white-space: nowrap; }
.product-table .tot td { background-color: #eee; font-weight: bold; }
.small { font-size: 11px; }
.sign { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 18px; page-break-inside: avoid; break-inside: avoid; }
.sign .qr { width: 160px; text-align: center; font-size: 10px; line-height: 1.25; }
.sign .qr a { color: inherit; text-decoration: none; display: block; }
.sign .qrbox { width: 120px; height: 120px; margin: 0 auto 2px; background: #fff; }
.sign .sig { text-align: center; min-width: 170px; }
.sign .sig .space { height: 54px; }
.sign .sig p { margin: 2px 0; }
.sign .sig.right { text-align: right; }
.sign .sig.left { text-align: left; }
.juris { text-align: center; margin: 14px 0 0; font-size: 11.5px; }
.wm { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 110px; font-weight: bold; color: rgba(200,0,0,.16); transform: rotate(-28deg); pointer-events: none; }
`;

/** Logos, address, mobile and GSTIN / PAN / state: the top of every bill (shared by invoices and purchase bills). */
export function shopHeaderHtml(): string {
  return `
  <div class="header">
    <img class="logo" src="${BRAND.logo}" height="80" width="80" alt="">
    <img class="name" src="${BRAND.name}" alt="${esc(SHOP.name)}">
    <img class="bis" src="${BRAND.bis}" alt="BIS Hallmark">
    <div class="line">${esc(SHOP.addr1)} ${esc(SHOP.addr2)}<br>Mob.: ${esc(SHOP.mobile)}</div>
    <div class="line"><strong>GSTIN:</strong> ${esc(SHOP.gstin)} &nbsp; <strong>PAN No.:</strong> ${esc(SHOP.pan)} &nbsp; <strong>State:</strong> ${esc(SHOP.state)} (Code ${esc(SHOP.stateCode)})</div>
  </div>
  `;
}

function renderCopy(inv: PdfInvoice, kind: CopyKind, qrSvg: string | null, qrUrl: string | null): string {
  const rows = inv.items.map((it, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc(it.particulars)}</td>
        <td class="c">${esc(it.hsn)}</td>
        <td class="r">${wt(it.grossWtMg)} GMS</td>
        <td class="r">${wt(it.netWtMg)} GMS</td>
        <td class="r">${fmtINR(it.ratePaise)}</td>
        <td class="r">${fmtINR(it.taxablePaise)}</td>
        <td class="r">${fmtINR(it.cgstPaise)}<br>(${GST_RATE_LABEL})</td>
        <td class="r">${fmtINR(it.sgstPaise)}<br>(${GST_RATE_LABEL})</td>
        <td class="r">${fmtINR(it.amountPaise)}</td>
      </tr>`).join('');
  const grossTotal = inv.items.reduce((s, i) => s + i.grossWtMg, 0);
  const netTotal = inv.items.reduce((s, i) => s + i.netWtMg, 0);
  const addr = br(inv.customerAddress);
  const name = esc(inv.customerName);
  const recipientState = stateName(inv.customerStateCode) ?? '';
  const gstLine = inv.customerGstin
    ? `GSTIN / UIN: <strong>${esc(inv.customerGstin)}</strong>`
    : 'GSTIN / UIN: Unregistered';
  const panLine = inv.customerPan ? `<br>PAN No.: ${esc(inv.customerPan)}` : '';
  const stateLine = `State: ${esc(recipientState)} &nbsp; State Code: ${esc(inv.customerStateCode)}`;
  const totalGst = inv.cgstPaise + inv.sgstPaise;
  const b = SHOP.bank;

  const qrInner = qrSvg ? `<div class="qrbox">${qrSvg}</div>Scan to view / download<br>this invoice (PDF)` : '';
  const qrBlock = qrSvg
    ? `<div class="qr">${qrUrl ? `<a href="${esc(qrUrl)}">${qrInner}</a>` : qrInner}</div>`
    : '<div class="qr"></div>';
  const terms = SHOP.terms.length ? `<br>${SHOP.terms.map(esc).join('<br>')}` : '';

  return `
  <div class="copy">
  ${inv.cancelled ? '<div class="wm">CANCELLED</div>' : ''}
  ${shopHeaderHtml()}
  <div class="titlebar"><span></span><h3>TAX INVOICE</h3><span class="copy-label">${COPY_LABEL[kind]}</span></div>

  <table class="details">
    <tr>
      <td style="width:50%"><strong>Invoice No.:</strong> ${esc(inv.invoiceNo)}</td>
      <td><strong>Invoice Date:</strong> ${dmy(inv.invoiceDate)}</td>
    </tr>
    <tr>
      <td><strong>Place of Supply:</strong> ${esc(PLACE_OF_SUPPLY.state)} (State Code: ${esc(PLACE_OF_SUPPLY.code)})</td>
      <td><strong>Tax payable on Reverse Charge:</strong> No</td>
    </tr>
  </table>

  <table class="details">
    <tr>
      <td style="width:50%"><strong>Details of Receiver (Billed To):</strong><br>
        ${name}<br>
        ${addr}<br>
        ${gstLine}${panLine}<br>
        ${stateLine}
      </td>
      <td><strong>Details of Consignee (Shipped To):</strong><br>
        ${name}<br>
        ${addr}<br>
        ${stateLine}
      </td>
    </tr>
  </table>

  <table class="product-table">
    <thead>
      <tr>
        <th>Sr.</th><th>Particulars</th><th>HSN Code</th><th>Gross Wt</th><th>Net Wt</th><th>Rate per GMS (₹)</th>
        <th>Taxable Value (₹)</th><th>CGST Amt &amp; Rate</th><th>SGST Amt &amp; Rate</th><th>Amount (₹)</th>
      </tr>
    </thead>
    <tbody>${rows}
      <tr>
        <td colspan="9" class="r"><em>Round off</em></td>
        <td class="r"><em>${fmtINR(inv.roundOffPaise)}</em></td>
      </tr>
      <tr class="tot">
        <td colspan="3" class="c">Total</td>
        <td class="r">${wt(grossTotal)} GMS</td>
        <td class="r">${wt(netTotal)} GMS</td>
        <td></td>
        <td class="r">${fmtINR(inv.taxablePaise)}</td>
        <td class="r">${fmtINR(inv.cgstPaise)}</td>
        <td class="r">${fmtINR(inv.sgstPaise)}</td>
        <td class="r">${fmtINR(inv.totalPaise)}</td>
      </tr>
    </tbody>
  </table>

  <table class="details">
    <tr><td><strong>Total GST (CGST + SGST):</strong> ₹ ${fmtINR(totalGst)}</td></tr>
    <tr><td><strong>Total Invoice Value (In Figure):</strong> ₹ ${fmtINR(inv.totalPaise)}</td></tr>
    <tr><td><strong>Total Amount Payable (In Words):</strong> ${rupeesInWords(inv.totalPaise / 100)}</td></tr>
  </table>

  <table class="foot">
    <tr>
      <td style="width:50%"><strong>Bank Details</strong><br>
        ${esc(b.name)}, ${esc(b.branch)}<br>
        A/C No.: ${esc(b.account)}<br>
        IFSC Code: ${esc(b.ifsc)}
      </td>
      <td class="small"><strong>Declaration</strong><br>
        We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.${terms}
      </td>
    </tr>
  </table>

  <div class="sign">
    ${qrBlock}
    <div class="sig left"><div class="space"></div><p><strong>Receiver's Sign</strong></p></div>
    <div class="sig right"><p>For ${esc(SHOP.name.toUpperCase())}</p><div class="space"></div><p><strong>Authorised Signatory</strong></p></div>
  </div>
  <p class="juris">Subject to ${esc(SHOP.jurisdiction)} Jurisdiction &nbsp;|&nbsp; E. &amp; O.E.</p>
  </div>`;
}

export function renderInvoiceHtml(inv: PdfInvoice, opts: RenderOptions = {}): string {
  const copies = opts.copies?.length ? opts.copies : (['original'] as CopyKind[]);
  const qr = opts.qrSvg ?? null, qrUrl = opts.qrUrl ?? null;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(inv.invoiceNo)}</title>
  <style>${CSS}</style>
</head>
<body>${copies.map((c) => renderCopy(inv, c, qr, qrUrl)).join('')}
</body>
</html>`;
}
