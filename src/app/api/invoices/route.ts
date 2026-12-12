import { NextResponse } from 'next/server';
import { parseInvoiceRequest } from '@/lib/invoice-request';
import { createClient } from '@/lib/supabase/server';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return bad('Not signed in', 401);
  const body = await req.json().catch(() => null);
  if (!body) return bad('Invalid request');

  const p = await parseInvoiceRequest(supabase, body);
  if ('error' in p) return bad(p.error, p.status);

  const { data, error } = await supabase.rpc('create_invoice', { p_invoice: p.invoice, p_items: p.items });
  if (error) return bad(error.message, 500);
  if (p.pan && !p.customer.pan) await supabase.from('customers').update({ pan: p.pan }).eq('id', p.customer.id); // remember PAN
  return NextResponse.json({ id: data.id, invoiceNo: data.invoice_no });
}
