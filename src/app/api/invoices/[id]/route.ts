import { NextResponse } from 'next/server';
import { parseInvoiceRequest } from '@/lib/invoice-request';
import { createClient } from '@/lib/supabase/server';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Edit a saved invoice. Its number never changes. Cancelled invoices cannot be edited. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return bad('Not signed in', 401);
  const body = await req.json().catch(() => null);
  if (!body) return bad('Invalid request');

  const { data: existing } = await supabase.from('invoices').select('status').eq('id', id).single();
  if (!existing) return bad('Invoice not found', 404);
  if (existing.status !== 'active') return bad('Cancelled invoices cannot be edited');

  const p = await parseInvoiceRequest(supabase, body);
  if ('error' in p) return bad(p.error, p.status);

  const { data, error } = await supabase.rpc('update_invoice', { p_id: id, p_invoice: p.invoice, p_items: p.items });
  if (error) return bad(error.message, /quarter|cancelled|not found/i.test(error.message) ? 400 : 500);
  if (p.pan && !p.customer.pan) await supabase.from('customers').update({ pan: p.pan }).eq('id', p.customer.id);
  return NextResponse.json({ id: data.id, invoiceNo: data.invoice_no });
}
