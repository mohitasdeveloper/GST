import { createClient } from '@supabase/supabase-js';
import { buildInvoicePdf, type InvoiceRow } from '@/lib/invoice-pdf';
import { isPublicToken } from '@/lib/public-token';
import { siteBaseUrl } from '@/lib/site-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NOT_FOUND = () =>
  new Response('Invoice not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

/**
 * PUBLIC (no login): what the QR code on every bill opens. The QR holds only a random token (122 random bits);
 * the invoice PDF is returned directly (Content-Disposition: inline) so the phone shows it immediately.
 * A wrong token costs one cheap database lookup and never starts the PDF engine.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isPublicToken(token)) return NOT_FOUND();

  // plain anonymous client: it can ONLY call get_invoice_by_token (RLS blocks every table for anon)
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc('get_invoice_by_token', { p_token: token });
  if (error) { console.error('get_invoice_by_token failed', error.message); return new Response('Service unavailable', { status: 503 }); }
  if (!data) return NOT_FOUND();

  try {
    const row = { ...(data as InvoiceRow), public_token: token };
    const pdf = await buildInvoicePdf(row, { baseUrl: siteBaseUrl(new URL(req.url).origin) });
    return new Response(pdf as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${row.invoice_no}.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (e) {
    console.error('Public PDF generation failed', e);
    return new Response('PDF generation failed', { status: 500 });
  }
}
