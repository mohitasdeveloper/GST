import { buildInvoicePdf, parseCopies, type InvoiceRow } from '@/lib/invoice-pdf';
import { siteBaseUrl } from '@/lib/site-url';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: row } = await supabase.from('invoices').select('*, invoice_items(*)').eq('id', id).single();
  if (!row) return new Response('Invoice not found', { status: 404 });

  const url = new URL(req.url);
  const download = url.searchParams.get('download') === '1';
  const copies = parseCopies(url.searchParams.get('copies')); // ?copies=all -> Original + Duplicate + Triplicate
  try {
    const pdf = await buildInvoicePdf(row as InvoiceRow, { baseUrl: siteBaseUrl(url.origin), copies });
    const suffix = copies.length > 1 ? '-all-copies' : '';
    return new Response(pdf as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${row.invoice_no}${suffix}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    console.error('PDF generation failed', e);
    return new Response('PDF generation failed', { status: 500 });
  }
}
