import { PURCHASE, SHOP } from '../config/shop';
import { fmtINR } from './calc';
import { CSS, esc, shopHeaderHtml } from './invoice-html';
import { formatUnits } from './num';
import { formatPurity } from './purchase-calc';
import { DEFAULT_DEDUCTION_LABEL, PAYMENT_MODES, idProofDisplay, type PaymentMode } from './purchase-meta';
import { rupeesInWords } from './words';

export interface PdfPurchaseItem {
  name: string; metal: string; purityBp: number; grossWtMg: number; lessWtMg: number; netWtMg: number; fineWtMg: number;
  rateBasis: 'purity' | 'pure'; ratePaise: number; amountPaise: number;
}
export interface PdfPurchase {
  purchaseNo: string; purchaseDate: string; // YYYY-MM-DD
  sellerName: string; sellerAddress: string; sellerPhone: string | null; sellerPan: string | null;
  idProofType: string; idProofNo: string;
  items: PdfPurchaseItem[]; subtotalPaise: number; deductionPaise: number; deductionLabel: string; roundOffPaise: number; totalPaise: number;
  paymentMode: PaymentMode; cashPaise: number; paymentRef: string | null; cancelled: boolean;
}

export type PurchaseCopy = 'seller' | 'shop';
export const PURCHASE_COPY_LABEL: Record<PurchaseCopy, string> = { seller: "SELLER'S COPY", shop: 'SHOP COPY' };
export const ALL_PURCHASE_COPIES: PurchaseCopy[] = ['seller', 'shop'];

const br = (s: string) => esc(s.trim()).replace(/\r?\n/g, '<br>');
const dmy = (iso: string) => iso.split('-').reverse().join('/');
const wt = (mg: number) => formatUnits(mg, 3);
const inr = (paise: number) => `₹ ${fmtINR(paise)}`;

const EXTRA_CSS = `
.notice { text-align: center; font-size: 11px; font-style: italic; margin: 2px 0 0; }
.sm { font-size: 10px; color: #444; }
`;

function paymentHtml(p: PdfPurchase): string {
  const ref = p.paymentRef ? esc(p.paymentRef) : '';
  const mode = PAYMENT_MODES.find((m) => m.id === p.paymentMode);
  const refLine = (label: string) => (ref ? `<br>${label}: ${ref}` : '');
  switch (p.paymentMode) {
    case 'cash': return `Paid in cash: <strong>${inr(p.cashPaise)}</strong>${refLine('Note')}`;
    case 'upi_bank': return `Paid by UPI / bank transfer: <strong>${inr(p.totalPaise)}</strong>${refLine('Reference')}`;
    case 'cheque': return `Paid by cheque: <strong>${inr(p.totalPaise)}</strong>${refLine('Cheque no.')}`;
    case 'adjusted': return `Adjusted against purchase of new jewellery: <strong>${inr(p.totalPaise)}</strong>${refLine('New invoice no.')}`;
    case 'mixed': return `Paid in cash: <strong>${inr(p.cashPaise)}</strong><br>Balance by UPI / bank / cheque: <strong>${inr(p.totalPaise - p.cashPaise)}</strong>${refLine('Reference')}`;
    default: return esc(mode?.label ?? '');
  }
}

function renderCopy(p: PdfPurchase, kind: PurchaseCopy): string {
  const rows = p.items.map((it, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc((it.metal === 'other' ? it.name : `${it.metal} ${it.name}`).toUpperCase())}</td>
        <td class="r">${wt(it.grossWtMg)} GMS</td>
        <td class="r">${it.lessWtMg ? `${wt(it.lessWtMg)} GMS` : '-'}</td>
        <td class="r">${wt(it.netWtMg)} GMS</td>
        <td class="r">${formatPurity(it.purityBp)}%</td>
        <td class="r">${wt(it.fineWtMg)} GMS</td>
        <td class="r">${fmtINR(it.ratePaise)}<br><span class="sm">on ${it.rateBasis === 'pure' ? 'fine wt' : 'net wt'}</span></td>
        <td class="r">${fmtINR(it.amountPaise)}</td>
      </tr>`).join('');
  const sum = (k: 'grossWtMg' | 'lessWtMg' | 'netWtMg' | 'fineWtMg') => p.items.reduce((s, i) => s + i[k], 0);
  const lessTotal = sum('lessWtMg');
  const contact = [p.sellerPhone ? `Mob.: ${esc(p.sellerPhone)}` : '', p.sellerPan ? `PAN No.: ${esc(p.sellerPan)}` : ''].filter(Boolean).join(' &nbsp; ');
  const deductionRow = p.deductionPaise > 0
    ? `
      <tr>
        <td colspan="8" class="r">Less: ${esc(p.deductionLabel || DEFAULT_DEDUCTION_LABEL)}</td>
        <td class="r">${fmtINR(-p.deductionPaise)}</td>
      </tr>`
    : '';
  const terms = PURCHASE.terms.length ? `<br>${PURCHASE.terms.map(esc).join('<br>')}` : '';

  return `
  <div class="copy">
  ${p.cancelled ? '<div class="wm">CANCELLED</div>' : ''}
  ${shopHeaderHtml()}
  <div class="titlebar"><span></span><h3>PURCHASE BILL</h3><span class="copy-label">${PURCHASE_COPY_LABEL[kind]}</span></div>
  <p class="notice">${esc(PURCHASE.notice)}</p>

  <table class="details">
    <tr>
      <td style="width:50%"><strong>Purchase Bill No.:</strong> ${esc(p.purchaseNo)}</td>
      <td><strong>Date:</strong> ${dmy(p.purchaseDate)}</td>
    </tr>
  </table>

  <table class="details">
    <tr>
      <td style="width:50%"><strong>Details of Seller:</strong><br>
        ${esc(p.sellerName)}<br>
        ${br(p.sellerAddress)}${contact ? `<br>${contact}` : ''}<br>
        ${esc(idProofDisplay(p.idProofType, p.idProofNo))}
      </td>
      <td><strong>Payment Details:</strong><br>${paymentHtml(p)}</td>
    </tr>
  </table>

  <table class="product-table">
    <thead>
      <tr>
        <th>Sr.</th><th>Description</th><th>Gross Wt</th><th>Less (stone / other)</th><th>Net Wt</th>
        <th>Purity</th><th>Fine Wt</th><th>Rate per GMS (₹)</th><th>Amount (₹)</th>
      </tr>
    </thead>
    <tbody>${rows}${deductionRow}
      <tr>
        <td colspan="8" class="r"><em>Round off</em></td>
        <td class="r"><em>${fmtINR(p.roundOffPaise)}</em></td>
      </tr>
      <tr class="tot">
        <td colspan="2" class="c">Total</td>
        <td class="r">${wt(sum('grossWtMg'))} GMS</td>
        <td class="r">${lessTotal ? `${wt(lessTotal)} GMS` : '-'}</td>
        <td class="r">${wt(sum('netWtMg'))} GMS</td>
        <td></td>
        <td class="r">${wt(sum('fineWtMg'))} GMS</td>
        <td></td>
        <td class="r">${fmtINR(p.totalPaise)}</td>
      </tr>
    </tbody>
  </table>

  <table class="details">
    <tr><td><strong>Total Purchase Value (In Figure):</strong> ${inr(p.totalPaise)}</td></tr>
    <tr><td><strong>Total Purchase Value (In Words):</strong> ${rupeesInWords(p.totalPaise / 100)}</td></tr>
  </table>

  <table class="foot">
    <tr>
      <td class="small"><strong>Seller's Declaration</strong><br>${esc(PURCHASE.declaration)}${terms}</td>
    </tr>
  </table>

  <div class="sign">
    <div class="sig left"><div class="space"></div><p><strong>Seller's Signature / Thumb Impression</strong></p></div>
    <div class="sig right"><p>For ${esc(SHOP.name.toUpperCase())}</p><div class="space"></div><p><strong>Authorised Signatory</strong></p></div>
  </div>
  </div>`;
}

export function renderPurchaseHtml(p: PdfPurchase, copies: PurchaseCopy[] = ['seller']): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(p.purchaseNo)}</title>
  <style>${CSS}${EXTRA_CSS}</style>
</head>
<body>${(copies.length ? copies : (['seller'] as PurchaseCopy[])).map((c) => renderCopy(p, c)).join('')}
</body>
</html>`;
}
