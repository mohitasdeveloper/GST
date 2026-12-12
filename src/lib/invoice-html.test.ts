import { describe, it, expect } from 'vitest';
import { SHOP } from '../config/shop';
import { calcInvoice, calcLine } from './calc';
import { ALL_COPIES, renderInvoiceHtml, type PdfInvoice } from './invoice-html';

const line = calcLine({ mode: 'total_weight', netWtMg: 5220, amountPaise: 6_000_000 });
const t = calcInvoice([line]);
const base: PdfInvoice = {
  invoiceNo: 'Q4-025', invoiceDate: '2026-02-01', customerName: 'KAVITA VIJAY PRASAD', customerAddress: 'Shivaji Nagar, Waldhuni\nKalyan - 421306',
  customerPan: null, customerGstin: null, customerStateCode: '27', cancelled: false,
  items: [{ particulars: 'GOLD RING 91.6', hsn: '7113', grossWtMg: 5220, ...line }],
  taxablePaise: t.taxablePaise, cgstPaise: t.cgstPaise, sgstPaise: t.sgstPaise, roundOffPaise: t.roundOffPaise, totalPaise: t.totalPaise,
};
const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('GST tax invoice - Rule 46 CGST Rules checklist', () => {
  const out = text(renderInvoiceHtml(base));
  it('(a) supplier name, address, GSTIN', () => {
    expect(out.toLowerCase()).toContain(SHOP.name.toLowerCase()); // as text in the signature block (the header shows it as the logo image)
    expect(out).toContain(SHOP.addr1); expect(out).toContain(`GSTIN: ${SHOP.gstin}`);
  });
  it('(b) consecutive serial number and (c) date of issue', () => {
    expect(out).toContain('Invoice No.: Q4-025'); expect(out).toContain('Invoice Date: 01/02/2026');
    expect('Q4-025'.length).toBeLessThanOrEqual(16);
  });
  it('is titled TAX INVOICE (not "GST INVOICE")', () => {
    expect(out).toContain('TAX INVOICE'); expect(out).not.toContain('GST INVOICE');
  });
  it('(d)/(e) recipient: name, address, GSTIN or "Unregistered", State and State code, delivery address', () => {
    expect(out).toContain('Details of Receiver (Billed To): KAVITA VIJAY PRASAD');
    expect(out).toContain('GSTIN / UIN: Unregistered');
    expect(out).toContain('State: Maharashtra State Code: 27');
    expect(out).toContain('Details of Consignee (Shipped To)');
  });
  it('(f)(g)(h) HSN, description, quantity with unit (GMS)', () => {
    expect(out).toContain('7113'); expect(out).toContain('GOLD RING 91.6'); expect(out).toContain('5.220 GMS');
  });
  it('(i)-(m) value, taxable value, CGST and SGST rate + amount, total, amount in words', () => {
    expect(out).toContain('58,252.43'); expect(out).toContain('873.79'); expect(out).toContain('(1.50%)');
    expect(out).toContain('Total Invoice Value (In Figure): ₹ 60,000.00');
    expect(out).toContain('Sixty Thousand Rupees Only.');
  });
  it('(n) place of supply with state and code', () => expect(out).toContain('Place of Supply: Maharashtra (State Code: 27)'));
  it('(p) reverse charge declaration', () => expect(out).toContain('Tax payable on Reverse Charge: No'));
  it('(q) signature of the supplier', () => expect(out).toMatch(/For LAXMI JEWELLERS.*Authorised Signatory/));
  it('amount column adds up: items + round off = total', () => {
    expect(out).toContain('60,000.01'); expect(out).toContain('-0.01'); expect(out).toContain('60,000.00');
  });
  it('prints a registered buyer\'s GSTIN and their own state', () => {
    const o = text(renderInvoiceHtml({ ...base, customerGstin: '29AAGCR4375J1ZU', customerPan: 'AAGCR4375J', customerStateCode: '29' }));
    expect(o).toContain('GSTIN / UIN: 29AAGCR4375J1ZU'); expect(o).toContain('State: Karnataka State Code: 29'); expect(o).toContain('PAN No.: AAGCR4375J');
    expect(o).not.toContain('Unregistered');
  });
  it('omits an empty PAN line instead of printing a blank label', () => {
    expect(out).not.toMatch(/PAN No\.: (Details|State|\s*$)/);
    expect(out.match(/PAN No\./g)?.length).toBe(1); // only the shop's PAN
  });
});

describe('copies, cancellation, QR and escaping', () => {
  it('Rule 48: triplicate set, each copy marked', () => {
    const html = renderInvoiceHtml(base, { copies: ALL_COPIES });
    for (const l of ['ORIGINAL FOR RECIPIENT', 'DUPLICATE FOR TRANSPORTER', 'TRIPLICATE FOR SUPPLIER']) expect(html).toContain(l);
    expect(html.match(/class="copy"/g)?.length).toBe(3);
  });
  it('default is the single original', () => {
    const html = renderInvoiceHtml(base);
    expect(html).toContain('ORIGINAL FOR RECIPIENT'); expect(html).not.toContain('DUPLICATE FOR TRANSPORTER');
  });
  it('QR block + tappable link only when a QR is supplied', () => {
    expect(renderInvoiceHtml(base)).not.toContain('Scan to view');
    const html = renderInvoiceHtml(base, { qrSvg: '<svg viewBox="0 0 1 1"></svg>', qrUrl: 'https://x.com/b/abc' });
    expect(html).toContain('Scan to view'); expect(html).toContain('<a href="https://x.com/b/abc">');
  });
  it('CANCELLED watermark on every copy', () => {
    expect(renderInvoiceHtml({ ...base, cancelled: true }, { copies: ALL_COPIES }).match(/class="wm"/g)?.length).toBe(3);
    expect(renderInvoiceHtml(base)).not.toContain('class="wm"');
  });
  it('escapes customer input (no HTML injection into the bill)', () => {
    const html = renderInvoiceHtml({ ...base, customerName: '<img src=x onerror=alert(1)>', customerAddress: '"><script>1</script>' });
    expect(html).not.toContain('<img src=x'); expect(html).not.toContain('<script>1</script>'); expect(html).toContain('&lt;img src=x');
  });
});

describe('rupee sign and header', () => {
  // Chromium chooses the font file by WEIGHT first; a weight without a face covering U+20B9 shows an empty box on servers.
  it('every weight used on the bill has an embedded font face that contains the rupee sign (U+20B9)', async () => {
    const { FONT_CSS } = await import('./fonts.generated');
    const covers = (range: string) => range.split(',').some((r) => {
      const [a, b = a] = r.replace('U+', '').split('-').map((h) => parseInt(h.replace('U+', ''), 16));
      return a <= 0x20b9 && 0x20b9 <= b;
    });
    const faces = FONT_CSS.split('@font-face').slice(1).map((f) => ({
      weight: /font-weight:(\d+)/.exec(f)![1], style: /font-style:(\w+)/.exec(f)![1], range: /unicode-range:([^;]+);/.exec(f)![1],
    }));
    for (const w of ['400', '700']) expect(faces.some((f) => f.weight === w && f.style === 'normal' && covers(f.range)), `weight ${w}`).toBe(true);
  });
  it('the bill uses the rupee sign in bold headers and in body text', () => {
    const html = renderInvoiceHtml(base);
    expect(html).toMatch(/<th>Amount \(₹\)<\/th>/); expect(html).toContain('₹ 60,000.00');
  });
  it('address and mobile sit under the logos (no shop name in front of it) and are printed once only', () => {
    const html = renderInvoiceHtml(base);
    const header = html.slice(html.indexOf('class="header"'), html.indexOf('class="titlebar"'));
    expect(header).toContain(`${SHOP.addr1} ${SHOP.addr2}<br>Mob.: ${SHOP.mobile}`);
    expect(header).not.toContain(`${SHOP.name},`); expect(header).toContain(SHOP.gstin);
    expect(html.split(SHOP.addr1).length - 1).toBe(1); // not repeated anywhere else on the bill
  });
});
