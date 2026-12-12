import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { esc } from './invoice-html';

/** HTML -> A4 PDF with headless Chromium. On Vercel it uses @sparticuz/chromium;
 *  locally set CHROME_PATH to your Chrome/Chromium executable.
 *  `footerLabel` is printed at the bottom of every page together with "Page X of Y". */
export async function htmlToPdf(html: string, opts: { footerLabel?: string } = {}): Promise<Uint8Array> {
  const local = process.env.CHROME_PATH;
  const browser = await puppeteer.launch({
    args: local ? ['--no-sandbox'] : await puppeteer.defaultArgs({ args: chromium.args, headless: 'shell' }),
    executablePath: local || (await chromium.executablePath()),
    headless: 'shell',
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load', timeout: 25000 });
    await page.evaluate('document.fonts.ready');
    return await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;box-sizing:border-box;padding:0 48px;font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#555;display:flex;justify-content:space-between;">
        <span>${esc(opts.footerLabel ?? '')}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });
  } finally {
    await browser.close();
  }
}
