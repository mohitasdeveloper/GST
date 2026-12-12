import { buildPurchasePdf, parsePurchaseCopies, type PurchaseRow } from '@/lib/purchase-pdf';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Signed-in only (the middleware blocks everything outside /b/). Purchase bills hold the seller's ID details, so there is no public link. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: row } = await supabase.from('purchases').select('*, purchase_items(*)').eq('id', id).single();
  if (!row) return new Response('Purchase bill not found', { status: 404 });

  const url = new URL(req.url);
  const download = url.searchParams.get('download') === '1';
  const copies = parsePurchaseCopies(url.searchParams.get('copies')); // ?copies=all -> Seller's copy + Shop copy
  try {
    const pdf = await buildPurchasePdf(row as PurchaseRow, { copies });
    return new Response(pdf as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${row.purchase_no}${copies.length > 1 ? '-both-copies' : ''}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    console.error('Purchase PDF generation failed', e);
    return new Response('PDF generation failed', { status: 500 });
  }
}
