import { NextResponse } from 'next/server';
import { parsePurchaseRequest } from '@/lib/purchase-request';
import { createClient } from '@/lib/supabase/server';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return bad('Not signed in', 401);
  const body = await req.json().catch(() => null);
  if (!body) return bad('Invalid request');

  const p = await parsePurchaseRequest(supabase, body);
  if ('error' in p) return bad(p.error, p.status);

  const { data, error } = await supabase.rpc('create_purchase', { p_purchase: p.purchase, p_items: p.items });
  if (error) return bad(error.message, 500);
  if (p.pan && !p.customer.pan) await supabase.from('customers').update({ pan: p.pan }).eq('id', p.customer.id); // remember PAN
  return NextResponse.json({ id: data.id, purchaseNo: data.purchase_no });
}
