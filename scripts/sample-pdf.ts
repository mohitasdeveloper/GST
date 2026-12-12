// npm run sample:pdf  (set CHROME_PATH locally) -> writes sample.html and sample.pdf (your Q4-025 bill, with a demo QR)
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { calcInvoice, calcLine } from '../src/lib/calc';
import { renderInvoiceHtml } from '../src/lib/invoice-html';
import { htmlToPdf } from '../src/lib/pdf';
import { publicInvoiceUrl } from '../src/lib/public-token';
import { qrSvg } from '../src/lib/qr';
import { siteBaseUrl } from '../src/lib/site-url';

async function main() {
  const l = calcLine({ mode: 'total_weight', netWtMg: 5220, amountPaise: 6_000_000 });
  const t = calcInvoice([l]);
  const qrUrl = publicInvoiceUrl(siteBaseUrl(), randomBytes(16).toString('hex')); // demo token: not a real invoice
  const html = renderInvoiceHtml({
    invoiceNo: 'Q4-025', invoiceDate: '2026-02-01', customerName: 'KAVITA VIJAY PRASAD',
    customerAddress: 'Shivaji Nagar, Waldhuni\nKalyan - 421306', customerPan: null, customerGstin: null, customerStateCode: '27', cancelled: false,
    items: [{ particulars: 'GOLD RING 91.6', hsn: '7113', grossWtMg: 5220, ...l }],
    taxablePaise: t.taxablePaise, cgstPaise: t.cgstPaise, sgstPaise: t.sgstPaise, roundOffPaise: t.roundOffPaise, totalPaise: t.totalPaise,
  }, { qrSvg: await qrSvg(qrUrl), qrUrl });
  writeFileSync('sample.html', html);
  writeFileSync('sample.pdf', await htmlToPdf(html, { footerLabel: 'Invoice Q4-025' }));
  console.log('Wrote sample.pdf (demo QR ->', qrUrl + ')');
}
main().catch((e) => { console.error(e); process.exit(1); });
