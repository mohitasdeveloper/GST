import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.from('purchases')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'active').select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Purchase bill not found or already cancelled' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
