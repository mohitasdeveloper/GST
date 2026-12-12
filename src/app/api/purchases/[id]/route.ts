import { NextResponse } from 'next/server';
import { parsePurchaseRequest } from '@/lib/purchase-request';
import { createClient } from '@/lib/supabase/server';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Edit a saved purchase bill. Its number never changes. Cancelled bills cannot be edited. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return bad('Not signed in', 401);
  const body = await req.json().catch(() => null);
  if (!body) return bad('Invalid request');

  const { data: existing } = await supabase.from('purchases').select('status').eq('id', id).single();
  if (!existing) return bad('Purchase bill not found', 404);
  if (existing.status !== 'active') return bad('Cancelled purchase bills cannot be edited');

  const p = await parsePurchaseRequest(supabase, body, id);
  if ('error' in p) return bad(p.error, p.status);

  const { data, error } = await supabase.rpc('update_purchase', { p_id: id, p_purchase: p.purchase, p_items: p.items });
  if (error) return bad(error.message, /financial year|cancelled|not found/i.test(error.message) ? 400 : 500);
  if (p.pan && !p.customer.pan) await supabase.from('customers').update({ pan: p.pan }).eq('id', p.customer.id);
  return NextResponse.json({ id: data.id, purchaseNo: data.purchase_no });
}
