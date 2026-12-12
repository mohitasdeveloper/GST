import Link from 'next/link';
import { fmtINR } from '@/lib/calc';
import { PAYMENT_MODES } from '@/lib/purchase-meta';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const supabase = await createClient();
  let query = supabase.from('purchases').select('id, purchase_no, purchase_date, seller_name, total_paise, payment_mode, status')
    .order('created_at', { ascending: false }).limit(100);
  const term = (q ?? '').replace(/[,()%*]/g, ' ').trim();
  if (term) query = query.or(`purchase_no.ilike.%${term}%,seller_name.ilike.%${term}%`);
  const { data } = await query;

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-bold">Purchase bills</h1>
        <Link className="btn-primary" href="/purchases/new">＋ New</Link>
      </div>
      <p className="mb-3 text-xs text-stone-500">Old jewellery bought from customers. These are not GST invoices.</p>
      <form className="mb-3"><input name="q" defaultValue={q ?? ''} className="input" placeholder="Search bill no. / seller" /></form>
      <div className="space-y-2">
        {(data ?? []).map((p) => (
          <Link key={p.id} href={`/purchases/${p.id}`} className="card block">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-800">{p.purchase_no}</span>
              <span className="font-semibold">₹ {fmtINR(p.total_paise).replace(/\.00$/, '')}</span>
            </div>
            <div className="flex items-center justify-between text-sm text-stone-600">
              <span>{p.seller_name}</span><span>{dmy(p.purchase_date)}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-xs text-stone-500">{PAYMENT_MODES.find((m) => m.id === p.payment_mode)?.label}</span>
              {p.status === 'cancelled' && <span className="inline-block rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">CANCELLED</span>}
            </div>
          </Link>
        ))}
        {!(data ?? []).length && <p className="py-8 text-center text-sm text-stone-500">No purchase bills found.</p>}
      </div>
    </>
  );
}
