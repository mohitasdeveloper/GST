import { describe, it, expect, afterEach } from 'vitest';
import { isPublicToken, publicInvoiceUrl } from './public-token';
import { qrSvg } from './qr';
import { originFromHeaders, siteBaseUrl } from './site-url';

describe('QR token', () => {
  it('accepts only 32 lowercase hex characters', () => {
    expect(isPublicToken('a65e69ac07ed403a96c14546e5b79add')).toBe(true);
    for (const bad of ['', 'A65E69AC07ED403A96C14546E5B79ADD', 'a65e69ac07ed403a96c14546e5b79ad', 'a65e69ac07ed403a96c14546e5b79addd',
      '../../etc/passwd', 'a65e69ac07ed403a96c14546e5b79ad%', null, undefined, 42]) expect(isPublicToken(bad as unknown)).toBe(false);
  });
  it('builds the URL printed in the QR (never contains the invoice number)', () => {
    expect(publicInvoiceUrl('https://x.com/', 'a65e69ac07ed403a96c14546e5b79add')).toBe('https://x.com/b/a65e69ac07ed403a96c14546e5b79add');
  });
  it('renders a vector QR (svg) with a viewBox', async () => {
    const svg = await qrSvg('https://x.com/b/a65e69ac07ed403a96c14546e5b79add');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox');
    expect(svg).not.toContain('<?xml');
  });
});

describe('site url (what is printed in the QR)', () => {
  const keep = { ...process.env };
  afterEach(() => { process.env = { ...keep }; });
  const clear = () => { delete process.env.NEXT_PUBLIC_SITE_URL; delete process.env.SITE_URL; delete process.env.VERCEL_PROJECT_PRODUCTION_URL; };
  it('explicit setting wins, trailing slash removed, https added if missing', () => {
    clear(); process.env.NEXT_PUBLIC_SITE_URL = 'bills.laxmijewellers.in/';
    expect(siteBaseUrl('https://preview-123.vercel.app')).toBe('https://bills.laxmijewellers.in');
  });
  it('falls back to the Vercel production domain, then the request', () => {
    clear(); process.env.VERCEL_PROJECT_PRODUCTION_URL = 'laxmi.vercel.app';
    expect(siteBaseUrl('https://preview-123.vercel.app')).toBe('https://laxmi.vercel.app');
    clear();
    expect(siteBaseUrl('https://req.example.com')).toBe('https://req.example.com');
    expect(siteBaseUrl()).toBe('http://localhost:3000');
  });
  it('reads the origin from proxy headers', () => {
    expect(originFromHeaders(new Headers({ 'x-forwarded-host': 'a.com', 'x-forwarded-proto': 'https' }))).toBe('https://a.com');
    expect(originFromHeaders(new Headers({ host: 'localhost:3000' }))).toBe('http://localhost:3000');
  });
});
